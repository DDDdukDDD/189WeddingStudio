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
} from "@backdrop/shared";
import {
  IconAlert,
  IconCamera,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconCrop,
  IconExpand,
  IconEye,
  IconEyeOff,
  IconFrameMark,
  IconGrid,
  IconGridCompact,
  IconLoader,
  IconLock,
  IconMinus,
  IconMoon,
  IconPlay,
  IconPlus,
  IconPrinter,
  IconQr,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconShuffle,
  IconSparkles,
  IconSun,
  IconTrash,
  IconUnlock,
  IconUpload,
  IconX,
} from "./components/Icons";
import {
  buildCombinedCssFilter,
  LiveStripPreview,
} from "./components/LiveStripPreview";
import { QrModal } from "./components/QrModal";
import { LightboxModal } from "./components/LightboxModal";
import { HealthPopover } from "./components/HealthPopover";
import { StudioSettingsModal } from "./components/StudioSettingsModal";
import { FrameBuilderModal } from "./components/FrameBuilderModal";
import { PrintPreviewModal } from "./components/PrintPreviewModal";
import { LoginScreen } from "./components/LoginScreen";
import { StudioLeftRail, type RailAction } from "./components/StudioLeftRail";
import { NewEventWizardModal } from "./components/NewEventWizardModal";
import { ToastContainer, type ToastMessage } from "./components/ToastContainer";
import { apiFetch, clearAuthToken, getAuthToken, setAuthToken } from "./lib/auth";

const ENGINE_URL =
  import.meta.env.VITE_ENGINE_URL ||
  `http://${window.location.hostname}:3001`;

type AppMode = "operator" | "cowork" | "gallery";
type JobFilter = "all" | "awaiting" | "pending" | "done" | "failed";
type PhotoPrintFilter = "all" | "unprinted" | "printed" | "flagged";
type MobileView = "photos" | "compose" | "queue";

const DEFAULT_ADJ: SlotAdjustment = { offsetX: 0, offsetY: 0, zoom: 1, fit: "cover" };

const FILTER_OPTIONS: Array<{ id: PhotoFilter; label: string }> = [
  { id: "original", label: "Original" },
  { id: "warm", label: "Warm" },
  { id: "bw", label: "B&W" },
  { id: "fade", label: "Fade" },
];

const PHOTO_LAB_PRESETS: Array<{ id: string; label: string; value: PhotoLabSettings }> = [
  { id: "natural", label: "Natural", value: { brightness: 0, contrast: 0, warmth: 0, saturation: 0, softGlow: 0 } },
  { id: "korean", label: "Korean Glow", value: { brightness: 10, contrast: -6, warmth: -2, saturation: -8, softGlow: 20 } },
  { id: "bright", label: "Soft Bright", value: { brightness: 12, contrast: 4, warmth: 4, saturation: 0, softGlow: 14 } },
  { id: "film", label: "Film Warm", value: { brightness: 4, contrast: 8, warmth: 16, saturation: -6, softGlow: 8 } },
];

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
    initialMode === "gallery" &&
    new URLSearchParams(window.location.search).get("kiosk") === "1";

  const [mode, setMode] = useState<AppMode>(initialMode);
  const [mobileView, setMobileView] = useState<MobileView>("photos");
  const [kioskLocked, setKioskLocked] = useState<boolean>(initialKiosk);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState(false);

  const [darkMode, setDarkMode] = useState<boolean>(() =>
    document.documentElement.classList.contains("dark")
  );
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
  const [railCollapsed, setRailCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("189_rail_collapsed") === "1";
    } catch {
      return false;
    }
  });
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
  const [labOpen, setLabOpen] = useState(false);

  const [activeSlotIndex, setActiveSlotIndex] = useState<number | null>(null);
  const [editingCropIndex, setEditingCropIndex] = useState<number | null>(null);
  const [copies, setCopies] = useState(1);
  const [printImmediately, setPrintImmediately] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [panelTab, setPanelTab] = useState<"compose" | "queue">("compose");

  // Photo grid UX state
  const [photoSearch, setPhotoSearch] = useState("");
  const [photoPrintFilter, setPhotoPrintFilter] = useState<PhotoPrintFilter>("all");
  const [photoFolderFilter, setPhotoFolderFilter] = useState<string>("");
  const [auditingPhotos, setAuditingPhotos] = useState(false);
  const [addingZone, setAddingZone] = useState(false);
  const [quickZoneName, setQuickZoneName] = useState("");
  const [photoSort, setPhotoSort] = useState<"newest" | "oldest">("newest");
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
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
    [events, settings.activeEventId]
  );

  const pushToast = useCallback(
    (text: string, tone: ToastMessage["tone"] = "default") => {
      const id = toastIdRef.current++;
      setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3000);
    },
    []
  );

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
        prev[i] ? { ...prev[i] } : { ...DEFAULT_ADJ }
      );
    });
    setEditingCropIndex(null);
    setActiveSlotIndex(null);
  }, [requiredSlots]);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      try {
        localStorage.setItem("backdrop-theme", next ? "dark" : "light");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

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
        next === "gallery" &&
        new URLSearchParams(window.location.search).get("kiosk") === "1";
      setMode(next);
      setKioskLocked(isKiosk);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const fetchAll = useCallback(async (roleOverride?: AuthRole | null) => {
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
  }, [authStatus?.role]);

  useEffect(() => {
    const onUnauthorized = () => {
      clearAuthToken();
      setAuthStatus((prev) =>
        prev ? { ...prev, authenticated: false, authRequired: true, role: null } : null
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
        pushToast("ไม่สามารถเชื่อมต่อ Local Engine ได้", "error");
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
      pushToast("ไม่สามารถโหลดข้อมูลจาก Local Engine ได้", "error");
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
        pushToast(`มีงานใหม่จาก Cowork รออนุมัติ #${job.uuid}`, "accent");
      }
    });

    socket.on("job:updated", (job: PrintJobRecord) => {
      if (!job) return;
      setJobs((prev) => prev.map((x) => (x.id === job.id ? job : x)));
      if (job.printStatus === "failed" && authStatus.role === "operator") {
        pushToast(
          `พิมพ์ไม่สำเร็จ #${job.uuid}${job.errorMessage ? ": " + job.errorMessage : ""}`,
          "error"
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
    [pushToast]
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
    [photos]
  );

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
    [jobs]
  );

  const pendingPrintCount = useMemo(
    () =>
      jobs.filter((j) => j.printStatus === "pending" || j.printStatus === "printing")
        .length,
    [jobs]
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
  const activeJobIndex = activeJobId
    ? jobs.findIndex((j) => j.id === activeJobId)
    : -1;
  const activeJob = activeJobIndex >= 0 ? jobs[activeJobIndex] : null;
  const lightboxIndex = lightboxPhotoId
    ? visiblePhotos.findIndex((p) => p.id === lightboxPhotoId)
    : -1;
  const lightboxPhoto = lightboxIndex >= 0 ? visiblePhotos[lightboxIndex] : null;
  const latestJob = jobs[0] ?? null;

  const remainingSheets = health
    ? Math.max(0, health.paperCapacity - health.totalPrintedSheets)
    : null;
  const lowPaper = remainingSheets !== null && remainingSheets <= 50;
  const lowDisk =
    health?.freeDiskGb !== null &&
    health?.freeDiskGb !== undefined &&
    health.freeDiskGb < 2;

  const labModified =
    photoLab.brightness !== 0 ||
    photoLab.contrast !== 0 ||
    photoLab.warmth !== 0 ||
    photoLab.saturation !== 0 ||
    photoLab.softGlow !== 0;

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
    [activeSlotIndex, editingCropIndex]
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
    [lightboxPhotoId, showHidden, pushToast]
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
    [editingCropIndex]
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
    [pushToast]
  );

  const handleSaveSettings = useCallback(
    async (patch: Partial<StudioSettings>) => {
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
      pushToast("บันทึกการตั้งค่าเรียบร้อยแล้ว", "success");
    },
    [pushToast]
  );

  const handleCreateEvent = useCallback(
    async (input: { name: string; dateText: string; studioCredit: string }) => {
      const res = await apiFetch(`${ENGINE_URL}/api/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, activate: true }),
      });
      if (!res.ok) return;
      await fetchAll();
      pushToast(`สร้างและสลับไปงาน "${input.name}" แล้ว`, "success");
    },
    [fetchAll, pushToast]
  );

  const handleUpdateEvent = useCallback(
    async (id: string, patch: Partial<EventProfile>) => {
      const res = await apiFetch(`${ENGINE_URL}/api/events/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) return;
      const updated = (await res.json()) as EventProfile;
      setEvents((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
    },
    []
  );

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
    [fetchAll, requiredSlots, pushToast]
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
    [pushToast]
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
    [pushToast]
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
        pushToast(folder ? `ย้ายไปโซน "${folder}" แล้ว` : "ย้ายกลับทั่วไปแล้ว", "success");
      }
    },
    [pushToast]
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
        `Pic Guard ตรวจแล้ว ${data.scanned} ใบ • พบควรตรวจ ${data.flagged} ใบ`,
        data.flagged > 0 ? "accent" : "success"
      );
    } catch (err: any) {
      pushToast(err?.message || "Pic Guard สแกนไม่สำเร็จ", "error");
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
        : "ยังไม่ได้ตั้งค่า Cloudflare R2",
      data.cloudEnabled ? "success" : "default"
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
        total > 0
          ? `ล้างไฟล์กำพร้าแล้ว ${total} ไฟล์ (คืนพื้นที่ ${data.freedMb} MB)`
          : "ไม่มีไฟล์กำพร้าตกค้าง ระบบสะอาดอยู่แล้ว";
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
        (f) =>
          /^image\/(jpeg|jpg|png|webp)$/i.test(f.type) ||
          /\.(jpe?g|png|webp)$/i.test(f.name)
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
            body: JSON.stringify({ filename: file.name, dataUrl }),
          });
          if (res.ok) okCount++;
        } catch {
          // continue
        }
      }
      if (okCount > 0) {
        pushToast(`เพิ่มรูปเข้า Watch Folder แล้ว ${okCount} ใบ`, "success");
      } else {
        pushToast("ไม่สามารถเพิ่มรูปได้", "error");
      }
    },
    [pushToast]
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
    [fetchAll, pushToast]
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
    [handleSaveSettings, pushToast]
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
    [settings.activeLutId, pushToast]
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
    [pushToast]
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
    [pushToast]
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
          shouldPrint: printImmediately,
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
          : printImmediately
          ? `สร้างกรอบ & ส่งพิมพ์ #${job.uuid} (${copies} แผ่น)`
          : `สร้างไฟล์ & QR #${job.uuid} เรียบร้อย`,
        "success"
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
    [pushToast]
  );

  const handleUnlockKiosk = () => {
    if (!settings.kioskPin || pinInput === settings.kioskPin) {
      setUnlockOpen(false);
      setPinInput("");
      setPinError(false);
      switchMode("gallery", false);
      pushToast("ปลดล็อกโหมด Kiosk แล้ว", "success");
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
      if (
        e.key === "Enter" &&
        !isTyping &&
        mode === "operator" &&
        !previewOpen &&
        !settingsOpen &&
        !spotlightOpen &&
        filledCount === requiredSlots &&
        !submitting
      ) {
        handleComposeAndPrint();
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

  const toggleRailCollapse = useCallback(() => {
    setRailCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("189_rail_collapsed", next ? "1" : "0");
      } catch {}
      return next;
    });
  }, []);

  const openSettingsTab = useCallback((t: "frame" | "event" | "printer" | "system") => {
    setSettingsTab(t);
    setSettingsOpen(true);
  }, []);

  const handleRailSelect = useCallback(
    (item: RailAction) => {
      if (item === "new-event") {
        setSettingsOpen(false);
        setWizardOpen(true);
      } else if (item === "studio") {
        setSettingsOpen(false);
        switchMode("operator", false);
      } else if (item === "sharing") {
        setSettingsOpen(false);
        switchMode("gallery", false);
      } else if (item === "frames") {
        openSettingsTab("frame");
      } else if (item === "sync") {
        openSettingsTab("printer");
      } else if (item === "event") {
        openSettingsTab("event");
      } else {
        openSettingsTab("system");
      }
    },
    [switchMode, openSettingsTab]
  );

  const handleWizardCreateEvent = useCallback(
    async (payload: {
      name: string;
      dateText: string;
      studioCredit: string;
      templateId: string;
      folders: string[];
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
      await handleUpdateEvent(created.id, {
        folders: payload.folders,
        activeFolder: payload.folders[0] || "",
      });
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
    [handleUpdateEvent, handleSaveSettings, handleUploadEventMedia, fetchAll, pushToast]
  );

  const activeRailItem: RailAction = settingsOpen
    ? settingsTab === "frame"
      ? "frames"
      : settingsTab === "printer"
      ? "sync"
      : settingsTab === "event"
      ? "event"
      : "settings"
    : mode === "gallery"
    ? "sharing"
    : "studio";

  const spotlightJob = jobs[spotlightIdx] ?? jobs[0] ?? null;
  const userRole: AuthRole = authStatus?.role || "operator";
  const isOperatorRole = userRole === "operator";
  const isWorkMode = (mode === "operator" || mode === "cowork") && !kioskLocked;

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-accent">
          <span className="monogram-seal w-12 h-12 rounded-2xl bg-surface border border-accent/35 flex items-center justify-center font-serif text-xl font-semibold">
            189
          </span>
          <span className="text-[10px] uppercase tracking-[0.28em] text-ink-subtle">
            189 Wedding Studio
          </span>
        </div>
      </div>
    );
  }

  if (authStatus && authStatus.authRequired && !authStatus.authenticated) {
    return (
      <LoginScreen
        engineUrl={ENGINE_URL}
        authStatus={authStatus}
        darkMode={darkMode}
        onToggleDarkMode={toggleDarkMode}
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

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink pb-20 lg:pb-0">
      {/* Sticky Minimal Luxury Header */}
      <header className="relative sticky top-0 z-30 h-16 sm:h-[82px] border-b border-line/80 bg-canvas/90 backdrop-blur-2xl px-3 sm:px-8 flex items-center justify-between gap-2">
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-px hairline-gold" />
        <button
          type="button"
          onClick={() => !kioskLocked && switchMode("operator")}
          className="flex items-center gap-3 sm:gap-3.5 shrink-0 min-w-0 group"
        >
          <span className="monogram-seal relative w-10 h-10 sm:w-[46px] sm:h-[46px] rounded-[14px] bg-gradient-to-br from-surface via-surface to-accent-soft/60 border border-accent/45 text-accent flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-[1.03]">
            <span className="pointer-events-none absolute inset-[3px] rounded-[10px] border border-accent/25" />
            <span className="font-display text-[15px] sm:text-[17px] font-medium tracking-[0.04em] leading-none">
              189
            </span>
          </span>
          <div className="hidden sm:flex flex-col text-left leading-none min-w-0">
            <div className="flex items-baseline gap-2 whitespace-nowrap overflow-visible pb-1 pr-1">
              <span className="font-display text-[23px] lg:text-[26px] font-medium tracking-[0.08em] text-accent leading-[1.15]">
                189
              </span>
              <span className="font-serif italic text-[27px] lg:text-[31px] font-medium tracking-[0.015em] text-ink leading-[1.18]">
                Wedding Studio
              </span>
            </div>
            <div className="flex items-center gap-2 -mt-0.5 min-w-0">
              <span className="h-px w-4 bg-accent/55 shrink-0" />
              <span className="text-[10px] tracking-[0.28em] uppercase text-ink-subtle truncate max-w-[260px]">
                {activeEvent?.name || template?.name || "Bespoke Photobooth"}
              </span>
            </div>
          </div>
        </button>

        {/* Center: Mode Switcher (Operator only) */}
        {!kioskLocked && isOperatorRole && (
          <nav
            className="inline-flex items-center rounded-full bg-surface-subtle/80 border border-line p-0.5 text-[11px] sm:text-xs tracking-[0.02em]"
            aria-label="สลับโหมดหน้าจอ"
          >
            {(
              [
                ["operator", "Operator"],
                ["cowork", "Cowork"],
                ["gallery", "Sharing"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => switchMode(m, false)}
                className={`rounded-full px-3 sm:px-4 py-1.5 font-medium transition-all duration-200 ${
                  mode === m
                    ? "bg-surface text-ink shadow-sm border border-accent/30"
                    : "text-ink-muted hover:text-ink border border-transparent"
                }`}
              >
                {label}
                {m === "operator" && awaitingCount > 0 && (
                  <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                )}
              </button>
            ))}
          </nav>
        )}

        {!kioskLocked && userRole === "cowork" && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft border border-accent/30 px-3 py-1 text-[11px] font-medium text-accent">
            Cowork Mode
          </span>
        )}

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {!kioskLocked && isOperatorRole ? (
            <>
              <HealthPopover
                health={health}
                connected={connected}
                onCopyUrl={handleCopyUrl}
                onOpenSettings={() => setSettingsOpen(true)}
                onRetrySync={handleRetrySync}
              />
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="hidden sm:flex w-8 h-8 rounded-full border border-line bg-surface/80 hover:border-line-strong text-ink-muted hover:text-ink items-center justify-center transition"
                title="ตั้งค่าสตูดิโอ"
              >
                <IconSettings className="w-4 h-4" />
              </button>
              {(authStatus?.authRequired || authStatus?.configured.operator) && (
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="hidden sm:inline-flex items-center gap-1 rounded-full border border-line bg-surface/80 hover:border-rose-500/40 hover:text-rose-600 px-2.5 h-8 text-[11px] font-medium text-ink-muted transition"
                  title="ออกจากระบบ"
                >
                  <IconUnlock className="w-3.5 h-3.5" />
                  <span>ออก</span>
                </button>
              )}
            </>
          ) : !kioskLocked && userRole === "cowork" ? (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1 rounded-full border border-line bg-surface/80 hover:border-rose-500/40 hover:text-rose-600 px-3 h-8 text-[11px] font-medium text-ink-muted transition"
            >
              <IconUnlock className="w-3.5 h-3.5" />
              <span>ออกจากระบบ</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (userRole === "sharing") {
                  if (window.confirm("ต้องการออกจากระบบโหมด Sharing ใช่ไหมครับ?")) {
                    void handleLogout();
                  }
                  return;
                }
                if (!settings.kioskPin) {
                  switchMode("gallery", false);
                  pushToast("ปลดล็อกโหมด Kiosk แล้ว");
                } else {
                  setPinInput("");
                  setPinError(false);
                  setUnlockOpen(true);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/80 px-3 py-1.5 text-[11px] font-medium text-ink-subtle hover:text-ink"
            >
              <IconLock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Kiosk</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleDarkMode}
            className="w-8 h-8 rounded-full border border-line bg-surface/80 hover:border-line-strong text-ink-muted hover:text-ink flex items-center justify-center transition"
            aria-label="สลับธีมสี"
          >
            {darkMode ? <IconSun className="w-4 h-4" /> : <IconMoon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Low Paper / Low Disk / Cowork Banner */}
      {isWorkMode && (lowPaper || lowDisk || mode === "cowork") && (
        <div
          className={`border-b px-4 sm:px-6 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
            mode === "cowork"
              ? "bg-accent-soft border-accent/25 text-ink"
              : "bg-amber-500/12 border-amber-500/25 text-amber-800 dark:text-amber-300"
          }`}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            {mode === "cowork" ? (
              <>
                <IconSparkles className="w-3.5 h-3.5 text-accent shrink-0" />
                โหมดผู้ช่วยมือถือ (Cowork) —{" "}
                {settings.autoPrintCowork
                  ? "ส่งพิมพ์อัตโนมัติทันที"
                  : "งานที่ส่งจะไปรอโต๊ะหลักกดอนุมัติพิมพ์"}
              </>
            ) : (
              <>
                <IconAlert className="w-4 h-4 shrink-0" />
                {lowPaper && `กระดาษพิมพ์เหลือน้อย: ประมาณ ${remainingSheets} แผ่น`}
                {lowPaper && lowDisk ? " • " : ""}
                {lowDisk && `พื้นที่ดิสก์เหลือน้อย: ${health?.freeDiskGb} GB`}
              </>
            )}
          </span>
          {mode !== "cowork" && (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="underline font-semibold shrink-0"
            >
              ตรวจสอบ
            </button>
          )}
        </div>
      )}

      {/* ==================== WORKSPACE SHELL (Left Rail + Main) ==================== */}
      <div className="flex-1 flex min-w-0">
        {isOperatorRole && !kioskLocked && (
          <StudioLeftRail
            activeItem={activeRailItem}
            collapsed={railCollapsed}
            health={health}
            connected={connected}
            awaitingCount={awaitingCount}
            onToggleCollapse={toggleRailCollapse}
            onSelect={handleRailSelect}
          />
        )}

      {isWorkMode ? (
        <main className="flex-1 min-w-0 w-full max-w-[1580px] mx-auto px-3 sm:px-6 py-4 sm:py-5 grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-start">
          {/* Left: Camera Contact Sheet */}
          <section
            className={`${
              mobileView === "photos" ? "flex" : "hidden lg:flex"
            } lg:col-span-6 xl:col-span-7 flex-col gap-3.5 rounded-3xl transition ${
              draggingExternal ? "ring-2 ring-accent ring-offset-4 ring-offset-canvas" : ""
            }`}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("Files")) {
                e.preventDefault();
                setDraggingExternal(true);
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setDraggingExternal(false);
              }
            }}
            onDrop={(e) => {
              if (e.dataTransfer.files?.length > 0) {
                e.preventDefault();
                setDraggingExternal(false);
                void handleUploadFiles(e.dataTransfer.files);
              }
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void handleUploadFiles(e.target.files);
                  e.target.value = "";
                }
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void handleUploadFiles(e.target.files);
                  e.target.value = "";
                }
              }}
            />

            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-baseline gap-2">
                <h1 className="text-base sm:text-lg font-semibold tracking-tight text-ink">
                  ภาพจากกล้อง
                </h1>
                <span className="text-[11px] font-medium text-ink-muted tabular-nums bg-surface-subtle border border-line rounded-full px-2 py-0.5">
                  {photos.length - hiddenCount} ใบ
                </span>
                {connected && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold tracking-[0.12em] uppercase text-emerald-700 dark:text-emerald-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Live
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <div className="relative">
                  <IconSearch className="w-3.5 h-3.5 text-ink-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={photoSearch}
                    onChange={(e) => setPhotoSearch(e.target.value)}
                    placeholder="ค้นหา..."
                    className="w-28 sm:w-36 rounded-full border border-line bg-surface pl-8 pr-6 py-1.5 text-xs text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent"
                  />
                  {photoSearch && (
                    <button
                      type="button"
                      onClick={() => setPhotoSearch("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-subtle"
                    >
                      <IconX className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setPhotoSort((s) => (s === "newest" ? "oldest" : "newest"))}
                  className="rounded-full border border-line bg-surface px-2.5 sm:px-3 py-1.5 text-[11px] font-medium text-ink-muted hover:text-ink"
                >
                  {photoSort === "newest" ? "ใหม่สุด" : "เก่าสุด"}
                </button>

                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowHidden((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[11px] font-medium ${
                      showHidden
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-surface text-ink-muted"
                    }`}
                  >
                    {showHidden ? <IconEye className="w-3 h-3" /> : <IconEyeOff className="w-3 h-3" />}
                    {hiddenCount}
                  </button>
                )}

                <div className="hidden sm:inline-flex rounded-full border border-line bg-surface p-0.5">
                  <button
                    type="button"
                    onClick={() => setDensity("comfortable")}
                    className={`w-7 h-6 rounded-full flex items-center justify-center ${
                      density === "comfortable" ? "bg-surface-subtle text-ink" : "text-ink-subtle"
                    }`}
                  >
                    <IconGrid className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDensity("compact")}
                    className={`w-7 h-6 rounded-full flex items-center justify-center ${
                      density === "compact" ? "bg-surface-subtle text-ink" : "text-ink-subtle"
                    }`}
                  >
                    <IconGridCompact className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-medium ${
                    mode === "cowork"
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-surface text-ink"
                  }`}
                  title="เปิดกล้องมือถือถ่ายตรงเข้า Watch Folder"
                >
                  <IconCamera className="w-3.5 h-3.5" />
                  ถ่ายรูป
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-medium text-ink"
                >
                  <IconUpload className="w-3.5 h-3.5" />
                  เพิ่มรูป
                </button>

                {photos.length > hiddenCount && (
                  <button
                    type="button"
                    onClick={handleFillLatest}
                    className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent-soft px-3 py-1.5 text-[11px] font-medium text-accent"
                  >
                    <IconSparkles className="w-3.5 h-3.5" />
                    {requiredSlots} ล่าสุด
                  </button>
                )}
              </div>
            </div>

            {/* Compact Single-Row Filter + Smart Pic Guard + Zone Pills */}
            {photos.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {(
                  [
                    ["all", "ทั้งหมด"],
                    ["unprinted", "ยังไม่พิมพ์"],
                    ["printed", "พิมพ์แล้ว"],
                    ["flagged", flaggedCount > 0 ? `ควรตรวจ (${flaggedCount})` : "ควรตรวจ"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setPhotoPrintFilter(k)}
                    className={`rounded-full px-2.5 py-1 font-medium border transition ${
                      photoPrintFilter === k
                        ? k === "flagged"
                          ? "border-amber-500 bg-amber-500 text-white"
                          : "border-ink bg-btn-primary text-btn-primary-text"
                        : k === "flagged" && flaggedCount > 0
                        ? "border-amber-500/45 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        : "border-line bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={auditingPhotos}
                  onClick={() => void handleAuditPhotos()}
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-surface hover:border-accent/50 px-2.5 py-1 font-medium text-ink-muted hover:text-accent transition disabled:opacity-50"
                  title="วิเคราะห์รูปเบลอ มืด/จ้า และรูปซ้ำด้วย Local Pic Guard ($0 ค่า AI)"
                >
                  <IconSparkles className="w-3 h-3" />
                  {auditingPhotos ? "สแกน..." : "Pic Guard"}
                </button>

                <span className="h-4 w-px bg-line mx-0.5 hidden sm:inline-block" />

                <button
                  type="button"
                  onClick={() => setPhotoFolderFilter("")}
                  className={`rounded-full px-2.5 py-1 border transition ${
                    photoFolderFilter === ""
                      ? "border-accent bg-accent-soft text-accent font-medium"
                      : "border-line bg-surface text-ink-muted"
                  }`}
                >
                  ทุกโซน
                </button>
                {(activeEvent?.folders || []).map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={async () => {
                      setPhotoFolderFilter(photoFolderFilter === z ? "" : z);
                      if (activeEvent && isOperatorRole) {
                        await handleUpdateEvent(activeEvent.id, {
                          activeFolder: photoFolderFilter === z ? "" : z,
                        });
                      }
                    }}
                    className={`rounded-full px-2.5 py-1 border transition ${
                      photoFolderFilter === z
                        ? "border-accent bg-accent-soft text-accent font-medium"
                        : "border-line bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    {z}
                  </button>
                ))}
                {isOperatorRole && !addingZone && (
                  <button
                    type="button"
                    onClick={() => setAddingZone(true)}
                    className="rounded-full px-2 py-1 border border-dashed border-line-strong text-ink-subtle hover:text-accent hover:border-accent/50 transition"
                  >
                    + โซน
                  </button>
                )}
                {isOperatorRole && addingZone && activeEvent && (
                  <form
                    className="inline-flex items-center gap-1"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const name = quickZoneName.trim().slice(0, 40);
                      if (!name) {
                        setAddingZone(false);
                        return;
                      }
                      const nextFolders = Array.from(
                        new Set([...(activeEvent.folders || []), name])
                      );
                      await handleUpdateEvent(activeEvent.id, {
                        folders: nextFolders,
                        activeFolder: name,
                      });
                      setPhotoFolderFilter(name);
                      setQuickZoneName("");
                      setAddingZone(false);
                    }}
                  >
                    <input
                      autoFocus
                      type="text"
                      value={quickZoneName}
                      onChange={(e) => setQuickZoneName(e.target.value)}
                      onBlur={() => !quickZoneName.trim() && setAddingZone(false)}
                      placeholder="เช่น พิธีเช้า"
                      className="w-24 rounded-full border border-accent bg-surface px-2.5 py-0.5 text-[11px] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-full bg-accent text-white px-2 py-0.5 text-[10px]"
                    >
                      เพิ่ม
                    </button>
                  </form>
                )}
                {settings.activeLutId && (
                  <span className="ml-auto rounded-full bg-accent-soft border border-accent/25 text-accent px-2.5 py-0.5 text-[10px] font-semibold">
                    LUT: {luts.find((l) => l.id === settings.activeLutId)?.name || settings.activeLutId}
                  </span>
                )}
              </div>
            )}

            {activeSlotIndex !== null && (
              <div className="flex items-center justify-between rounded-2xl bg-accent-soft border border-accent/30 px-4 py-2 text-xs text-ink animate-fade-up">
                <span>
                  กำลังเลือกภาพลง <strong className="text-accent">ช่องที่ {activeSlotIndex + 1}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveSlotIndex(null)}
                  className="text-ink-muted font-medium"
                >
                  ยกเลิก
                </button>
              </div>
            )}

            {photos.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-line-strong bg-surface/60 px-6 py-16 text-center">
                <div className="w-12 h-12 rounded-2xl bg-surface-subtle border border-line mx-auto flex items-center justify-center text-ink-subtle mb-3">
                  <IconCamera className="w-5 h-5" />
                </div>
                <p className="font-serif text-2xl text-ink">รอภาพชุดแรกจากกล้อง</p>
                <p className="text-xs text-ink-muted mt-2 max-w-sm mx-auto leading-relaxed">
                  ส่งรูปผ่านสาย Tether, <strong>Camera FTP ไร้สาย</strong> (ตั้งค่าในฟันเฟือง) หรือกดปุ่ม <strong>เพิ่มรูป</strong>
                </p>
              </div>
            ) : visiblePhotos.length === 0 ? (
              <div className="rounded-3xl border border-line bg-surface p-12 text-center text-sm text-ink-muted">
                ไม่พบภาพที่ตรงเงื่อนไข
              </div>
            ) : (
              <div
                className={
                  density === "compact"
                    ? "grid grid-cols-3 sm:grid-cols-4 gap-2 sm:gap-2.5"
                    : "grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3.5"
                }
              >
                {visiblePhotos.map((photo) => {
                  const slotIdx = slots.indexOf(photo.id);
                  const isSelected = slotIdx !== -1;
                  const isNew = newPhotoIds.has(photo.id);

                  return (
                    <div
                      key={photo.id}
                      draggable={!photo.hidden}
                      onDragStart={(e) => {
                        e.dataTransfer.setData("application/x-backdrop-photo", photo.id);
                        e.dataTransfer.effectAllowed = "copyMove";
                      }}
                      onClick={() => !photo.hidden && togglePhotoSelection(photo.id)}
                      onDoubleClick={() => setLightboxPhotoId(photo.id)}
                      className={`group relative cursor-pointer overflow-hidden rounded-xl border bg-surface transition-all duration-300 ease-studio animate-fade-up ${
                        photo.hidden
                          ? "opacity-45 border-dashed border-line-strong"
                          : isSelected
                          ? "border-accent/80 ring-1 ring-accent/45 shadow-card -translate-y-0.5"
                          : "border-line hover:border-accent/40 hover:shadow-card"
                      }`}
                    >
                      <div className="aspect-[4/3] overflow-hidden bg-surface-subtle relative">
                        <img
                          src={`${ENGINE_URL}${photo.thumbUrl}`}
                          alt={photo.filename}
                          loading="lazy"
                          style={{
                            filter:
                              isSelected && (photoFilter !== "original" || labModified)
                                ? buildCombinedCssFilter(photoFilter, photoLab)
                                : undefined,
                          }}
                          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                        />

                        {isNew && !isSelected && !photo.hidden && (
                          <span className="absolute top-2 left-2 rounded-full bg-[#1A1917]/80 text-[#E5C98E] px-2 py-0.5 text-[9px] font-semibold uppercase animate-badge-pop">
                            NEW
                          </span>
                        )}

                        {!isNew && !photo.hidden && (photo.usedCount ?? 0) > 0 && (
                          <span className="absolute top-2 left-2 rounded-full bg-emerald-600/90 text-white px-2 py-0.5 text-[9px] font-semibold inline-flex items-center gap-0.5">
                            <IconCheck className="w-2.5 h-2.5" />
                            พิมพ์แล้ว
                          </span>
                        )}

                        {!photo.hidden && (photo.qualityFlags?.length ?? 0) > 0 && (
                          <span
                            className={`absolute ${
                              isNew || (photo.usedCount ?? 0) > 0 ? "top-8" : "top-2"
                            } left-2 rounded-full bg-amber-500/90 text-white px-2 py-0.5 text-[9px] font-semibold shadow-sm backdrop-blur-sm`}
                            title={`คมชัด ${photo.sharpness ?? "-"} • แสง ${photo.avgLuma ?? "-"}`}
                          >
                            {photo.qualityFlags!.includes("blurry")
                              ? "เบลอ?"
                              : photo.qualityFlags!.includes("duplicate")
                              ? "ซ้ำ?"
                              : photo.qualityFlags!.includes("dark")
                              ? "มืด?"
                              : "จ้า?"}
                          </span>
                        )}

                        {photo.hidden ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleHidden(photo);
                            }}
                            className="absolute inset-0 flex items-center justify-center bg-black/30 text-white text-[11px] font-medium gap-1"
                          >
                            <IconEye className="w-3.5 h-3.5" />
                            แสดงคืน
                          </button>
                        ) : (
                          <>
                            {isSelected ? (
                              <span className="absolute top-2 right-2 w-7 h-7 rounded-full bg-accent text-white text-xs font-bold flex items-center justify-center shadow-md ring-2 ring-white/90 animate-badge-pop">
                                {slotIdx + 1}
                              </span>
                            ) : (
                              <span className="absolute top-2 right-2 w-6 h-6 rounded-full border border-white/80 bg-black/25 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white">
                                <IconPlus className="w-3 h-3" />
                              </span>
                            )}

                            <div className="absolute bottom-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleToggleHidden(photo);
                                }}
                                className="w-7 h-7 rounded-full bg-black/45 hover:bg-black/75 text-white flex items-center justify-center"
                                title="ซ่อนรูปเสีย"
                              >
                                <IconEyeOff className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLightboxPhotoId(photo.id);
                                }}
                                className="w-7 h-7 rounded-full bg-black/45 hover:bg-black/75 text-white flex items-center justify-center"
                                title="ดูภาพขยาย"
                              >
                                <IconExpand className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>

                      {density === "comfortable" && (
                        <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate text-ink-muted font-medium">
                            {photo.filename.replace(/^\d+_/, "")}
                          </span>
                          <span className="shrink-0 text-[10px] text-ink-subtle tabular-nums">
                            {formatRelativeTime(photo.capturedAt)}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Right: Sticky Studio Panel (shown on mobile based on bottom tab!) */}
          <aside
            className={`${
              mobileView === "compose" || mobileView === "queue"
                ? "flex"
                : "hidden lg:flex"
            } lg:col-span-6 xl:col-span-5 lg:sticky lg:top-[98px] flex-col gap-3.5`}
          >
            <div className="rounded-2xl bg-surface border border-line/90 shadow-card overflow-hidden">
              {/* Desktop tabs */}
              <div className="hidden lg:flex px-4 pt-3.5 border-b border-line/80 items-center gap-4">
                <button
                  type="button"
                  onClick={() => setPanelTab("compose")}
                  className={`flex-1 pb-3 text-[12px] tracking-[0.02em] font-medium border-b-2 transition-all ${
                    panelTab === "compose"
                      ? "border-accent text-ink"
                      : "border-transparent text-ink-muted hover:text-ink"
                  }`}
                >
                  จัดกรอบ &amp; พิมพ์
                </button>
                <button
                  type="button"
                  onClick={() => setPanelTab("queue")}
                  className={`flex-1 pb-3 text-[12px] tracking-[0.02em] font-medium border-b-2 transition-all inline-flex items-center justify-center gap-1.5 ${
                    panelTab === "queue"
                      ? "border-accent text-ink"
                      : "border-transparent text-ink-muted hover:text-ink"
                  }`}
                >
                  <span>คิวพิมพ์</span>
                  <span className="rounded-full bg-surface-subtle border border-line px-1.5 py-0 text-[10px] tabular-nums text-ink-muted">
                    {jobs.length}
                  </span>
                  {(awaitingCount > 0 || pendingPrintCount > 0) && (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                  )}
                </button>
              </div>

              {(mobileView === "compose" || (mobileView === "photos" && panelTab === "compose")) ? (
                <div className="p-4 sm:p-5 flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-ink truncate">
                      {template?.name || "Wedding Classic 2×6"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="shrink-0 text-[11px] font-medium text-accent hover:underline"
                    >
                      เปลี่ยนกรอบ
                    </button>
                  </div>

                  {(() => {
                    const isLandscapeTpl = Boolean(
                      template && template.canvasWidth > template.canvasHeight
                    );
                    const firstFilledIdx = slots.findIndex(Boolean);
                    const allContain =
                      filledCount > 0 &&
                      slots.every((s, i) => !s || adjustments[i]?.fit === "contain");

                    return (
                      <div
                        className={
                          isLandscapeTpl
                            ? "flex flex-col gap-3"
                            : "grid grid-cols-12 gap-3 sm:gap-4 items-start"
                        }
                      >
                        <div className={isLandscapeTpl ? "w-full flex flex-col items-center relative" : "col-span-8 flex flex-col items-center relative"}>
                          {comparingOriginal && (
                            <span className="pointer-events-none absolute top-2 z-20 rounded-full bg-black/75 text-[#E5C98E] px-2.5 py-0.5 text-[10px] font-medium tracking-wide backdrop-blur-sm">
                              ต้นฉบับ (Before)
                            </span>
                          )}
                          <LiveStripPreview
                            engineUrl={ENGINE_URL}
                            template={template}
                            slots={slots}
                            adjustments={adjustments}
                            filter={comparingOriginal ? "original" : photoFilter}
                            photoLab={comparingOriginal ? DEFAULT_PHOTO_LAB : photoLab}
                            branding={settings.branding}
                            photosById={photosById}
                            activeSlotIndex={activeSlotIndex}
                            editingCropIndex={editingCropIndex}
                            onSelectSlotTarget={(idx) =>
                              setActiveSlotIndex((curr) => (curr === idx ? null : idx))
                            }
                            onEditCrop={setEditingCropIndex}
                            onChangeAdjustment={handleChangeAdjustment}
                            onClearSlot={handleClearSlot}
                            onMoveSlot={handleMoveSlot}
                            onDropPhotoToSlot={handleDropPhotoToSlot}
                          />
                          {filledCount === 0 && (
                            <p className="mt-2 text-[11px] text-ink-subtle font-light text-center">
                              เลือกภาพจากด้านซ้ายเพื่อดูพรีวิวขนาดจริง
                            </p>
                          )}
                        </div>

                        <div className={isLandscapeTpl ? "flex flex-col gap-3" : "col-span-4 flex flex-col gap-2.5 pt-1"}>
                          <div>
                            <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-subtle">
                              Progress
                            </div>
                            <div className="text-base font-semibold text-ink tabular-nums">
                              {filledCount} / {requiredSlots} รูป
                            </div>
                            <div className="flex items-center gap-1 mt-1.5">
                              {slots.map((s, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() =>
                                    setActiveSlotIndex((curr) => (curr === idx ? null : idx))
                                  }
                                  className={`h-1.5 flex-1 rounded-full ${
                                    s ? "bg-accent" : activeSlotIndex === idx ? "bg-accent/50 animate-pulse" : "bg-line"
                                  }`}
                                />
                              ))}
                            </div>
                          </div>

                          {filledCount > 0 && (
                            <div className="flex flex-col gap-1">
                              <div className="grid grid-cols-2 gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAdjustments((prev) => prev.map((a) => ({ ...a, fit: "cover" })))
                                  }
                                  className={`rounded-lg py-1.5 text-[10px] font-semibold border ${
                                    !allContain
                                      ? "border-accent bg-accent-soft text-accent"
                                      : "border-line bg-surface text-ink-muted"
                                  }`}
                                >
                                  เต็มกรอบ
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAdjustments((prev) =>
                                      prev.map(() => ({
                                        offsetX: 0,
                                        offsetY: 0,
                                        zoom: 1,
                                        fit: "contain",
                                      }))
                                    )
                                  }
                                  className={`rounded-lg py-1.5 text-[10px] font-semibold border ${
                                    allContain
                                      ? "border-accent bg-accent-soft text-accent"
                                      : "border-line bg-surface text-ink-muted"
                                  }`}
                                >
                                  เห็นครบ
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingCropIndex((curr) =>
                                    curr !== null ? null : firstFilledIdx
                                  )
                                }
                                className="w-full inline-flex items-center justify-center gap-1 rounded-xl border border-line bg-surface py-1.5 text-[10px] font-medium text-ink"
                              >
                                <IconCrop className="w-3 h-3" />
                                จัดตำแหน่ง / ซูม
                              </button>
                            </div>
                          )}

                          <div>
                            <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-subtle mb-1">
                              Color Tone
                            </div>
                            <div className={isLandscapeTpl ? "grid grid-cols-4 gap-1" : "grid grid-cols-2 gap-1"}>
                              {FILTER_OPTIONS.map((f) => (
                                <button
                                  key={f.id}
                                  type="button"
                                  onClick={() => setPhotoFilter(f.id)}
                                  className={`rounded-lg py-1.5 text-[10px] font-semibold border ${
                                    photoFilter === f.id
                                      ? "border-accent bg-accent-soft text-accent"
                                      : "border-line bg-surface text-ink-muted"
                                  }`}
                                >
                                  {f.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setLabOpen((v) => !v)}
                            className={`w-full rounded-xl border py-1.5 text-[11px] font-medium transition ${
                              labOpen || labModified
                                ? "border-accent bg-accent-soft text-accent"
                                : "border-line bg-surface text-ink-muted hover:text-ink"
                            }`}
                          >
                            Photo Lab {labModified ? "• ปรับแล้ว" : ""}
                          </button>

                          <div className="flex gap-1">
                            {requiredSlots > 1 && (
                              <button
                                type="button"
                                onClick={handleReverseSlots}
                                disabled={filledCount < 2}
                                className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl border border-line bg-surface disabled:opacity-40 py-1.5 text-[10px] font-medium text-ink"
                              >
                                <IconShuffle className="w-3 h-3" />
                                สลับ
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={handleClearAllSlots}
                              disabled={filledCount === 0}
                              className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl border border-line bg-surface disabled:opacity-40 py-1.5 text-[10px] font-medium text-ink-muted"
                            >
                              <IconTrash className="w-3 h-3" />
                              ล้าง
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Collapsible Photo Lab Sliders + 4 Wedding Presets + Hold-to-Compare */}
                  {labOpen && (
                    <div className="rounded-2xl border border-line bg-surface-subtle/70 p-3 space-y-2.5 animate-fade-up">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-ink">Photo Lab</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onPointerDown={() => setComparingOriginal(true)}
                            onPointerUp={() => setComparingOriginal(false)}
                            onPointerLeave={() => setComparingOriginal(false)}
                            onPointerCancel={() => setComparingOriginal(false)}
                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium select-none transition ${
                              comparingOriginal
                                ? "border-accent bg-accent text-white"
                                : "border-line bg-surface text-ink-muted hover:text-ink"
                            }`}
                          >
                            กดค้างเทียบก่อน-หลัง
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveSettings({ photoLab })}
                            className="text-accent font-semibold text-[10.5px]"
                          >
                            จำค่า
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-1">
                        {PHOTO_LAB_PRESETS.map((pr) => {
                          const active =
                            photoLab.brightness === pr.value.brightness &&
                            photoLab.contrast === pr.value.contrast &&
                            photoLab.warmth === pr.value.warmth &&
                            photoLab.saturation === pr.value.saturation &&
                            photoLab.softGlow === pr.value.softGlow;
                          return (
                            <button
                              key={pr.id}
                              type="button"
                              onClick={() => setPhotoLab({ ...pr.value })}
                              className={`rounded-lg py-1 text-[9.5px] font-medium border transition ${
                                active
                                  ? "border-accent bg-accent-soft text-accent"
                                  : "border-line bg-surface text-ink-muted hover:text-ink"
                              }`}
                            >
                              {pr.label}
                            </button>
                          );
                        })}
                      </div>

                      {(
                        [
                          ["brightness", "ความสว่าง", -30, 30],
                          ["contrast", "คอนทราสต์", -30, 30],
                          ["warmth", "โทนอุ่น", -30, 30],
                          ["saturation", "ความสดสี", -50, 50],
                          ["softGlow", "Soft Glow", 0, 40],
                        ] as const
                      ).map(([key, label, min, max]) => (
                        <label key={key} className="flex items-center gap-2 text-[10px] text-ink-muted">
                          <span className="w-16 shrink-0">{label}</span>
                          <input
                            type="range"
                            min={min}
                            max={max}
                            step={1}
                            value={photoLab[key]}
                            onChange={(e) =>
                              setPhotoLab((prev) => ({
                                ...prev,
                                [key]: Number(e.target.value),
                              }))
                            }
                            className="flex-1 accent-[#9E7C44]"
                          />
                          <span className="w-7 text-right tabular-nums">{photoLab[key]}</span>
                        </label>
                      ))}
                    </div>
                  )}

                  {/* Copies & Actions */}
                  <div className="border-t border-line pt-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-medium text-ink">จำนวนแผ่น</div>
                        <div className="text-[11px] text-ink-subtle tabular-nums">
                          {template?.layoutMode === "postcard"
                            ? `โปสต์การ์ด ${copies} ใบ`
                            : `สติ๊กเกอร์ ${copies * 2} แถบ`}
                        </div>
                      </div>
                      <div className="inline-flex items-center rounded-full border border-line bg-surface-subtle p-0.5">
                        <button
                          type="button"
                          onClick={() => setCopies((c) => Math.max(1, c - 1))}
                          disabled={copies <= 1}
                          className="w-7 h-7 rounded-full hover:bg-surface disabled:opacity-35 flex items-center justify-center"
                        >
                          <IconMinus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center text-sm font-semibold tabular-nums">
                          {copies}
                        </span>
                        <button
                          type="button"
                          onClick={() => setCopies((c) => Math.min(10, c + 1))}
                          disabled={copies >= 10}
                          className="w-7 h-7 rounded-full hover:bg-surface disabled:opacity-35 flex items-center justify-center"
                        >
                          <IconPlus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {mode === "operator" && (
                      <button
                        type="button"
                        onClick={() => setPrintImmediately((v) => !v)}
                        className="w-full flex items-center justify-between rounded-xl border border-line bg-surface-subtle/60 px-3 py-2 text-left"
                      >
                        <span className="text-xs text-ink font-medium">สั่งพิมพ์ออกเครื่องทันที</span>
                        <span
                          className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                            printImmediately ? "bg-accent" : "bg-line-strong"
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                              printImmediately ? "translate-x-[18px]" : "translate-x-0.5"
                            }`}
                          />
                        </span>
                      </button>
                    )}

                    <div className="grid grid-cols-12 gap-2">
                      <button
                        type="button"
                        disabled={filledCount === 0 || submitting}
                        onClick={() => setPreviewOpen(true)}
                        className="col-span-5 inline-flex items-center justify-center gap-1.5 rounded-xl border border-line hover:border-accent/50 bg-surface hover:bg-accent-soft/40 disabled:opacity-35 py-3 text-xs font-medium tracking-[0.02em] text-ink transition-all duration-200 whitespace-nowrap"
                      >
                        <IconEye className="w-4 h-4 shrink-0" />
                        พรีวิว
                      </button>

                      <button
                        type="button"
                        disabled={filledCount === 0 || submitting}
                        onClick={handleComposeAndPrint}
                        className="col-span-7 inline-flex items-center justify-center gap-1.5 rounded-xl bg-btn-primary hover:bg-btn-primary-hover disabled:opacity-35 py-3 text-[13px] font-medium tracking-[0.02em] text-btn-primary-text shadow-card hover:shadow-strip transition-all duration-200 active:scale-[0.988] whitespace-nowrap"
                      >
                        {submitting ? (
                          <>
                            <IconLoader className="w-4 h-4 animate-spin shrink-0" />
                            กำลังประกอบ...
                          </>
                        ) : mode === "cowork" && !settings.autoPrintCowork ? (
                          <>
                            <IconCheck className="w-4 h-4 shrink-0" />
                            ส่งอนุมัติพิมพ์
                          </>
                        ) : printImmediately ? (
                          <>
                            <IconPrinter className="w-4 h-4 shrink-0" />
                            พิมพ์ทันที
                          </>
                        ) : (
                          <>
                            <IconQr className="w-4 h-4 shrink-0" />
                            สร้าง QR เท่านั้น
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                /* Queue Tab (with Cowork Approval!) */
                <div className="p-4 flex flex-col gap-3">
                  <div className="relative">
                    <IconSearch className="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={jobSearch}
                      onChange={(e) => setJobSearch(e.target.value)}
                      placeholder="ค้นหารหัส #uuid..."
                      className="w-full rounded-xl border border-line bg-surface-subtle/60 pl-8 pr-3 py-2 text-xs text-ink"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["all", "ทั้งหมด"],
                        ["awaiting", `รออนุมัติ${awaitingCount ? ` (${awaitingCount})` : ""}`],
                        ["pending", "รอพิมพ์"],
                        ["done", "สำเร็จ"],
                        ["failed", "ผิดพลาด"],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setJobFilter(key)}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                          jobFilter === key
                            ? "bg-btn-primary text-btn-primary-text"
                            : key === "awaiting" && awaitingCount > 0
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35"
                            : "bg-surface-subtle text-ink-muted border border-line"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-col gap-2 max-h-[58vh] overflow-y-auto pr-0.5">
                    {filteredJobs.length === 0 ? (
                      <div className="py-10 text-center text-xs text-ink-subtle">
                        ยังไม่มีรายการพิมพ์ที่ตรงเงื่อนไข
                      </div>
                    ) : (
                      filteredJobs.map((job) => (
                        <div
                          key={job.id}
                          className={`group flex items-center gap-3 rounded-2xl border p-2.5 transition ${
                            job.printStatus === "awaiting_approval"
                              ? "border-amber-500/45 bg-amber-500/5"
                              : "border-line bg-surface"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveJobId(job.id)}
                            className="shrink-0 overflow-hidden rounded-[4px] border border-line shadow-sm bg-[#FAF7F2]"
                          >
                            <img
                              src={`${ENGINE_URL}${job.stripFileUrl}`}
                              alt={job.uuid}
                              className="w-10 h-[68px] object-cover"
                            />
                          </button>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-xs font-medium text-ink truncate">
                                #{job.uuid}
                              </span>
                              <span className="text-[10px] text-ink-subtle shrink-0 tabular-nums">
                                {formatRelativeTime(job.createdAt)}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span className="inline-flex items-center gap-1 rounded-full bg-surface-subtle border border-line px-2 py-0.5 text-[10px] text-ink-muted">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    job.printStatus === "failed"
                                      ? "bg-rose-500"
                                      : job.printStatus === "awaiting_approval" ||
                                        job.printStatus === "pending" ||
                                        job.printStatus === "printing"
                                      ? "bg-amber-500 animate-pulse"
                                      : "bg-emerald-500"
                                  }`}
                                />
                                {job.printStatus === "awaiting_approval"
                                  ? "รออนุมัติ"
                                  : job.printStatus === "mock_printed"
                                  ? "Mock"
                                  : job.printStatus}
                              </span>
                              <span className="rounded-full bg-surface-subtle border border-line px-2 py-0.5 text-[10px] text-ink-subtle tabular-nums">
                                ×{job.copies}
                              </span>
                              {job.createdBy === "cowork" && (
                                <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] text-accent">
                                  Cowork
                                </span>
                              )}
                            </div>

                            {job.printStatus === "failed" && job.errorMessage && (
                              <div className="mt-1 text-[10px] text-rose-600 dark:text-rose-400 leading-snug break-words">
                                {job.errorMessage}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-2.5 mt-2">
                              {job.printStatus === "awaiting_approval" && mode === "operator" && (
                                <button
                                  type="button"
                                  onClick={() => void handleApproveJob(job.id)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-btn-primary text-btn-primary-text px-2.5 py-1 text-[11px] font-semibold"
                                >
                                  <IconPrinter className="w-3 h-3" />
                                  อนุมัติ &amp; พิมพ์
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setActiveJobId(job.id)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
                              >
                                <IconQr className="w-3 h-3" />
                                QR
                              </button>
                              {mode === "operator" && job.printStatus !== "awaiting_approval" && (
                                <button
                                  type="button"
                                  onClick={() => handleReprint(job.id)}
                                  className="inline-flex items-center gap-1 text-[11px] text-ink-muted hover:text-ink"
                                >
                                  <IconRefresh className="w-3 h-3" />
                                  พิมพ์ซ้ำ
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleArchiveJob(job.id)}
                                className="ml-auto inline-flex items-center gap-1 text-[11px] text-ink-subtle hover:text-rose-600"
                              >
                                <IconTrash className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {panelTab === "compose" && latestJob && mobileView !== "queue" && (
              <div className="hidden lg:flex rounded-2xl bg-surface border border-line shadow-card p-3 items-center gap-3">
                <img
                  src={`${ENGINE_URL}${latestJob.stripFileUrl}`}
                  alt={latestJob.uuid}
                  onClick={() => setActiveJobId(latestJob.id)}
                  className="w-8 h-16 rounded-[3px] object-cover border border-line cursor-pointer shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] uppercase tracking-[0.14em] text-ink-subtle font-semibold">
                    งานล่าสุด
                  </div>
                  <div className="font-mono text-xs text-ink truncate mt-0.5">
                    #{latestJob.uuid} • {formatRelativeTime(latestJob.createdAt)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveJobId(latestJob.id)}
                  className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-line bg-surface-subtle px-3 py-1.5 text-xs font-medium text-ink"
                >
                  <IconQr className="w-3.5 h-3.5" />
                  QR
                </button>
              </div>
            )}
          </aside>
        </main>
      ) : (
        /* ==================== IPAD SHARING STATION ==================== */
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-8 py-6 sm:py-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 mb-8 sm:mb-12 pb-6 border-b border-line/70">
            <div>
              <div className="inline-flex items-center gap-2.5 text-[10px] font-medium uppercase tracking-[0.28em] text-accent">
                <span className="h-px w-5 bg-accent/60" />
                <span>189 Wedding Studio</span>
                <span className="w-1 h-1 rounded-full bg-accent animate-pulse" />
                <span>Gallery</span>
              </div>
              <h1 className="font-serif text-3xl sm:text-4xl lg:text-[42px] font-normal tracking-[0.01em] text-ink mt-2 leading-tight text-balance">
                {activeEvent?.name || "Memories from Tonight"}
              </h1>
              <p className="text-[13px] text-ink-muted mt-1.5 font-light">
                แตะที่ภาพของคุณเพื่อสแกน QR Code บันทึกลงมือถือได้ทันที
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
              <span className="text-xs text-ink-muted tabular-nums bg-surface border border-line rounded-full px-3 py-1.5">
                ทั้งหมด {jobs.length} ชุด
              </span>
              {!kioskLocked && (
                <button
                  type="button"
                  onClick={() => {
                    switchMode("gallery", true);
                    pushToast("ล็อกเป็นโหมด Kiosk สำหรับแขกแล้ว", "accent");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink"
                >
                  <IconLock className="w-3.5 h-3.5" />
                  ล็อก Kiosk
                </button>
              )}
              {jobs.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSpotlightIdx(0);
                    setSpotlightOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-btn-primary text-btn-primary-text px-4 py-2 text-xs font-semibold shadow-sm"
                >
                  <IconPlay className="w-3.5 h-3.5" />
                  โหมดตั้งโชว์
                </button>
              )}
            </div>
          </div>

          {jobs.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-line-strong bg-surface/60 px-6 py-24 text-center">
              <p className="font-serif text-2xl text-ink">ภาพกำลังจะมาถึงเร็ว ๆ นี้</p>
            </div>
          ) : (
            <div className="columns-2 sm:columns-3 md:columns-4 lg:columns-5 gap-5">
              {jobs.map((job, idx) => (
                <button
                  key={job.id}
                  type="button"
                  onClick={() => setActiveJobId(job.id)}
                  className="group w-full break-inside-avoid mb-5 flex flex-col items-center text-left animate-fade-up"
                  style={{ animationDelay: `${Math.min(idx, 8) * 35}ms` }}
                >
                  <div className="w-full rounded-xl bg-surface border border-line/90 p-3 shadow-card group-hover:border-accent/45 group-hover:shadow-strip group-hover:-translate-y-1 transition-all duration-300 ease-studio">
                    <img
                      src={`${ENGINE_URL}${job.stripFileUrl}`}
                      alt={`Photo strip ${job.uuid}`}
                      loading="lazy"
                      className="w-full block rounded-[3px] bg-[#FAF7F2]"
                    />
                  </div>
                  <div className="mt-2 flex items-center justify-between w-full px-1 text-[11px] text-ink-subtle">
                    <span className="font-mono">#{job.uuid.slice(0, 8)}</span>
                    <span className="tabular-nums">{formatRelativeTime(job.createdAt)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </main>
      )}
      </div>

      {/* ==================== MOBILE BOTTOM NAV (Operator & Cowork) ==================== */}
      {isWorkMode && (
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 border-t border-line bg-canvas/95 backdrop-blur-xl grid grid-cols-4 px-2 pb-[env(safe-area-inset-bottom)]">
          <button
            type="button"
            onClick={() => setMobileView("photos")}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              mobileView === "photos" ? "text-accent" : "text-ink-muted"
            }`}
          >
            <IconGrid className="w-5 h-5" />
            <span>รูปภาพ</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileView("compose");
              setPanelTab("compose");
            }}
            className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              mobileView === "compose" ? "text-accent" : "text-ink-muted"
            }`}
          >
            <IconFrameMark className="w-5 h-5" />
            <span>จัดกรอบ</span>
            {filledCount > 0 && (
              <span className="absolute top-2 right-5 min-w-[16px] h-4 rounded-full bg-accent text-white text-[9px] font-bold flex items-center justify-center px-1">
                {filledCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileView("queue");
              setPanelTab("queue");
            }}
            className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              mobileView === "queue" ? "text-accent" : "text-ink-muted"
            }`}
          >
            <IconPrinter className="w-5 h-5" />
            <span>คิวพิมพ์</span>
            {(awaitingCount > 0 || pendingPrintCount > 0) && (
              <span className="absolute top-2 right-5 min-w-[16px] h-4 rounded-full bg-amber-500 text-white text-[9px] font-bold flex items-center justify-center px-1">
                {awaitingCount + pendingPrintCount}
              </span>
            )}
          </button>
          {isOperatorRole ? (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-ink-muted"
            >
              <IconSettings className="w-5 h-5" />
              <span>ตั้งค่า</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-ink-muted"
            >
              <IconUnlock className="w-5 h-5" />
              <span>ออก</span>
            </button>
          )}
        </nav>
      )}

      {/* ==================== SPOTLIGHT DISPLAY MODE ==================== */}
      {spotlightOpen && spotlightJob && (
        <div className="fixed inset-0 z-50 bg-canvas flex flex-col justify-between p-6 sm:p-10 animate-backdrop-in">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="monogram-seal w-9 h-9 rounded-xl bg-surface border border-accent/35 text-accent flex items-center justify-center font-serif text-[15px] font-semibold">
                189
              </span>
              <span className="font-serif text-2xl font-medium tracking-[0.02em] text-ink">
                {activeEvent?.name || "189 Wedding Studio"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSpotlightOpen(false)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2 text-xs font-medium text-ink"
            >
              <IconX className="w-4 h-4" />
              กลับสู่แกลเลอรี
            </button>
          </div>

          <div className="flex-1 flex flex-col md:flex-row items-center justify-center gap-8 md:gap-16 py-6 min-h-0">
            <img
              key={spotlightJob.id}
              src={`${ENGINE_URL}${spotlightJob.stripFileUrl}`}
              alt={spotlightJob.uuid}
              className="max-h-[58vh] md:max-h-[68vh] w-auto rounded-[8px] shadow-strip"
            />
            <div className="flex flex-col items-center text-center">
              <div className="p-4 rounded-3xl bg-white border border-[#E4DFD5] shadow-card">
                <QRCodeSVG
                  value={spotlightJob.guestUrl}
                  size={200}
                  level="M"
                  fgColor="#1A1917"
                  bgColor="#FFFFFF"
                />
              </div>
              <p className="mt-3 font-mono text-xs text-ink-muted">#{spotlightJob.uuid}</p>
            </div>
          </div>

          <div className="flex items-center justify-center gap-4">
            <button
              type="button"
              disabled={spotlightIdx <= 0}
              onClick={() => setSpotlightIdx((i) => Math.max(0, i - 1))}
              className="w-10 h-10 rounded-full border border-line bg-surface disabled:opacity-35 flex items-center justify-center"
            >
              <IconChevronLeft className="w-5 h-5" />
            </button>
            <span className="text-xs text-ink-muted tabular-nums">
              {spotlightIdx + 1} / {jobs.length}
            </span>
            <button
              type="button"
              disabled={spotlightIdx >= jobs.length - 1}
              onClick={() => setSpotlightIdx((i) => Math.min(jobs.length - 1, i + 1))}
              className="w-10 h-10 rounded-full border border-line bg-surface disabled:opacity-35 flex items-center justify-center"
            >
              <IconChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* ==================== KIOSK UNLOCK PIN MODAL ==================== */}
      {unlockOpen && (
        <div
          onClick={() => setUnlockOpen(false)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-3xl bg-surface border border-line shadow-modal p-6 text-center space-y-4"
          >
            <div className="w-11 h-11 rounded-2xl bg-accent-soft text-accent mx-auto flex items-center justify-center">
              <IconUnlock className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-semibold text-ink">ปลดล็อกโหมด Kiosk</h3>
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
              className={`w-full rounded-xl border px-3 py-2.5 text-center font-mono text-lg tracking-[0.4em] bg-surface-subtle ${
                pinError ? "border-rose-500" : "border-line"
              }`}
              placeholder="••••"
            />
            {pinError && <p className="text-xs text-rose-600">รหัส PIN ไม่ถูกต้อง</p>}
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
          printImmediately={printImmediately}
          submitting={submitting}
          onChangeFilter={setPhotoFilter}
          onChangeAllFit={(fit) =>
            setAdjustments((prev) =>
              prev.map((a) =>
                fit === "contain"
                  ? { offsetX: 0, offsetY: 0, zoom: 1, fit: "contain" }
                  : { ...a, fit: "cover" }
              )
            )
          }
          onChangeCopies={setCopies}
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
          onCreateEvent={handleCreateEvent}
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
            slots.indexOf(lightboxPhoto.id) !== -1
              ? slots.indexOf(lightboxPhoto.id)
              : null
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
