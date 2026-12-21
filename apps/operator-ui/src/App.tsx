import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { QRCodeSVG } from "qrcode.react";
import {
  DEFAULT_PHOTO_LAB,
  type AuthConfigUpdate,
  type AuthRole,
  type AuthStatus,
  type EventProfile,
  type HealthStatus,
  type LutInfo,
  type PhotoFilter,
  type PhotoLabSettings,
  type PrintJobRecord,
  type RawPhotoRecord,
  type SlotAdjustment,
  type StudioSettings,
  type TemplateConfig,
  type TemplateSummary,
  DEFAULT_CROP,
} from "@backdrop/shared";
import { IconExpand, IconUnlock } from "./components/Icons";
import { LiveStripPreview } from "./components/LiveStripPreview";
import { QrModal } from "./components/QrModal";
import { LightboxModal } from "./components/LightboxModal";
import { HealthPopover } from "./components/HealthPopover";
import { StudioSettingsModal } from "./components/StudioSettingsModal";
import { FrameBuilderModal } from "./components/FrameBuilderModal";
import { PrintPreviewModal } from "./components/PrintPreviewModal";
import { LoginScreen } from "./components/LoginScreen";
import { SlotEditor } from "./components/SlotEditor";
import { markWide } from "../../guest-web/src/lib/wide";
import { Rail, type RailItem } from "../../guest-web/src/studio/Rail";
import { ToneFilters } from "../../guest-web/src/studio/ToneFilters";
import { FrameChoices } from "../../guest-web/src/studio/FrameChoices";
import { Icon } from "../../guest-web/src/studio/Icon";
import { usePhotoKeys } from "../../guest-web/src/studio/keys";
import { PhotoRows } from "../../guest-web/src/studio/PhotoRows";
import { Slider } from "../../guest-web/src/studio/Slider";
import { TopBar } from "../../guest-web/src/studio/TopBar";
import { Sections, type SectionChange } from "../../guest-web/src/studio/Sections";
import { PrepPane } from "../../guest-web/src/studio/PrepPane";
import { UndoButtons, useUndo } from "../../guest-web/src/studio/Undo";
import { TonePicker, Tools } from "../../guest-web/src/studio/Tools";
import { prepSteps } from "./lib/prep";
import { jobStatusText, stationText } from "./lib/words";
import { NewEventWizardModal } from "./components/NewEventWizardModal";
import { ToastContainer, type ToastMessage } from "./components/ToastContainer";
import { apiFetch, clearAuthToken, getAuthToken, setAuthToken } from "./lib/auth";

const ENGINE_URL = import.meta.env.VITE_ENGINE_URL || `http://${window.location.hostname}:3001`;

type AppMode = "operator" | "cowork" | "gallery";
type JobFilter = "all" | "awaiting" | "pending" | "done" | "failed";
type PhotoPrintFilter = "all" | "unprinted" | "printed" | "flagged";

const DEFAULT_ADJ = DEFAULT_CROP;

const LAB_SLIDERS = [
  ["brightness", "ความสว่าง", 30],
  ["contrast", "คอนทราสต์", 30],
  ["warmth", "โทนอุ่น", 30],
  ["saturation", "ความสดสี", 50],
  ["softGlow", "ความนุ่ม", 40],
  ["skin", "ผิวเนียน", 100],
] as const;

const FLAG_TEXT: Record<string, string> = {
  blurry: "อาจเบลอ",
  duplicate: "อาจซ้ำ",
  dark: "มืด",
  bright: "สว่างเกิน",
};

const DEFAULT_SETTINGS: StudioSettings = {
  activeTemplateId: "wedding-classic",
  activeEventId: "default-event",
  activeLutId: "",
  branding: {
    title: "OUR WEDDING",
    subtitle: new Date().toLocaleDateString("en-GB").replace(/\//g, " . "),
    footerText: "SCAN QR TO SAVE",
    showCustomText: false,
  },
  photoLab: { ...DEFAULT_PHOTO_LAB },
  paperCapacity: 700,
  sheetsBaseline: 0,
  kioskPin: "",
  printerOverride: "",
  autoPrintCowork: false,
  ftpEnabled: false,
  ftpPort: 2121,
  ftpUser: "camera",
  ftpPass: "1234",
};

function parseInitialMode(): AppMode {
  if (window.location.pathname.startsWith("/gallery")) return "gallery";
  if (window.location.pathname.startsWith("/cowork")) return "cowork";
  return "operator";
}

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 15) return "เมื่อสักครู่";
  if (diffSec < 60) return `${diffSec} วิที่แล้ว`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} นาทีที่แล้ว`;
  return new Date(iso).toLocaleTimeString("th-TH", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback for HTTP LAN origins
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export default function App() {
  const initialMode = parseInitialMode();
  const initialKiosk =
    initialMode === "gallery" && new URLSearchParams(window.location.search).get("kiosk") === "1";

  const [mode, setMode] = useState<AppMode>(initialMode);
  const [view, setView] = useState<"photos" | "sent" | "prep">("photos");
  const [findOpen, setFindOpen] = useState(false);
  const [removingJobId, setRemovingJobId] = useState<string | null>(null);
  const [pinNoteHidden, setPinNoteHidden] = useState(
    () => localStorage.getItem("189_pin_note") === "off",
  );
  const [kioskLocked, setKioskLocked] = useState<boolean>(initialKiosk);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState(false);

  const [connected, setConnected] = useState(false);

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [template, setTemplate] = useState<TemplateConfig | null>(null);
  const [luts, setLuts] = useState<LutInfo[]>([]);
  const [frameBuilderOpen, setFrameBuilderOpen] = useState(false);
  const [events, setEvents] = useState<EventProfile[]>([]);
  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"frame" | "event" | "printer" | "system">("frame");
  const [comparingOriginal, setComparingOriginal] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [authTick, setAuthTick] = useState(0);

  const [photos, setPhotos] = useState<RawPhotoRecord[]>([]);
  const [showHidden, setShowHidden] = useState(false);
  const [jobs, setJobs] = useState<PrintJobRecord[]>([]);

  // Composer state
  const requiredSlots = template?.photosRequired ?? 3;
  const [slots, setSlots] = useState<(string | null)[]>([null, null, null]);
  const [adjustments, setAdjustments] = useState<SlotAdjustment[]>([
    { ...DEFAULT_ADJ },
    { ...DEFAULT_ADJ },
    { ...DEFAULT_ADJ },
  ]);
  const [photoFilter, setPhotoFilter] = useState<PhotoFilter>("original");
  const [photoLab, setPhotoLab] = useState<PhotoLabSettings>({ ...DEFAULT_PHOTO_LAB });

  const [activeSlotIndex, setActiveSlotIndex] = useState<number | null>(null);
  const [editingCropIndex, setEditingCropIndex] = useState<number | null>(null);
  const [copies, setCopies] = useState(1);
  const [printImmediately, setPrintImmediately] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Photo grid UX state
  const [photoSearch, setPhotoSearch] = useState("");
  const [photoPrintFilter, setPhotoPrintFilter] = useState<PhotoPrintFilter>("all");
  const [photoFolderFilter, setPhotoFolderFilter] = useState<string>("");
  const [auditingPhotos, setAuditingPhotos] = useState(false);
  const [moving, setMoving] = useState<string[] | null>(null);
  const [photoSort, setPhotoSort] = useState<"newest" | "oldest">("newest");
  const [newPhotoIds, setNewPhotoIds] = useState<Set<string>>(new Set());

  // Queue & gallery filter state
  const [jobSearch, setJobSearch] = useState("");
  const [jobFilter, setJobFilter] = useState<JobFilter>("all");
  const [spotlightOpen, setSpotlightOpen] = useState(false);
  const [spotlightIdx, setSpotlightIdx] = useState(0);

  // Modals & toasts
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [lightboxPhotoId, setLightboxPhotoId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [draggingExternal, setDraggingExternal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const toastIdRef = useRef(1);
  const [, setTick] = useState(0);

  const activeEvent = useMemo(
    () => events.find((e) => e.id === settings.activeEventId) || events[0] || null,
    [events, settings.activeEventId],
  );

  const pushToast = useCallback((text: string, tone: ToastMessage["tone"] = "default") => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((t) => t + 1), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Resize slots + adjustments cleanly when active template changes
  useEffect(() => {
    setSlots((prev) => {
      if (prev.length === requiredSlots) return prev;
      const next = Array<string | null>(requiredSlots).fill(null);
      for (let i = 0; i < Math.min(prev.length, requiredSlots); i++) next[i] = prev[i];
      return next;
    });
    setAdjustments((prev) => {
      if (prev.length === requiredSlots) return prev;
      return Array.from({ length: requiredSlots }, (_, i) =>
        prev[i] ? { ...prev[i] } : { ...DEFAULT_ADJ },
      );
    });
    setEditingCropIndex(null);
    setActiveSlotIndex(null);
  }, [requiredSlots]);

  // Photos picked for one couple must never end up on the next couple's card.
  const cardEventId = useRef(settings.activeEventId);
  useEffect(() => {
    if (cardEventId.current === settings.activeEventId) return;
    cardEventId.current = settings.activeEventId;
    setSlots((prev) => prev.map(() => null));
    setAdjustments((prev) => prev.map(() => ({ ...DEFAULT_ADJ })));
    setEditingCropIndex(null);
    setPhotoFolderFilter("");
  }, [settings.activeEventId]);

  const switchMode = useCallback((nextMode: AppMode, lock = false) => {
    setMode(nextMode);
    setKioskLocked(lock);
    setSpotlightOpen(false);
    const targetPath =
      nextMode === "gallery"
        ? lock
          ? "/gallery?kiosk=1"
          : "/gallery"
        : nextMode === "cowork"
          ? "/cowork"
          : "/";
    if (window.location.pathname + window.location.search !== targetPath) {
      window.history.pushState({}, "", targetPath);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const next = parseInitialMode();
      const isKiosk =
        next === "gallery" && new URLSearchParams(window.location.search).get("kiosk") === "1";
      setMode(next);
      setKioskLocked(isKiosk);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const fetchAll = useCallback(
    async (roleOverride?: AuthRole | null) => {
      const role = roleOverride ?? authStatus?.role ?? "operator";
      const [h, tplList, activeTpl, st, evtData, j] = await Promise.all([
        apiFetch(`${ENGINE_URL}/api/health`).then((r) => r.json()),
        apiFetch(`${ENGINE_URL}/api/templates`).then((r) => r.json()),
        apiFetch(`${ENGINE_URL}/api/template`).then((r) => r.json()),
        apiFetch(`${ENGINE_URL}/api/settings`).then((r) => r.json()),
        apiFetch(`${ENGINE_URL}/api/events`).then((r) => r.json()),
        apiFetch(`${ENGINE_URL}/api/jobs`).then((r) => r.json()),
      ]);
      setHealth(h && !h.authRequired ? h : null);
      setTemplates(Array.isArray(tplList) ? tplList : []);
      if (activeTpl && activeTpl.id) setTemplate(activeTpl);
      if (st && st.activeTemplateId) {
        setSettings(st);
        setPhotoLab(st.photoLab || { ...DEFAULT_PHOTO_LAB });
      }
      setEvents(evtData?.events || []);
      setJobs(Array.isArray(j) ? j : []);

      if (role !== "sharing") {
        const [lutList, p] = await Promise.all([
          apiFetch(`${ENGINE_URL}/api/luts`).then((r) => r.json()),
          apiFetch(`${ENGINE_URL}/api/photos?includeHidden=true`).then((r) => r.json()),
        ]);
        setLuts(Array.isArray(lutList) ? lutList : []);
        setPhotos(Array.isArray(p) ? p : []);
      } else {
        setLuts([]);
        setPhotos([]);
      }
    },
    [authStatus?.role],
  );

  useEffect(() => {
    const onUnauthorized = () => {
      clearAuthToken();
      setAuthStatus((prev) =>
        prev ? { ...prev, authenticated: false, authRequired: true, role: null } : null,
      );
    };
    window.addEventListener("studio:unauthorized", onUnauthorized);
    return () => window.removeEventListener("studio:unauthorized", onUnauthorized);
  }, []);

  useEffect(() => {
    let active = true;
    const boot = async () => {
      try {
        const res = await apiFetch(`${ENGINE_URL}/api/auth/status`);
        const st = (await res.json()) as AuthStatus;
        if (!active) return;
        setAuthStatus(st);
        setAuthChecked(true);
        if (st.authenticated && st.role === "cowork") {
          setMode("cowork");
          setKioskLocked(false);
        } else if (st.authenticated && st.role === "sharing") {
          setMode("gallery");
          setKioskLocked(true);
        }
      } catch {
        if (!active) return;
        setAuthChecked(true);
        pushToast("ติดต่อโน้ตบุ๊กหน้างานไม่ได้ ตรวจว่าเปิด START_STUDIO.bat แล้ว", "error");
      }
    };
    void boot();
    return () => {
      active = false;
    };
  }, [authTick, pushToast]);

  useEffect(() => {
    if (!authChecked || !authStatus?.authenticated) return;

    fetchAll(authStatus.role).catch(() => {
      pushToast("โหลดข้อมูลจากโน้ตบุ๊กหน้างานไม่ได้", "error");
    });

    const socket = io(ENGINE_URL, {
      auth: { token: getAuthToken() },
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1500,
    });

    socket.on("connect", () => setConnected(true));
    socket.on("disconnect", () => setConnected(false));

    socket.on("photo:new", (photo: RawPhotoRecord) => {
      if (authStatus.role === "sharing") return;
      setPhotos((prev) => [photo, ...prev.filter((x) => x.id !== photo.id)]);
      setNewPhotoIds((prev) => new Set(prev).add(photo.id));
      pushToast("มีภาพใหม่เข้ามาจากกล้อง", "accent");
      window.setTimeout(() => {
        setNewPhotoIds((prev) => {
          const next = new Set(prev);
          next.delete(photo.id);
          return next;
        });
      }, 6000);
    });

    socket.on("photo:updated", (photo: RawPhotoRecord) => {
      if (authStatus.role === "sharing") return;
      setPhotos((prev) => prev.map((x) => (x.id === photo.id ? photo : x)));
    });

    socket.on("job:created", (job: PrintJobRecord) => {
      setJobs((prev) => [job, ...prev.filter((x) => x.id !== job.id)]);
      if (job.printStatus === "awaiting_approval" && authStatus.role === "operator") {
        pushToast(`ผู้ช่วยส่งงานมารออนุมัติ #${job.uuid}`, "accent");
      }
    });

    socket.on("job:updated", (job: PrintJobRecord) => {
      if (!job) return;
      setJobs((prev) => prev.map((x) => (x.id === job.id ? job : x)));
      if (job.printStatus === "failed" && authStatus.role === "operator") {
        pushToast(
          `พิมพ์ไม่สำเร็จ #${job.uuid}${job.errorMessage ? ": " + job.errorMessage : ""}`,
          "error",
        );
      }
    });

    socket.on("job:archived", (jobId: string) => {
      setJobs((prev) => prev.filter((x) => x.id !== jobId));
      setActiveJobId((curr) => (curr === jobId ? null : curr));
    });

    socket.on("session:reset", () => {
      void fetchAll(authStatus.role);
      setSlots((prev) => prev.map(() => null));
      setActiveJobId(null);
      pushToast("เริ่มงานใหม่แล้ว — พร้อมรับภาพชุดใหม่", "success");
    });

    socket.on("event:changed", () => {
      void fetchAll(authStatus.role);
    });

    socket.on("templates:updated", (list: TemplateSummary[]) => {
      setTemplates(list);
    });

    socket.on("settings:updated", (nextSettings: StudioSettings) => {
      setSettings(nextSettings);
      if (nextSettings.photoLab) setPhotoLab(nextSettings.photoLab);
      apiFetch(`${ENGINE_URL}/api/template`)
        .then((r) => r.json())
        .then((tpl) => tpl?.id && setTemplate(tpl))
        .catch(() => {});
    });

    const healthTimer = window.setInterval(() => {
      apiFetch(`${ENGINE_URL}/api/health`)
        .then((r) => r.json())
        .then((h) => h && !h.authRequired && setHealth(h))
        .catch(() => {});
    }, 4000);

    return () => {
      socket.disconnect();
      window.clearInterval(healthTimer);
    };
  }, [authChecked, authStatus?.authenticated, authStatus?.role, fetchAll, pushToast]);

  const handleSaveAuthConfig = useCallback(
    async (patch: AuthConfigUpdate) => {
      const res = await apiFetch(`${ENGINE_URL}/api/auth/config`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "บันทึกรหัสผ่านไม่สำเร็จ");
      if (data.issuedToken) {
        setAuthToken(data.issuedToken);
      }
      if (data.authStatus) {
        setAuthStatus(data.authStatus as AuthStatus);
      }
      pushToast("อัปเดตการตั้งค่าความปลอดภัยแล้ว", "success");
    },
    [pushToast],
  );

  const handleRevokeOtherSessions = useCallback(async () => {
    const res = await apiFetch(`${ENGINE_URL}/api/auth/revoke-all`, { method: "POST" });
    const data = await res.json();
    if (res.ok && data.authStatus) {
      setAuthStatus(data.authStatus as AuthStatus);
      pushToast("ออกจากระบบอุปกรณ์อื่นทั้งหมดแล้ว", "success");
    }
  }, [pushToast]);

  const handleLogout = useCallback(async () => {
    try {
      await apiFetch(`${ENGINE_URL}/api/auth/logout`, { method: "POST" });
    } catch {
      // ignore network error on logout
    }
    clearAuthToken();
    setSettingsOpen(false);
    setAuthTick((t) => t + 1);
  }, []);

  // Derived data
  const photosById = useMemo(() => {
    const map = new Map<string, RawPhotoRecord>();
    for (const p of photos) map.set(p.id, p);
    return map;
  }, [photos]);

  const hiddenCount = useMemo(() => photos.filter((p) => p.hidden).length, [photos]);
  const flaggedCount = useMemo(
    () => photos.filter((p) => !p.hidden && (p.qualityFlags?.length ?? 0) > 0).length,
    [photos],
  );

  // The part being viewed may be renamed or removed on another device.
  const viewGone = Boolean(
    photoFolderFilter && activeEvent && !activeEvent.folders.includes(photoFolderFilter),
  );
  useEffect(() => {
    if (viewGone) setPhotoFolderFilter("");
  }, [viewGone]);

  const visiblePhotos = useMemo(() => {
    let base = showHidden ? photos : photos.filter((p) => !p.hidden);
    if (photoFolderFilter) {
      base = base.filter((p) => (p.folder || "") === photoFolderFilter);
    }
    if (photoPrintFilter === "unprinted") {
      base = base.filter((p) => (p.usedCount ?? 0) === 0);
    } else if (photoPrintFilter === "printed") {
      base = base.filter((p) => (p.usedCount ?? 0) > 0);
    } else if (photoPrintFilter === "flagged") {
      base = base.filter((p) => (p.qualityFlags?.length ?? 0) > 0);
    }
    const q = photoSearch.trim().toLowerCase();
    const list = q ? base.filter((p) => p.filename.toLowerCase().includes(q)) : base;
    return photoSort === "newest" ? list : [...list].reverse();
  }, [photos, showHidden, photoFolderFilter, photoPrintFilter, photoSearch, photoSort]);

  const awaitingCount = useMemo(
    () => jobs.filter((j) => j.printStatus === "awaiting_approval").length,
    [jobs],
  );

  const pendingPrintCount = useMemo(
    () => jobs.filter((j) => j.printStatus === "pending" || j.printStatus === "printing").length,
    [jobs],
  );

  const filteredJobs = useMemo(() => {
    const q = jobSearch.trim().toLowerCase();
    return jobs.filter((job) => {
      if (q && !job.uuid.toLowerCase().includes(q)) return false;
      if (jobFilter === "awaiting") return job.printStatus === "awaiting_approval";
      if (jobFilter === "pending") {
        return job.printStatus === "pending" || job.printStatus === "printing";
      }
      if (jobFilter === "done") {
        return job.printStatus === "printed" || job.printStatus === "mock_printed";
      }
      if (jobFilter === "failed") return job.printStatus === "failed";
      return true;
    });
  }, [jobs, jobSearch, jobFilter]);

  const filledCount = slots.filter(Boolean).length;
  const activeJobIndex = activeJobId ? jobs.findIndex((j) => j.id === activeJobId) : -1;
  const activeJob = activeJobIndex >= 0 ? jobs[activeJobIndex] : null;
  const lightboxIndex = lightboxPhotoId
    ? visiblePhotos.findIndex((p) => p.id === lightboxPhotoId)
    : -1;
  const lightboxPhoto = lightboxIndex >= 0 ? visiblePhotos[lightboxIndex] : null;

  const lowDisk =
    health?.freeDiskGb !== null && health?.freeDiskGb !== undefined && health.freeDiskGb < 2;

  // Actions
  const togglePhotoSelection = useCallback(
    (photoId: string) => {
      setSlots((prev) => {
        const existingIdx = prev.indexOf(photoId);
        if (existingIdx !== -1) {
          const next = [...prev];
          next[existingIdx] = null;
          setActiveSlotIndex(existingIdx);
          if (editingCropIndex === existingIdx) setEditingCropIndex(null);
          return next;
        }
        const next = [...prev];
        if (activeSlotIndex !== null && activeSlotIndex < next.length) {
          next[activeSlotIndex] = photoId;
          const nextEmpty = next.findIndex((x) => x === null);
          setActiveSlotIndex(nextEmpty === -1 ? null : nextEmpty);
          return next;
        }
        const firstEmpty = next.findIndex((x) => x === null);
        if (firstEmpty !== -1) {
          next[firstEmpty] = photoId;
          return next;
        }
        return [...next.slice(1), photoId];
      });
    },
    [activeSlotIndex, editingCropIndex],
  );

  const handleToggleHidden = useCallback(
    async (photo: RawPhotoRecord) => {
      try {
        const res = await apiFetch(`${ENGINE_URL}/api/photos/${photo.id}/hidden`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hidden: !photo.hidden }),
        });
        if (!res.ok) throw new Error();
        const updated = (await res.json()) as RawPhotoRecord;
        setPhotos((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        if (updated.hidden) {
          setSlots((prev) => prev.map((id) => (id === updated.id ? null : id)));
          if (lightboxPhotoId === updated.id && !showHidden) setLightboxPhotoId(null);
        }
        pushToast(updated.hidden ? "ซ่อนรูปเสียแล้ว" : "แสดงรูปกลับคืนแล้ว");
      } catch {
        pushToast("ไม่สามารถอัปเดตสถานะรูปได้", "error");
      }
    },
    [lightboxPhotoId, showHidden, pushToast],
  );

  const handleDropPhotoToSlot = useCallback((photoId: string, targetIdx: number) => {
    setSlots((prev) => {
      const next = [...prev];
      const existingIdx = next.indexOf(photoId);
      if (existingIdx !== -1 && existingIdx !== targetIdx) {
        next[existingIdx] = next[targetIdx];
      }
      next[targetIdx] = photoId;
      return next;
    });
    setActiveSlotIndex(null);
  }, []);

  const handleMoveSlot = useCallback((fromIdx: number, toIdx: number) => {
    setSlots((prev) => {
      const next = [...prev];
      [next[fromIdx], next[toIdx]] = [next[toIdx], next[fromIdx]];
      return next;
    });
    setAdjustments((prev) => {
      const next = [...prev];
      [next[fromIdx], next[toIdx]] = [next[toIdx], next[fromIdx]];
      return next;
    });
    setActiveSlotIndex(null);
  }, []);

  const handleClearSlot = useCallback(
    (idx: number) => {
      setSlots((prev) => {
        const next = [...prev];
        next[idx] = null;
        return next;
      });
      setAdjustments((prev) => {
        const next = [...prev];
        next[idx] = { ...DEFAULT_ADJ };
        return next;
      });
      if (editingCropIndex === idx) setEditingCropIndex(null);
      setActiveSlotIndex(idx);
    },
    [editingCropIndex],
  );

  const handleChangeAdjustment = useCallback((idx: number, adj: SlotAdjustment) => {
    setAdjustments((prev) => {
      const next = [...prev];
      next[idx] = adj;
      return next;
    });
  }, []);

  const handleFillLatest = useCallback(() => {
    const newest = photos
      .filter((p) => !p.hidden)
      .slice(0, requiredSlots)
      .map((p) => p.id);
    if (newest.length === 0) return;
    const next = Array<string | null>(requiredSlots).fill(null);
    newest.reverse().forEach((id, i) => {
      next[i] = id;
    });
    setSlots(next);
    setAdjustments(Array.from({ length: requiredSlots }, () => ({ ...DEFAULT_ADJ })));
    setActiveSlotIndex(null);
    setEditingCropIndex(null);
    pushToast(`เลือกรูปถ่ายล่าสุด ${newest.length} ใบแล้ว`, "accent");
  }, [photos, requiredSlots, pushToast]);

  const handleReverseSlots = useCallback(() => {
    setSlots((prev) => [...prev].reverse());
    setAdjustments((prev) => [...prev].reverse());
  }, []);

  const handleClearAllSlots = useCallback(() => {
    setSlots(Array<string | null>(requiredSlots).fill(null));
    setAdjustments(Array.from({ length: requiredSlots }, () => ({ ...DEFAULT_ADJ })));
    setActiveSlotIndex(null);
    setEditingCropIndex(null);
  }, [requiredSlots]);

  const handleCopyUrl = useCallback(
    async (url: string) => {
      const ok = await copyTextSafe(url);
      pushToast(ok ? "คัดลอกลิงก์แล้ว" : "ไม่สามารถคัดลอกลิงก์ได้", ok ? "success" : "error");
    },
    [pushToast],
  );

  const handleSaveSettings = useCallback(
    async (patch: Partial<StudioSettings>, quiet = false) => {
      const res = await apiFetch(`${ENGINE_URL}/api/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error("บันทึกการตั้งค่าไม่สำเร็จ");
      const updated = (await res.json()) as StudioSettings;
      setSettings(updated);
      const [tpl, h] = await Promise.all([
        apiFetch(`${ENGINE_URL}/api/template`).then((r) => r.json()),
        apiFetch(`${ENGINE_URL}/api/health`).then((r) => r.json()),
      ]);
      setTemplate(tpl);
      setHealth(h);
      if (!quiet) pushToast("บันทึกการตั้งค่าเรียบร้อยแล้ว", "success");
    },
    [pushToast],
  );

  const handleUpdateEvent = useCallback(async (id: string, patch: Partial<EventProfile>) => {
    const res = await apiFetch(`${ENGINE_URL}/api/events/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (!res.ok) return;
    const updated = (await res.json()) as EventProfile;
    setEvents((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
  }, []);

  const handleActivateEvent = useCallback(
    async (id: string) => {
      const res = await apiFetch(`${ENGINE_URL}/api/events/${id}/activate`, {
        method: "POST",
      });
      if (!res.ok) return;
      await fetchAll();
      setSlots(Array<string | null>(requiredSlots).fill(null));
      pushToast("สลับงานเรียบร้อยแล้ว", "success");
    },
    [fetchAll, requiredSlots, pushToast],
  );

  const handleUploadEventMedia = useCallback(
    async (id: string, kind: "cover" | "logo", file: File) => {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const res = await apiFetch(`${ENGINE_URL}/api/events/${id}/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast(data?.error || "อัปโหลดไม่สำเร็จ", "error");
        return;
      }
      setEvents((prev) => prev.map((e) => (e.id === id ? data : e)));
      pushToast(kind === "cover" ? "อัปโหลดรูปปกอัลบั้มแล้ว" : "อัปโหลดโลโก้สตูดิโอแล้ว", "success");
    },
    [pushToast],
  );

  const handleDeleteEventMedia = useCallback(
    async (id: string, kind: "cover" | "logo") => {
      const res = await apiFetch(`${ENGINE_URL}/api/events/${id}/${kind}`, { method: "DELETE" });
      const data = await res.json();
      if (res.ok) {
        setEvents((prev) => prev.map((e) => (e.id === id ? data : e)));
        pushToast("ลบรูปเรียบร้อยแล้ว", "success");
      }
    },
    [pushToast],
  );

  const handleChangePhotoFolder = useCallback(
    async (photoId: string, folder: string) => {
      const res = await apiFetch(`${ENGINE_URL}/api/photos/${photoId}/folder`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folder }),
      });
      if (res.ok) {
        const updated = (await res.json()) as RawPhotoRecord;
        setPhotos((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
        pushToast(folder ? `ย้ายไป “${folder}” แล้ว` : "ย้ายออกจากช่วงแล้ว", "success");
      }
    },
    [pushToast],
  );

  const postToEvent = async (path: string, body: object) => {
    const res = await apiFetch(`${ENGINE_URL}/api/events/${activeEvent?.id}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "ทำรายการไม่สำเร็จ ลองอีกครั้ง");
    return data;
  };

  const handleSections = async (c: SectionChange) => {
    try {
      const updated = (await postToEvent("sections", c)) as EventProfile;
      setEvents((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
      if (c.action === "add") pushToast(`เพิ่ม “${c.name}” แล้ว รูปใหม่จะเข้าช่วงนี้`, "success");
      if (c.action === "into") {
        pushToast(c.name ? `รูปใหม่จะเข้า “${c.name}”` : "รูปใหม่จะไม่แยกช่วง", "success");
      }
      return true;
    } catch (err) {
      pushToast((err as Error).message, "error");
      return false;
    }
  };

  const handleMovePhotos = async (ids: string[], to: string) => {
    try {
      await postToEvent("move-photos", { ids, folder: to });
      setPhotos((prev) => prev.map((x) => (ids.includes(x.id) ? { ...x, folder: to } : x)));
      setMoving(null);
      pushToast(
        to ? `ย้าย ${ids.length} รูปไป “${to}” แล้ว` : `ย้าย ${ids.length} รูปออกจากช่วงแล้ว`,
        "success",
      );
    } catch (err) {
      pushToast((err as Error).message, "error");
    }
  };

  // Each card has its own history; the framing of one guest's photo means nothing for the next.
  const history = useUndo(
    { photoFilter, photoLab, adjustments },
    (was) => {
      setPhotoFilter(was.photoFilter);
      setPhotoLab(was.photoLab);
      setAdjustments(was.adjustments);
    },
    `${requiredSlots} ${slots.some(Boolean)}`,
  );

  const handleAuditPhotos = useCallback(async () => {
    if (auditingPhotos) return;
    setAuditingPhotos(true);
    try {
      const res = await apiFetch(`${ENGINE_URL}/api/photos/audit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "สแกนไม่สำเร็จ");
      if (Array.isArray(data.photos)) setPhotos(data.photos);
      pushToast(
        `ตรวจแล้ว ${data.scanned} รูป ควรดูอีกครั้ง ${data.flagged} รูป`,
        data.flagged > 0 ? "accent" : "success",
      );
    } catch (err: any) {
      pushToast(err?.message || "ตรวจรูปไม่สำเร็จ", "error");
    } finally {
      setAuditingPhotos(false);
    }
  }, [auditingPhotos, pushToast]);

  const handleResetPaper = useCallback(async () => {
    const res = await apiFetch(`${ENGINE_URL}/api/settings/reset-paper`, { method: "POST" });
    if (!res.ok) return;
    const h = await apiFetch(`${ENGINE_URL}/api/health`).then((r) => r.json());
    setHealth(h);
    pushToast("รีเซ็ตตัวนับม้วนกระดาษใหม่แล้ว", "success");
  }, [pushToast]);

  const handleRetrySync = useCallback(async () => {
    const res = await apiFetch(`${ENGINE_URL}/api/sync/retry`, { method: "POST" });
    if (!res.ok) return;
    const data = await res.json();
    pushToast(
      data.cloudEnabled
        ? `สั่งซิงก์คิวที่ค้างใหม่แล้ว (${data.resetCount} รายการ)`
        : "ยังไม่ได้ต่อที่เก็บรูปบนอินเทอร์เน็ต",
      data.cloudEnabled ? "success" : "default",
    );
  }, [pushToast]);

  const handleBackupSession = useCallback(async (): Promise<string> => {
    try {
      const res = await apiFetch(`${ENGINE_URL}/api/system/backup`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "สำรองข้อมูลไม่สำเร็จ");
      pushToast(`สำรองข้อมูลแล้ว (${data.stripsCopied} รูป)`, "success");
      return `สำรองสำเร็จ (${data.stripsCopied} รูป) → ${data.backupDir}`;
    } catch (err: any) {
      pushToast(err?.message || "สำรองข้อมูลไม่สำเร็จ", "error");
      return err?.message || "สำรองข้อมูลไม่สำเร็จ";
    }
  }, [pushToast]);

  const handleCleanupOrphans = useCallback(async (): Promise<string> => {
    try {
      const res = await apiFetch(`${ENGINE_URL}/api/system/cleanup`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "ล้างไฟล์ไม่สำเร็จ");
      const total = data.removedThumbs + data.removedPreviews + data.removedStrips;
      const msg =
        total > 0 ? `ลบไฟล์ที่ไม่ได้ใช้แล้ว ${total} ไฟล์ (คืนพื้นที่ ${data.freedMb} MB)` : "ไม่มีไฟล์ที่ต้องลบ";
      pushToast(msg, "success");
      return msg;
    } catch (err: any) {
      pushToast(err?.message || "ล้างไฟล์ไม่สำเร็จ", "error");
      return err?.message || "ล้างไฟล์ไม่สำเร็จ";
    }
  }, [pushToast]);

  const handleResetSession = useCallback(async () => {
    try {
      const res = await apiFetch(`${ENGINE_URL}/api/system/reset-session`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "ล้างคิวไม่สำเร็จ");
      await fetchAll();
      setSlots(Array<string | null>(requiredSlots).fill(null));
      setAdjustments(Array.from({ length: requiredSlots }, () => ({ ...DEFAULT_ADJ })));
      setActiveJobId(null);
      setPreviewOpen(false);
      pushToast("สำรองข้อมูลและล้างคิวเรียบร้อยแล้ว", "success");
    } catch (err: any) {
      pushToast(err?.message || "ล้างคิวไม่สำเร็จ", "error");
    }
  }, [fetchAll, requiredSlots, pushToast]);

  const handleUploadFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).filter(
        (f) => /^image\/(jpeg|jpg|png|webp)$/i.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name),
      );
      if (list.length === 0) {
        pushToast("รองรับเฉพาะไฟล์ JPG, PNG หรือ WEBP", "error");
        return;
      }
      let okCount = 0;
      const prepareUploadDataUrl = async (file: File): Promise<string> => {
        // Resize large phone/browser photos client-side to max 2400px JPEG q88 (2x sharper than 4x6 300 DPI)
        if (file.size <= 900 * 1024) {
          return new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error("read failed"));
            reader.readAsDataURL(file);
          });
        }
        try {
          const bmp = await createImageBitmap(file);
          const maxDim = 2400;
          const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
          if (scale >= 1 && file.size <= 1.8 * 1024 * 1024) {
            bmp.close();
            return new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = () => reject(new Error("read failed"));
              reader.readAsDataURL(file);
            });
          }
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(bmp.width * scale));
          canvas.height = Math.max(1, Math.round(bmp.height * scale));
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            bmp.close();
            throw new Error("no canvas");
          }
          ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
          bmp.close();
          return canvas.toDataURL("image/jpeg", 0.88);
        } catch {
          return new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error("read failed"));
            reader.readAsDataURL(file);
          });
        }
      };

      for (const file of list) {
        try {
          const dataUrl = await prepareUploadDataUrl(file);
          const res = await apiFetch(`${ENGINE_URL}/api/photos/upload`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            // Photos added while viewing one part of the day belong to it.
            body: JSON.stringify({
              filename: file.name,
              dataUrl,
              folder: photoFolderFilter || undefined,
            }),
          });
          if (res.ok) okCount++;
        } catch {
          // continue
        }
      }
      if (okCount > 0) {
        pushToast(
          `เพิ่มแล้ว ${okCount} รูป${okCount < list.length ? ` ไม่สำเร็จ ${list.length - okCount}` : ""}`,
          "success",
        );
      } else {
        pushToast("ไม่สามารถเพิ่มรูปได้", "error");
      }
    },
    [pushToast, photoFolderFilter],
  );

  const handleDeleteTemplate = useCallback(
    async (id: string) => {
      const res = await apiFetch(`${ENGINE_URL}/api/templates/${id}`, { method: "DELETE" });
      if (!res.ok) {
        pushToast("ไม่สามารถลบเทมเพลตนี้ได้", "error");
        return;
      }
      await fetchAll();
      pushToast("ลบกรอบเรียบร้อยแล้ว");
    },
    [fetchAll, pushToast],
  );

  const handleUploadLut = useCallback(
    async (file: File) => {
      try {
        const content = await file.text();
        const res = await apiFetch(`${ENGINE_URL}/api/luts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: file.name, content }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || "นำเข้า LUT ไม่สำเร็จ");
        const nextLuts = await apiFetch(`${ENGINE_URL}/api/luts`).then((r) => r.json());
        setLuts(nextLuts);
        await handleSaveSettings({ activeLutId: data.id });
        pushToast(`นำเข้า LUT "${data.name}" แล้ว`, "success");
      } catch (err: any) {
        pushToast(err?.message || "นำเข้า LUT ไม่สำเร็จ", "error");
      }
    },
    [handleSaveSettings, pushToast],
  );

  const handleDeleteLut = useCallback(
    async (id: string) => {
      const res = await apiFetch(`${ENGINE_URL}/api/luts/${id}`, { method: "DELETE" });
      if (!res.ok) return;
      const nextLuts = await apiFetch(`${ENGINE_URL}/api/luts`).then((r) => r.json());
      setLuts(nextLuts);
      if (settings.activeLutId === id) {
        setSettings((prev) => ({ ...prev, activeLutId: "" }));
      }
      pushToast("ลบไฟล์ LUT แล้ว");
    },
    [settings.activeLutId, pushToast],
  );

  const handleArchiveJob = useCallback(
    async (jobId: string) => {
      const res = await apiFetch(`${ENGINE_URL}/api/jobs/${jobId}`, { method: "DELETE" });
      if (!res.ok) {
        pushToast("ลบรายการไม่สำเร็จ", "error");
        return;
      }
      setJobs((prev) => prev.filter((x) => x.id !== jobId));
      pushToast("นำออกจากคิวและแกลเลอรีแล้ว");
    },
    [pushToast],
  );

  const handleApproveJob = useCallback(
    async (jobId: string) => {
      const res = await apiFetch(`${ENGINE_URL}/api/jobs/${jobId}/approve`, {
        method: "POST",
      });
      if (!res.ok) {
        pushToast("อนุมัติพิมพ์ไม่สำเร็จ", "error");
        return;
      }
      const data = await res.json();
      if (data.job) {
        setJobs((prev) => prev.map((x) => (x.id === jobId ? data.job : x)));
      }
      pushToast("อนุมัติและส่งพิมพ์แล้ว", "success");
    },
    [pushToast],
  );

  const handleComposeAndPrint = useCallback(async () => {
    const packedPhotos: string[] = [];
    const packedAdj: SlotAdjustment[] = [];
    slots.forEach((id, idx) => {
      if (id) {
        packedPhotos.push(id);
        packedAdj.push(adjustments[idx] ?? DEFAULT_ADJ);
      }
    });
    if (packedPhotos.length === 0 || submitting) return;

    const isCowork = mode === "cowork";
    setSubmitting(true);
    try {
      const res = await apiFetch(`${ENGINE_URL}/api/jobs/compose`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          photoIds: packedPhotos,
          copies,
          shouldPrint: printImmediately && (isCowork || health?.printerMode === "hardware"),
          awaitApproval: isCowork,
          createdBy: isCowork ? "cowork" : "operator",
          templateId: template?.id,
          filter: photoFilter,
          photoLab,
          adjustments: packedAdj,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || "สร้างกรอบไม่สำเร็จ");
      }
      const job = (await res.json()) as PrintJobRecord;
      setJobs((prev) => [job, ...prev.filter((x) => x.id !== job.id)]);
      setPreviewOpen(false);
      setActiveJobId(job.id);
      setSlots(Array<string | null>(requiredSlots).fill(null));
      setAdjustments(Array.from({ length: requiredSlots }, () => ({ ...DEFAULT_ADJ })));
      setActiveSlotIndex(null);
      setEditingCropIndex(null);
      pushToast(
        job.printStatus === "awaiting_approval"
          ? `ส่งงานเข้าคิวรออนุมัติ #${job.uuid} แล้ว`
          : job.printStatus === "mock_printed"
            ? "สร้าง QR แล้ว"
            : `สร้าง QR และส่งพิมพ์ ${copies} แผ่นแล้ว`,
        "success",
      );
      apiFetch(`${ENGINE_URL}/api/health`)
        .then((r) => r.json())
        .then(setHealth)
        .catch(() => {});
    } catch (err: any) {
      pushToast(err?.message || "เกิดข้อผิดพลาดในการสร้างกรอบ", "error");
    } finally {
      setSubmitting(false);
    }
  }, [
    slots,
    adjustments,
    submitting,
    mode,
    copies,
    printImmediately,
    health?.printerMode,
    template,
    photoFilter,
    photoLab,
    requiredSlots,
    pushToast,
  ]);

  const handleReprint = useCallback(
    async (jobId: string) => {
      try {
        const res = await apiFetch(`${ENGINE_URL}/api/jobs/${jobId}/reprint`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ copies: 1 }),
        });
        if (!res.ok) throw new Error("ส่งพิมพ์ซ้ำไม่สำเร็จ");
        pushToast("เพิ่มลงคิวพิมพ์ซ้ำแล้ว (1 แผ่น)", "success");
      } catch {
        pushToast("ส่งพิมพ์ซ้ำไม่สำเร็จ", "error");
      }
    },
    [pushToast],
  );

  const handleUnlockKiosk = () => {
    if (!settings.kioskPin || pinInput === settings.kioskPin) {
      setUnlockOpen(false);
      setPinInput("");
      setPinError(false);
      switchMode("gallery", false);
      pushToast("ปลดล็อกจอ แล้ว", "success");
    } else {
      setPinError(true);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isTyping = tag === "INPUT" || tag === "TEXTAREA";

      if (e.key === "Escape") {
        if (previewOpen) setPreviewOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (unlockOpen) setUnlockOpen(false);
        else if (activeJobId) setActiveJobId(null);
        else if (lightboxPhotoId) setLightboxPhotoId(null);
        else if (spotlightOpen) setSpotlightOpen(false);
        return;
      }
      if (activeJob) {
        if (e.key === "ArrowLeft" && activeJobIndex > 0) {
          setActiveJobId(jobs[activeJobIndex - 1].id);
        } else if (e.key === "ArrowRight" && activeJobIndex < jobs.length - 1) {
          setActiveJobId(jobs[activeJobIndex + 1].id);
        }
        return;
      }
      if (lightboxPhoto) {
        if (e.key === "ArrowLeft" && lightboxIndex > 0) {
          setLightboxPhotoId(visiblePhotos[lightboxIndex - 1].id);
        } else if (e.key === "ArrowRight" && lightboxIndex < visiblePhotos.length - 1) {
          setLightboxPhotoId(visiblePhotos[lightboxIndex + 1].id);
        }
        return;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    previewOpen,
    settingsOpen,
    unlockOpen,
    activeJob,
    activeJobId,
    activeJobIndex,
    jobs,
    lightboxPhoto,
    lightboxPhotoId,
    lightboxIndex,
    visiblePhotos,
    spotlightOpen,
    mode,
    filledCount,
    requiredSlots,
    submitting,
    handleComposeAndPrint,
  ]);

  const openSettingsTab = useCallback((t: "frame" | "event" | "printer" | "system") => {
    setSettingsTab(t);
    setSettingsOpen(true);
  }, []);

  const handleWizardCreateEvent = useCallback(
    async (payload: {
      name: string;
      dateText: string;
      studioCredit: string;
      templateId: string;
      brandingTitle: string;
      brandingFooter: string;
      showCustomText: boolean;
      watermarkEnabled: boolean;
      pdpaEnabled: boolean;
      themeAccent: string;
      coverFile: File | null;
    }) => {
      const res = await apiFetch(`${ENGINE_URL}/api/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: payload.name,
          dateText: payload.dateText,
          studioCredit: payload.studioCredit,
          watermarkEnabled: payload.watermarkEnabled,
          pdpaEnabled: payload.pdpaEnabled,
          themeAccent: payload.themeAccent,
          activate: true,
        }),
      });
      if (!res.ok) throw new Error("สร้างงานไม่สำเร็จ");
      const created = (await res.json()) as EventProfile;
      await handleSaveSettings({
        activeTemplateId: payload.templateId,
        activeEventId: created.id,
        branding: {
          title: payload.brandingTitle,
          subtitle: payload.dateText,
          footerText: payload.brandingFooter,
          showCustomText: payload.showCustomText,
        },
      });
      if (payload.coverFile) {
        await handleUploadEventMedia(created.id, "cover", payload.coverFile);
      }
      await fetchAll();
      setPhotoFolderFilter("");
      setMode("operator");
      pushToast(`สร้างและเปิดงาน "${payload.name}" เรียบร้อยแล้ว`, "success");
    },
    [handleSaveSettings, handleUploadEventMedia, fetchAll, pushToast],
  );

  const spotlightJob = jobs[spotlightIdx] ?? jobs[0] ?? null;
  const userRole: AuthRole = authStatus?.role || "operator";
  const isOperatorRole = userRole === "operator";
  const isWorkMode = (mode === "operator" || mode === "cowork") && !kioskLocked;

  usePhotoKeys({
    active:
      isWorkMode &&
      view === "photos" &&
      !activeJob &&
      !lightboxPhoto &&
      !previewOpen &&
      !settingsOpen &&
      !spotlightOpen &&
      !wizardOpen &&
      !submitting,
    single: requiredSlots === 1 && !moving,
    onEnter: () => {
      if (!moving && filledCount > 0) void handleComposeAndPrint();
    },
  });

  if (!authChecked) return null;

  if (authStatus && authStatus.authRequired && !authStatus.authenticated) {
    return (
      <LoginScreen
        engineUrl={ENGINE_URL}
        authStatus={authStatus}
        onLoginSuccess={(token, role) => {
          setAuthToken(token);
          if (role === "cowork") {
            setMode("cowork");
            setKioskLocked(false);
          } else if (role === "sharing") {
            setMode("gallery");
            setKioskLocked(true);
          } else {
            setMode("operator");
            setKioskLocked(false);
          }
          setAuthTick((t) => t + 1);
        }}
      />
    );
  }

  const station = stationText(health, connected);
  const printerReady = health?.printerMode === "hardware";
  const isCowork = mode === "cowork";
  const needsApproval = isCowork && !settings.autoPrintCowork;
  const willPrint = printImmediately && (printerReady || isCowork);
  const cardRatio = template
    ? (template.layoutMode === "postcard" || template.strips.length <= 1
        ? template.canvasWidth
        : template.canvasWidth / 2) / template.canvasHeight
    : 1 / 3;
  const cardPhoto = photosById.get(slots.find(Boolean) ?? "");
  const allContain =
    filledCount > 0 && slots.every((s, i) => !s || adjustments[i]?.fit === "contain");
  const noPins = authStatus && !Object.values(authStatus.configured).some(Boolean);
  const tone = { filter: comparingOriginal ? ("original" as const) : photoFilter };

  const menu: RailItem[] = [
    { id: "photos", icon: "studio", label: "Studio" },
    {
      id: "sent",
      icon: "sent",
      label: `ส่งแล้ว${jobs.length ? ` ${jobs.length}` : ""}`,
      alert: awaitingCount > 0 && !isCowork ? `รออนุมัติ ${awaitingCount}` : undefined,
    },
  ];
  if (isOperatorRole) {
    menu.push({ id: "events", icon: "events", label: "งาน" });
    menu.push({ id: "prep", icon: "prep", label: "เตรียมงาน" });
  }
  const goTo = (id: string) => {
    if (id === "events") return openSettingsTab("event");
    if (!isWorkMode) switchMode("operator");
    setSettingsOpen(false);
    setView(id as typeof view);
  };

  const saveCard = (patch: Partial<StudioSettings>) =>
    handleSaveSettings(patch, true).catch((err) => pushToast((err as Error).message, "error"));
  // The card changes while typing; the text is saved when the field is left.
  const cardText = (key: "title" | "subtitle" | "footerText", label: string) => (
    <label className="field">
      {label}
      <input
        id={`card-${key}`}
        value={settings.branding[key]}
        maxLength={100}
        onChange={(e) => {
          const value = e.target.value;
          setSettings((s) => ({
            ...s,
            branding: { ...s.branding, showCustomText: true, [key]: value },
          }));
        }}
        onBlur={() => void saveCard({ branding: settings.branding })}
      />
    </label>
  );

  const notes: React.ReactNode[] = [];
  if (isWorkMode && isCowork) {
    notes.push(
      <div className="note" key="cowork">
        <p>{needsApproval ? "จอผู้ช่วย งานที่ส่งจะรอโต๊ะหลักอนุมัติก่อนพิมพ์" : "จอผู้ช่วย งานที่ส่งจะพิมพ์ทันที"}</p>
        {isOperatorRole && (
          <button type="button" className="txt" onClick={() => switchMode("operator")}>
            กลับโต๊ะหลัก
          </button>
        )}
      </div>,
    );
  }
  if (isWorkMode && !isCowork && lowDisk) {
    notes.push(
      <div className="note bad" key="disk">
        <p>พื้นที่ในเครื่องเหลือ {health?.freeDiskGb} GB รูปใหม่อาจบันทึกไม่ได้</p>
        <button type="button" className="txt" onClick={() => openSettingsTab("system")}>
          จัดการพื้นที่
        </button>
      </div>,
    );
  }
  if (isWorkMode && !isCowork && isOperatorRole && noPins && !pinNoteHidden) {
    notes.push(
      <div className="note" key="pins">
        <p>ยังไม่ได้ตั้งรหัส iPad และมือถือจึงยังเข้าไม่ได้</p>
        <div className="links">
          <button type="button" className="txt" onClick={() => openSettingsTab("system")}>
            ตั้งรหัส
          </button>
          <button
            type="button"
            className="txt"
            onClick={() => {
              localStorage.setItem("189_pin_note", "off");
              setPinNoteHidden(true);
            }}
          >
            ใช้เครื่องเดียว
          </button>
        </div>
      </div>,
    );
  }

  return (
    <div className={kioskLocked ? "page team onsite solo" : "page team onsite"}>
      <ToneFilters />
      <TopBar
        role={kioskLocked ? undefined : isOperatorRole ? "โต๊ะหลัก" : "ผู้ช่วย"}
        settings={
          isOperatorRole && !kioskLocked
            ? {
                current: settingsOpen && settingsTab !== "event",
                onOpen: () => openSettingsTab("printer"),
              }
            : undefined
        }
        onSignOut={
          authStatus?.authRequired || authStatus?.configured.operator
            ? () => void handleLogout()
            : undefined
        }
        extra={
          kioskLocked ? (
            <button
              type="button"
              className="small mute"
              onClick={() => {
                if (userRole === "sharing") {
                  if (window.confirm("ออกจากจอแขกใช่ไหม")) void handleLogout();
                } else if (!settings.kioskPin) {
                  switchMode("gallery", false);
                } else {
                  setPinInput("");
                  setPinError(false);
                  setUnlockOpen(true);
                }
              }}
            >
              ทีมงาน
            </button>
          ) : (
            isWorkMode &&
            isOperatorRole && (
              <HealthPopover
                health={health}
                connected={connected}
                onCopyUrl={handleCopyUrl}
                onOpenSettings={() => openSettingsTab("printer")}
                onRetrySync={handleRetrySync}
              />
            )
          )
        }
      >
        {isOperatorRole && !kioskLocked ? (
          <button
            type="button"
            className="which"
            title="ดูงานทั้งหมด"
            onClick={() => openSettingsTab("event")}
          >
            {activeEvent?.name || "189 Wedding Studio"}
          </button>
        ) : (
          <div className="serif which">{activeEvent?.name || "189 Wedding Studio"}</div>
        )}
        {isWorkMode && !isOperatorRole && !station.ok && !connected && (
          <span className="bad small" role="status">
            {station.text}
          </span>
        )}
      </TopBar>
      {!kioskLocked && (
        <Rail
          items={menu}
          current={
            settingsOpen
              ? settingsTab === "event"
                ? "events"
                : ""
              : isWorkMode
                ? view
                : ""
          }
          onGo={goTo}
        />
      )}
      <div className="stage">
        <div>{notes}</div>

        {isWorkMode && view === "prep" && isOperatorRole && (
          <PrepPane
            eventId={activeEvent?.id || ""}
            eventName={activeEvent?.name || ""}
            groups={prepSteps(
              {
                event: activeEvent,
                health,
                auth: authStatus,
                photoCount: photos.length,
                jobs,
                oneDevice: pinNoteHidden,
              },
              {
                newEvent: () => setWizardOpen(true),
                settings: openSettingsTab,
                studio: () => setView("photos"),
              },
            )}
          >
            <a className="first" href="/start?mode=print" target="_blank" rel="noreferrer">
              <b>วิธีต่ออุปกรณ์และติดตั้ง ทีละขั้น</b>
              <span>กล้อง เครื่องพิมพ์ โปรแกรม และลองใช้จริงหนึ่งรอบ</span>
            </a>
          </PrepPane>
        )}

        {isWorkMode && view === "photos" && (
          <div className="work">
            <section
              className={`pick${draggingExternal ? " drop" : ""}`}
              aria-label="รูปจากกล้อง"
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes("Files")) {
                  e.preventDefault();
                  setDraggingExternal(true);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setDraggingExternal(false);
              }}
              onDrop={(e) => {
                if (e.dataTransfer.files?.length > 0) {
                  e.preventDefault();
                  setDraggingExternal(false);
                  void handleUploadFiles(e.dataTransfer.files);
                }
              }}
            >
              {[fileInputRef, cameraInputRef].map((ref, i) => (
                <input
                  key={i}
                  ref={ref}
                  type="file"
                  hidden
                  multiple={i === 0}
                  accept={i === 0 ? "image/jpeg,image/png,image/webp" : "image/*"}
                  capture={i === 1 ? "environment" : undefined}
                  onChange={(e) => {
                    if (e.target.files?.length) void handleUploadFiles(Array.from(e.target.files));
                    e.target.value = "";
                  }}
                />
              ))}

              <Sections
                names={activeEvent?.folders || []}
                current={photoFolderFilter}
                onCurrent={(z) => {
                  setPhotoFolderFilter(z);
                  setMoving((m) => m && []);
                }}
                into={activeEvent?.activeFolder || ""}
                onChange={handleSections}
                canEdit={isOperatorRole}
                moving={moving}
                onMoving={setMoving}
                shown={visiblePhotos.filter((p) => !p.hidden).map((p) => p.id)}
                onMove={handleMovePhotos}
              >
                <div className="tools">
                  {photos.length > hiddenCount && (
                    <button type="button" className="ico" onClick={handleFillLatest}>
                      <Icon name="latest" />
                      <span className="wordy">{requiredSlots > 1 ? `${requiredSlots} รูปล่าสุด` : "รูปล่าสุด"}</span>
                    </button>
                  )}
                  {window.matchMedia("(pointer: coarse)").matches && (
                    <button
                      type="button"
                      className="ico"
                      onClick={() => cameraInputRef.current?.click()}
                    >
                      <Icon name="camera" />
                      <span className="wordy">ถ่ายรูป</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="ico add"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Icon name="plus" />
                    <span className="wordy">เพิ่มรูป</span>
                  </button>
                  {photos.length > 0 && (
                    <button
                      type="button"
                      className="ico"
                      aria-expanded={findOpen}
                      onClick={() => {
                        if (findOpen) {
                          setPhotoSearch("");
                          setPhotoPrintFilter("all");
                          setShowHidden(false);
                        }
                        setFindOpen(!findOpen);
                      }}
                    >
                      <Icon name={findOpen ? "close" : "search"} />
                      <span className="wordy">{findOpen ? "เลิกค้นหา" : "ค้นหา"}</span>
                    </button>
                  )}
                </div>
              </Sections>

              {findOpen && (
                <div className="find">
                  <input
                    id="photo-search"
                    type="search"
                    aria-label="ชื่อไฟล์"
                    placeholder="ชื่อไฟล์"
                    value={photoSearch}
                    onChange={(e) => setPhotoSearch(e.target.value)}
                  />
                  <div className="opts" role="group" aria-label="กรองรูป">
                    {(
                      [
                        ["all", "ทุกรูป"],
                        ["unprinted", "ยังไม่ใช้"],
                        ["printed", "ใช้แล้ว"],
                        ["flagged", `ควรตรวจ${flaggedCount ? ` ${flaggedCount}` : ""}`],
                      ] as const
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={photoPrintFilter === k}
                        onClick={() => setPhotoPrintFilter(k)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="txt"
                    onClick={() => setPhotoSort((s) => (s === "newest" ? "oldest" : "newest"))}
                  >
                    {photoSort === "newest" ? "เรียงใหม่ไปเก่า" : "เรียงเก่าไปใหม่"}
                  </button>
                  <button
                    type="button"
                    className="txt"
                    disabled={auditingPhotos}
                    onClick={() => void handleAuditPhotos()}
                  >
                    {auditingPhotos ? "กำลังหา" : "หารูปเบลอและรูปซ้ำ"}
                  </button>
                  {hiddenCount > 0 && (
                    <button type="button" className="txt" onClick={() => setShowHidden((v) => !v)}>
                      {showHidden ? "เก็บรูปที่ซ่อน" : `ดูรูปที่ซ่อน ${hiddenCount}`}
                    </button>
                  )}
                </div>
              )}

              {activeSlotIndex !== null && requiredSlots > 1 && (
                <div className="row">
                  แตะรูปสำหรับช่องที่ {activeSlotIndex + 1}
                  <button type="button" className="txt" onClick={() => setActiveSlotIndex(null)}>
                    ยกเลิก
                  </button>
                </div>
              )}

              {photos.length === 0 ? (
                <div className="message" style={{ minHeight: "44dvh" }}>
                  <h2>รูปแรกกำลังจะมา</h2>
                  <p className="mute">
                    รูปจากกล้องจะขึ้นที่นี่เอง หรือลากไฟล์มาวาง
                    {health && !health.ftpRunning && isOperatorRole
                      ? " ถ้าใช้กล้อง Wi-Fi ให้เปิดรับรูปในหน้างานก่อน"
                      : ""}
                  </p>
                  <button
                    type="button"
                    className="go fit"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    เลือกรูปจากเครื่อง
                  </button>
                </div>
              ) : visiblePhotos.length === 0 ? (
                <div className="message" style={{ minHeight: "44dvh" }}>
                  <h2>ไม่มีรูปในส่วนนี้</h2>
                </div>
              ) : (
                <PhotoRows items={visiblePhotos}>
                  {(photo, onLoad) => {
                    const at = (moving || slots).indexOf(photo.id);
                    const flag = photo.qualityFlags?.[0];
                    return (
                      <div
                        className="tile"
                        draggable={!photo.hidden}
                        onDragStart={(e) => {
                          e.dataTransfer.setData("application/x-backdrop-photo", photo.id);
                          e.dataTransfer.effectAllowed = "copyMove";
                        }}
                      >
                        <button
                          type="button"
                          aria-pressed={at >= 0}
                          aria-label={photo.filename}
                          title={`${photo.filename} ${formatRelativeTime(photo.capturedAt)}`}
                          className={photo.hidden ? "off" : undefined}
                          onClick={() =>
                            photo.hidden
                              ? void handleToggleHidden(photo)
                              : moving
                                ? setMoving(
                                    at >= 0
                                      ? moving.filter((x) => x !== photo.id)
                                      : [...moving, photo.id],
                                  )
                                : togglePhotoSelection(photo.id)
                          }
                        >
                          <img
                            src={`${ENGINE_URL}${photo.thumbUrl}`}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            onLoad={onLoad}
                          />
                          {photo.hidden ? (
                            <i className="used">แตะเพื่อนำกลับ</i>
                          ) : at >= 0 ? (
                            <i className="pin">{!moving && requiredSlots > 1 ? at + 1 : "✓"}</i>
                          ) : newPhotoIds.has(photo.id) ? (
                            <i>ใหม่</i>
                          ) : (photo.usedCount ?? 0) > 0 ? (
                            <i className="used">ใช้แล้ว</i>
                          ) : null}
                          {!photo.hidden && flag && (
                            <i className="flag">{FLAG_TEXT[flag] || "ควรตรวจ"}</i>
                          )}
                        </button>
                        {!photo.hidden && (
                          <button
                            type="button"
                            className="more"
                            aria-label={`ขยาย ${photo.filename}`}
                            onClick={() => setLightboxPhotoId(photo.id)}
                          >
                            <IconExpand className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    );
                  }}
                </PhotoRows>
              )}
            </section>

            <section className={cardRatio > 1 ? "make wide" : "make"} aria-label="การ์ด">
              <div className="sheet">
                <UndoButtons {...history} />
                <div className="live" style={{ "--ratio": cardRatio } as React.CSSProperties}>
                  <LiveStripPreview
                    engineUrl={ENGINE_URL}
                    template={template}
                    slots={slots}
                    adjustments={adjustments}
                    filter={tone.filter}
                    photoLab={comparingOriginal ? DEFAULT_PHOTO_LAB : photoLab}
                    branding={settings.branding}
                    photosById={photosById}
                    activeSlotIndex={activeSlotIndex}
                    editingCropIndex={editingCropIndex}
                    onSelectSlotTarget={(idx) =>
                      setActiveSlotIndex((curr) => (curr === idx ? null : idx))
                    }
                    onEditCrop={setEditingCropIndex}
                    onMoveSlot={handleMoveSlot}
                    onDropPhotoToSlot={handleDropPhotoToSlot}
                  />
                </div>
                {filledCount > 0 && (
                  <button type="button" className="zoom" aria-label="ดูการ์ดเต็มจอ" onClick={() => setPreviewOpen(true)}>
                    <IconExpand className="w-5 h-5" />
                  </button>
                )}
              </div>

              {editingCropIndex !== null && slots[editingCropIndex] ? (
                <div className="panel slot">
                  <div className="body">
                    <SlotEditor
                      index={editingCropIndex}
                      count={requiredSlots}
                      value={adjustments[editingCropIndex] ?? DEFAULT_ADJ}
                      onChange={(adj) => handleChangeAdjustment(editingCropIndex, adj)}
                      onMove={(to) => {
                        handleMoveSlot(editingCropIndex, to);
                        setEditingCropIndex(to);
                      }}
                      onReplace={() => {
                        setActiveSlotIndex(editingCropIndex);
                        setEditingCropIndex(null);
                      }}
                      onRemove={() => handleClearSlot(editingCropIndex)}
                      onDone={() => setEditingCropIndex(null)}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <Tools
                    first="color"
                    tabs={[
                      ...(isOperatorRole
                        ? [
                            [
                              "frame",
                              "กรอบ",
                            <FrameChoices
                              frames={templates.map((t) => ({ ...t, art: `${ENGINE_URL}${t.frameUrl}` }))}
                              value={settings.activeTemplateId}
                              onChange={(id) => void saveCard({ activeTemplateId: id })}
                              photos={slots.flatMap((id, i) => {
                                const p = id && photosById.get(id);
                                return p ? [{ src: `${ENGINE_URL}${p.thumbUrl}`, at: adjustments[i] }] : [];
                              })}
                              tone={photoFilter}
                              title={settings.branding.title}
                            />,
                            ] as [string, string, React.ReactNode],
                          ]
                        : []),
                      [
                        "place",
                        "จัดรูป",
                        <>
                          {filledCount === 0 && <p className="mute">แตะรูปก่อน</p>}
                          {filledCount > 0 && (
                            <div className="row">
                              <div className="opts" role="group" aria-label="การวางรูป">
                                <button
                                  type="button"
                                  aria-pressed={!allContain}
                                  onClick={() =>
                                    setAdjustments((p) => p.map((a) => ({ ...a, fit: "cover" })))
                                  }
                                >
                                  เต็มกรอบ
                                </button>
                                <button
                                  type="button"
                                  aria-pressed={allContain}
                                  onClick={() =>
                                    setAdjustments((p) =>
                                      p.map(() => ({ ...DEFAULT_ADJ, fit: "contain" })),
                                    )
                                  }
                                >
                                  เห็นครบทั้งรูป
                                </button>
                              </div>
                              <div className="links">
                                <button
                                  type="button"
                                  className="txt"
                                  onClick={() => setEditingCropIndex(slots.findIndex(Boolean))}
                                >
                                  เลื่อนและซูม
                                </button>
                                {filledCount > 1 && (
                                  <button
                                    type="button"
                                    className="txt"
                                    onClick={handleReverseSlots}
                                  >
                                    สลับลำดับ
                                  </button>
                                )}
                                <button type="button" className="txt" onClick={handleClearAllSlots}>
                                  ล้างรูป
                                </button>
                              </div>
                            </div>
                          )}
                        </>,
                      ],
                      [
                        "color",
                        "สี",
                        <>
                          <TonePicker
                            photo={cardPhoto && `${ENGINE_URL}${cardPhoto.thumbUrl}`}
                            value={photoFilter}
                            onChange={setPhotoFilter}
                          />
                          <div>
                            {LAB_SLIDERS.map(([key, label, max]) => (
                              <Slider
                                key={key}
                                id={`lab-${key}`}
                                label={label}
                                min={key === "softGlow" || key === "skin" ? 0 : -max}
                                max={max}
                                step={key === "skin" ? 10 : 1}
                                rest={0}
                                value={photoLab[key]}
                                onChange={(v) => setPhotoLab((prev) => ({ ...prev, [key]: v }))}
                              />
                            ))}
                          </div>
                          <div className="links">
                            <button
                              type="button"
                              className="txt select-none"
                              onPointerDown={() => setComparingOriginal(true)}
                              onPointerUp={() => setComparingOriginal(false)}
                              onPointerLeave={() => setComparingOriginal(false)}
                              onPointerCancel={() => setComparingOriginal(false)}
                            >
                              กดค้างดูก่อนปรับ
                            </button>
                            <button
                              type="button"
                              className="txt"
                              disabled={
                                photoFilter === "original" && LAB_SLIDERS.every(([k]) => !photoLab[k])
                              }
                              onClick={() => {
                                setPhotoFilter("original");
                                setPhotoLab({ ...DEFAULT_PHOTO_LAB });
                              }}
                            >
                              คืนค่าเดิม
                            </button>
                            {isOperatorRole && (
                              <button
                                type="button"
                                className="txt"
                                onClick={() => void handleSaveSettings({ photoLab })}
                              >
                                ใช้สีนี้ทั้งงาน
                              </button>
                            )}
                          </div>
                          {settings.activeLutId && (
                            <p className="small mute">
                              ใช้ไฟล์สี{" "}
                              {luts.find((l) => l.id === settings.activeLutId)?.name ||
                                settings.activeLutId}{" "}
                              ตอนสร้างการ์ด ตัวอย่างบนจอนี้ยังไม่รวมไฟล์สี
                            </p>
                          )}
                        </>,
                      ],
                      ...(isOperatorRole
                        ? [
                            [
                              "text",
                              "ข้อความ",
                              <>
                                <div className="two">
                                  {cardText("title", "ชื่อบนการ์ด")}
                                  {cardText("subtitle", "วันที่")}
                                </div>
                                {cardText("footerText", "ข้อความขอบคุณ")}
                              </>,
                            ] as [string, string, React.ReactNode],
                          ]
                        : []),
                    ]}
                  />
                  <div className="foot">
                    {filledCount === 0 ? (
                      <p className="small mute">แตะรูปเพื่อทำการ์ด</p>
                    ) : (
                      filledCount < requiredSlots && (
                        <p className="small mute">
                          เลือกแล้ว {filledCount} จาก {requiredSlots} รูป ช่องที่เหลือจะใช้รูปซ้ำ
                        </p>
                      )
                    )}

                    {(printerReady || isCowork) && (
                      <div className="row">
                        {isCowork ? (
                          <span>จำนวนพิมพ์</span>
                        ) : (
                          <label className="check">
                            <input
                              id="print-now"
                              type="checkbox"
                              checked={printImmediately}
                              onChange={(e) => setPrintImmediately(e.target.checked)}
                            />
                            พิมพ์ด้วย
                          </label>
                        )}
                        {willPrint && (
                          <div className="count">
                            <button
                              type="button"
                              aria-label="ลดจำนวน"
                              disabled={copies <= 1}
                              onClick={() => setCopies((c) => Math.max(1, c - 1))}
                            >
                              −
                            </button>
                            {copies} แผ่น
                            <button
                              type="button"
                              aria-label="เพิ่มจำนวน"
                              disabled={copies >= 10}
                              onClick={() => setCopies((c) => Math.min(10, c + 1))}
                            >
                              +
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      className="go"
                      disabled={filledCount === 0 || submitting}
                      onClick={() => void handleComposeAndPrint()}
                    >
                      {submitting
                        ? "กำลังสร้าง"
                        : needsApproval
                          ? "ส่งให้โต๊ะหลัก"
                          : willPrint
                            ? "สร้าง QR และพิมพ์"
                            : "สร้าง QR"}
                    </button>

                    {!isCowork && health && !station.ok && <p className="small bad">{station.text}</p>}
                  </div>
                </>
              )}
            </section>
          </div>
        )}

        {isWorkMode && view === "sent" && (
          <div className="pane">
            <div className="row">
              <h2>ส่งแล้ว</h2>
              <div className="links">
                {isOperatorRole && (
                  <button
                    type="button"
                    className="txt"
                    onClick={() => switchMode("gallery", false)}
                  >
                    เปิดจอให้แขก
                  </button>
                )}
              </div>
            </div>
            <div className="find">
              <input
                id="job-search"
                type="search"
                aria-label="รหัสรูป"
                placeholder="รหัสรูป"
                value={jobSearch}
                onChange={(e) => setJobSearch(e.target.value)}
              />
              <div className="opts" role="group" aria-label="สถานะ">
                {(
                  [
                    ["all", "ทั้งหมด"],
                    ["awaiting", `รออนุมัติ${awaitingCount ? ` ${awaitingCount}` : ""}`],
                    ["pending", `รอพิมพ์${pendingPrintCount ? ` ${pendingPrintCount}` : ""}`],
                    ["done", "เสร็จแล้ว"],
                    ["failed", "ไม่สำเร็จ"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={jobFilter === key}
                    onClick={() => setJobFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <ul className="list">
              {filteredJobs.length === 0 && (
                <li className="mute">
                  {jobs.length ? "ไม่มีรายการในส่วนนี้" : "การ์ดที่สร้างแล้วจะอยู่ที่นี่ แตะเพื่อเปิด QR อีกครั้ง"}
                </li>
              )}
              {filteredJobs.map((job) => (
                <li key={job.id} className="job">
                  <button
                    type="button"
                    className="thumb"
                    aria-label={`เปิด QR ${job.uuid}`}
                    onClick={() => setActiveJobId(job.id)}
                  >
                    <img src={`${ENGINE_URL}${job.stripFileUrl}`} alt="" loading="lazy" />
                  </button>
                  <div className="grow">
                    <div>
                      {job.uuid}{" "}
                      <span className="small mute">{formatRelativeTime(job.createdAt)}</span>
                    </div>
                    <div className={job.printStatus === "failed" ? "small bad" : "small mute"}>
                      {jobStatusText(job)} · {job.copies} แผ่น
                      {job.createdBy === "cowork" ? " · จากผู้ช่วย" : ""}
                      {job.printStatus === "failed" && job.errorMessage
                        ? ` · ${job.errorMessage}`
                        : ""}
                    </div>
                  </div>
                  <div className="links">
                    {job.printStatus === "awaiting_approval" && mode === "operator" && (
                      <button
                        type="button"
                        className="go fit"
                        onClick={() => void handleApproveJob(job.id)}
                      >
                        อนุมัติและพิมพ์
                      </button>
                    )}
                    <button type="button" className="txt" onClick={() => setActiveJobId(job.id)}>
                      เปิด QR
                    </button>
                    {mode === "operator" && job.printStatus !== "awaiting_approval" && (
                      <button
                        type="button"
                        className="txt"
                        onClick={() => void handleReprint(job.id)}
                      >
                        {job.printStatus === "failed" ? "พิมพ์อีกครั้ง" : "พิมพ์เพิ่ม"}
                      </button>
                    )}
                    <button
                      type="button"
                      className={removingJobId === job.id ? "txt bad" : "txt"}
                      onClick={() => {
                        if (removingJobId !== job.id) return setRemovingJobId(job.id);
                        setRemovingJobId(null);
                        void handleArchiveJob(job.id);
                      }}
                    >
                      {removingJobId === job.id ? "แตะอีกครั้งเพื่อเอาออก" : "เอาออก"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {!isWorkMode && (
          <div className="pane">
            <div className="row">
              <div>
                <h1>{activeEvent?.name || "รูปจากงานคืนนี้"}</h1>
                <p className="mute">แตะรูปของคุณ แล้วสแกนเพื่อบันทึก</p>
              </div>
              <div className="links">
                {jobs.length > 0 && (
                  <button
                    type="button"
                    className="txt"
                    onClick={() => {
                      setSpotlightIdx(0);
                      setSpotlightOpen(true);
                    }}
                  >
                    โชว์ทีละรูป
                  </button>
                )}
                {!kioskLocked && (
                  <button
                    type="button"
                    className="go fit"
                    onClick={() => switchMode("gallery", true)}
                  >
                    ล็อกจอให้แขกใช้
                  </button>
                )}
              </div>
            </div>
            {jobs.length === 0 ? (
              <div className="message" style={{ minHeight: "50dvh" }}>
                <h2>รูปแรกกำลังจะมา</h2>
              </div>
            ) : (
              <div className="wallgrid big" style={{ paddingInline: 0, marginTop: 18 }}>
                {jobs.map((job) => (
                  <button key={job.id} type="button" onClick={() => setActiveJobId(job.id)}>
                    <img
                      onLoad={markWide}
                      src={`${ENGINE_URL}${job.stripFileUrl}`}
                      alt={`การ์ด ${job.uuid}`}
                      loading="lazy"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {spotlightOpen && spotlightJob && (
        <div className="over page" role="dialog" aria-modal="true" aria-label="โชว์ทีละรูป">
          <div className="qrview">
            <img
              src={`${ENGINE_URL}${spotlightJob.stripFileUrl}`}
              alt={`การ์ด ${spotlightJob.uuid}`}
            />
            <section>
              <h2>{activeEvent?.name || "189 Wedding Studio"}</h2>
              <QRCodeSVG
                value={spotlightJob.guestUrl}
                size={300}
                level="M"
                fgColor="#141414"
                bgColor="#FFFFFF"
              />
              <p className="mute">สแกนเพื่อรับรูปนี้</p>
              <div className="links">
                <button
                  type="button"
                  className="txt"
                  disabled={spotlightIdx <= 0}
                  onClick={() => setSpotlightIdx((i) => Math.max(0, i - 1))}
                >
                  ใหม่กว่า
                </button>
                <button
                  type="button"
                  className="txt"
                  disabled={spotlightIdx >= jobs.length - 1}
                  onClick={() => setSpotlightIdx((i) => Math.min(jobs.length - 1, i + 1))}
                >
                  ก่อนหน้านี้
                </button>
                <button type="button" className="txt" onClick={() => setSpotlightOpen(false)}>
                  ดูทุกรูป
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ==================== KIOSK UNLOCK PIN MODAL ==================== */}
      {unlockOpen && (
        <div
          onClick={() => setUnlockOpen(false)}
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-3xl bg-surface border border-line shadow-modal p-6 text-center space-y-4"
          >
            <div className="w-11 h-11 rounded-2xl bg-accent-soft text-accent mx-auto flex items-center justify-center">
              <IconUnlock className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-semibold text-ink">ปลดล็อกจอ</h3>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value);
                setPinError(false);
              }}
              onKeyDown={(e) => e.key === "Enter" && handleUnlockKiosk()}
              className={`w-full rounded-xl border px-3 py-2.5 text-center tabular-nums text-lg bg-surface-subtle ${
                pinError ? "border-rose-500" : "border-line"
              }`}
              placeholder="••••"
            />
            {pinError && <p className="text-xs text-rose-600">รหัสไม่ถูกต้อง</p>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setUnlockOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-line text-xs font-medium"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={handleUnlockKiosk}
                className="flex-1 py-2.5 rounded-xl bg-btn-primary text-btn-primary-text text-xs font-semibold"
              >
                ปลดล็อก
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== PRE-PRINT PREVIEW MODAL ==================== */}
      {previewOpen && (
        <PrintPreviewModal
          engineUrl={ENGINE_URL}
          template={template}
          slots={slots}
          adjustments={adjustments}
          filter={photoFilter}
          photoLab={photoLab}
          branding={settings.branding}
          photosById={photosById}
          copies={copies}
          printImmediately={willPrint}
          submitting={submitting}
          onEditCropAndClose={() => {
            setPreviewOpen(false);
            const firstIdx = slots.findIndex(Boolean);
            if (firstIdx !== -1) setEditingCropIndex(firstIdx);
          }}
          onConfirmPrint={handleComposeAndPrint}
          onClose={() => setPreviewOpen(false)}
        />
      )}

      {/* ==================== STUDIO SETTINGS MODAL ==================== */}
      {settingsOpen && isOperatorRole && (
        <StudioSettingsModal
          engineUrl={ENGINE_URL}
          settings={settings}
          templates={templates}
          luts={luts}
          events={events}
          activeEvent={activeEvent}
          health={health}
          authStatus={authStatus}
          onSaveAuthConfig={handleSaveAuthConfig}
          onRevokeOtherSessions={handleRevokeOtherSessions}
          onLogout={handleLogout}
          onSaveSettings={handleSaveSettings}
          onOpenFrameBuilder={() => setFrameBuilderOpen(true)}
          onDeleteTemplate={handleDeleteTemplate}
          onUploadLut={handleUploadLut}
          onDeleteLut={handleDeleteLut}
          onOpenWizard={() => {
            setSettingsOpen(false);
            setWizardOpen(true);
          }}
          onUpdateEvent={handleUpdateEvent}
          onActivateEvent={handleActivateEvent}
          onUploadEventMedia={handleUploadEventMedia}
          onDeleteEventMedia={handleDeleteEventMedia}
          onResetPaper={handleResetPaper}
          onRetrySync={handleRetrySync}
          onBackupSession={handleBackupSession}
          onCleanupOrphans={handleCleanupOrphans}
          onResetSession={handleResetSession}
          onCopyText={handleCopyUrl}
          initialTab={settingsTab}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {wizardOpen && (
        <NewEventWizardModal
          engineUrl={ENGINE_URL}
          templates={templates}
          defaultTemplateId={settings.activeTemplateId}
          onCreate={handleWizardCreateEvent}
          onClose={() => setWizardOpen(false)}
        />
      )}

      {frameBuilderOpen && (
        <FrameBuilderModal
          engineUrl={ENGINE_URL}
          onCreated={(tpl) => {
            void fetchAll();
            pushToast(`สร้างและเปิดใช้งานกรอบ "${tpl.name}" แล้ว`, "success");
          }}
          onClose={() => setFrameBuilderOpen(false)}
        />
      )}

      {/* ==================== QR PREVIEW MODAL ==================== */}
      {activeJob && (
        <QrModal
          job={activeJob}
          engineUrl={ENGINE_URL}
          mode={mode === "gallery" ? "gallery" : "operator"}
          kioskLocked={kioskLocked}
          hasPrev={activeJobIndex > 0}
          hasNext={activeJobIndex < jobs.length - 1}
          onPrev={() => setActiveJobId(jobs[activeJobIndex - 1].id)}
          onNext={() => setActiveJobId(jobs[activeJobIndex + 1].id)}
          onClose={() => setActiveJobId(null)}
          onReprint={handleReprint}
          onCopyUrl={handleCopyUrl}
        />
      )}

      {/* ==================== FULL-RES PHOTO LIGHTBOX ==================== */}
      {lightboxPhoto && (
        <LightboxModal
          photo={lightboxPhoto}
          engineUrl={ENGINE_URL}
          folders={activeEvent?.folders || []}
          slotPosition={
            slots.indexOf(lightboxPhoto.id) !== -1 ? slots.indexOf(lightboxPhoto.id) : null
          }
          hasPrev={lightboxIndex > 0}
          hasNext={lightboxIndex < visiblePhotos.length - 1}
          onPrev={() => setLightboxPhotoId(visiblePhotos[lightboxIndex - 1].id)}
          onNext={() => setLightboxPhotoId(visiblePhotos[lightboxIndex + 1].id)}
          onToggleSelect={() => togglePhotoSelection(lightboxPhoto.id)}
          onToggleHidden={() => handleToggleHidden(lightboxPhoto)}
          onChangeFolder={(folder) => void handleChangePhotoFolder(lightboxPhoto.id, folder)}
          onClose={() => setLightboxPhotoId(null)}
        />
      )}

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
