import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { CLOUD_TEMPLATES, getCloudTemplate } from "./lib/templates";
import {
  composeStripInBrowser,
  DEFAULT_CLOUD_LAB,
  generateShortUuid,
  LAB_PRESETS,
  resizeImageForCloud,
  type CloudPhotoFilter,
  type CloudPhotoLab,
} from "./lib/canvasComposer";

const serifFont = '"Cormorant Garamond", Georgia, "Times New Roman", serif';
const displayFont = '"Cinzel", Georgia, serif';

type RoomId = "studio" | "sharing" | "frames" | "sync" | "event" | "settings";

interface HealthResp {
  ok?: boolean;
  dbBound?: boolean;
  r2Bound?: boolean;
  authConfigured?: boolean;
  staffPinConfigured?: boolean;
  bridgeConfigured?: boolean;
  r2PublicUrl?: string;
}

interface CloudEvent {
  id: string;
  name: string;
  dateText: string;
  studioCredit: string;
  themeAccent: string;
  templateId: string;
  folders: string[];
  showCustomText: boolean;
  title: string;
  subtitle: string;
  footerText: string;
  watermarkEnabled: boolean;
  pdpaEnabled: boolean;
  retentionDays: number;
  expiresAt: string | null;
  photoCount?: number;
  stripCount?: number;
}

interface CloudPhoto {
  id: string;
  eventId: string;
  folder: string;
  filename: string;
  sizeBytes: number;
  origin: string;
  url: string;
  thumbUrl: string;
  createdAt: string;
}

interface CloudStrip {
  id: string;
  uuid: string;
  templateId: string;
  folder: string;
  stripUrl: string;
  guestUrl: string;
  printStatus: string;
  createdAt: string;
}

interface BridgeStatus {
  online: boolean;
  ageSec?: number;
  state: {
    printerName: string;
    printerMode: string;
    paperRemaining: number;
    paperCapacity: number;
    ftpRunning: boolean;
    ftpPort: number;
    lastSeenAt: string;
  } | null;
}

interface PrintQueueRow {
  id: string;
  event_name?: string;
  strip_uuid: string;
  copies: number;
  status: string;
  requested_by: string;
  error_msg?: string | null;
  created_at: string;
}

interface AdminStats {
  eventsCount: number;
  expiredEvents: number;
  photosCount: number;
  stripsCount: number;
  queuedPrints: number;
  usedBytes: number;
  quotaBytes: number;
  quotaPct: number;
}

interface StudioProfile {
  id: string;
  name: string;
  credit_text: string;
  domain_slug: string;
  default_retention_days: number;
  theme_accent: string;
}

const ACCENTS = ["#9E7C44", "#171512", "#6E5A4F", "#3B5249", "#4A5568", "#7A4B56"];

const btnPrimary: React.CSSProperties = {
  background: "#171512",
  color: "#FAF8F4",
  border: "none",
  borderRadius: 12,
  padding: "11px 16px",
  fontSize: 13,
  fontWeight: 500,
  fontFamily: "inherit",
  cursor: "pointer",
};

const btnGhost: React.CSSProperties = {
  background: "#FFFFFF",
  color: "#171512",
  border: "1px solid #DFD7C8",
  borderRadius: 11,
  padding: "8px 13px",
  fontSize: 12.5,
  fontWeight: 500,
  fontFamily: "inherit",
  cursor: "pointer",
};

const cardStyle: React.CSSProperties = {
  background: "#FFFFFF",
  border: "1px solid #E8E2D7",
  borderRadius: 18,
  padding: 16,
  boxShadow: "0 12px 32px rgba(23, 21, 18, 0.035)",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "9px 12px",
  borderRadius: 11,
  border: "1px solid #DFD7C8",
  background: "#FAF8F4",
  color: "#171512",
  fontSize: 13,
  fontFamily: "inherit",
  outline: "none",
};

function fmtMb(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

// Lightweight crisp stroke SVG icons matching Operator UI Atelier Menu
const SvgIcon = ({ d, size = 17, color = "currentColor" }: { d: string; size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <path d={d} />
  </svg>
);

const ICONS = {
  studio: "M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5z M8 7h8v8H8z",
  sharing: "M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z",
  frames: "M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z M19 16l.8 2 .2.2 2 .8-2 .8-.2.2-.8 2-.8-2-.2-.2-2-.8 2-.8.2-.2z",
  sync: "M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z",
  event: "M6 9V2h12v7 M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2 M6 14h12v8H6z",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09c-.66 0-1.25.4-1.51 1z",
  upload: "M12 15V3 M7 8l5-5 5 5 M5 21h14",
  camera: "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  eye: "M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  qr: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h3v3h-3z M18 18h3v3h-3z M18 14h3v2h-3z M14 18h2v3h-2z",
  trash: "M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6",
  plus: "M12 5v14 M5 12h14",
  search: "M21 21l-4.35-4.35 M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z",
  chevL: "M15 18l-6-6 6-6",
  chevR: "M9 18l6-6-6-6",
};

function QrResultModal({
  result,
  onClose,
}: {
  result: { uuid: string; guestUrl: string; albumUrl: string; stripUrl: string; printStatus: string };
  onClose: () => void;
}) {
  const qrRef = useRef<HTMLCanvasElement | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (qrRef.current) {
      QRCode.toCanvas(qrRef.current, result.guestUrl, {
        width: 210,
        margin: 1,
        color: { dark: "#171512", light: "#FFFFFF" },
      }).catch(() => {});
    }
  }, [result.guestUrl]);

  const lineUrl = `https://line.me/R/msg/text/?${encodeURIComponent(
    `ภาพที่ระลึกจากงานของเรา (${result.uuid}): ${result.guestUrl}`
  )}`;

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 70,
        background: "rgba(18, 17, 15, 0.72)",
        backdropFilter: "blur(8px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ ...cardStyle, maxWidth: 460, width: "100%", padding: 24, textAlign: "center", maxHeight: "92vh", overflowY: "auto" }}
      >
        <div style={{ fontSize: 10.5, letterSpacing: "0.22em", color: "#9E7C44", textTransform: "uppercase", fontWeight: 600 }}>
          {result.printStatus === "queued" ? "Queued for Hybrid Print + QR Ready" : "QR Code Ready"}
        </div>
        <h3 style={{ fontFamily: serifFont, fontSize: 28, fontWeight: 500, margin: "6px 0 4px" }}>
          พร้อมให้แขกสแกนรับรูป
        </h3>
        <div style={{ fontSize: 12, color: "#6A645B", marginBottom: 14 }}>
          รหัสภาพ: <code style={{ fontWeight: 600, color: "#171512" }}>#{result.uuid}</code>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 14, justifyContent: "center", alignItems: "center", marginBottom: 16 }}>
          {result.stripUrl && (
            <img
              src={result.stripUrl}
              alt="Composed strip"
              style={{ maxHeight: 220, borderRadius: 8, border: "1px solid #E8E2D7", boxShadow: "0 10px 24px rgba(0,0,0,0.1)" }}
            />
          )}
          <div style={{ padding: 10, borderRadius: 14, background: "#FAF8F4", border: "1px solid #E8E2D7" }}>
            <canvas ref={qrRef} />
            <div style={{ fontSize: 10.5, color: "#8A8479", marginTop: 4 }}>สแกนด้วยกล้องมือถือ / LINE</div>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
          <button
            type="button"
            style={btnGhost}
            onClick={() => {
              navigator.clipboard?.writeText(result.guestUrl).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
          >
            {copied ? "คัดลอกลิงก์แล้ว ✓" : "คัดลอกลิงก์รูป"}
          </button>
          <a href={lineUrl} target="_blank" rel="noreferrer" style={{ ...btnGhost, textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: 99, background: "#06C755" }} />
            ส่งเข้า LINE
          </a>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <a href={result.albumUrl} target="_blank" rel="noreferrer" style={{ ...btnGhost, textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center" }}>
            เปิดอัลบั้มทั้งงาน
          </a>
          <button type="button" style={btnPrimary} onClick={onClose}>
            เสร็จ / ปิด
          </button>
        </div>
      </div>
    </div>
  );
}

export function StudioPage() {
  const [health, setHealth] = useState<HealthResp | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [role, setRole] = useState<"owner" | "staff" | null>(null);
  const [pin, setPin] = useState("");
  const [loginErr, setLoginErr] = useState("");
  const [loggingIn, setLoggingIn] = useState(false);

  const [room, setRoom] = useState<RoomId>("studio");
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [rightTab, setRightTab] = useState<"compose" | "queue">("compose");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);

  const [events, setEvents] = useState<CloudEvent[]>([]);
  const [activeEventId, setActiveEventId] = useState<string>("");
  const [photos, setPhotos] = useState<CloudPhoto[]>([]);
  const [strips, setStrips] = useState<CloudStrip[]>([]);
  const [bridge, setBridge] = useState<BridgeStatus>({ online: false, state: null });
  const [queueJobs, setQueueJobs] = useState<PrintQueueRow[]>([]);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [studios, setStudios] = useState<StudioProfile[]>([]);

  // Toolbar & composer state
  const [searchQ, setSearchQ] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [gridCols, setGridCols] = useState<3 | 4>(3);
  const [folderFilter, setFolderFilter] = useState<string>("all");
  const [uploadFolder, setUploadFolder] = useState<string>("Backdrop");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [templateId, setTemplateId] = useState<string>("postcard-signature");
  const [fit, setFit] = useState<"cover" | "contain">("contain");
  const [filter, setFilter] = useState<CloudPhotoFilter>("original");
  const [lab, setLab] = useState<CloudPhotoLab>(DEFAULT_CLOUD_LAB);
  const [showLab, setShowLab] = useState(false);
  const [customTitle, setCustomTitle] = useState("");
  const [customSub, setCustomSub] = useState("");
  const [customFooter, setCustomFooter] = useState("");
  const [copies, setCopies] = useState(1);
  const [printNow, setPrintNow] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [uploadingMsg, setUploadingMsg] = useState("");
  const [composing, setComposing] = useState(false);
  const [qrResult, setQrResult] = useState<{
    uuid: string;
    guestUrl: string;
    albumUrl: string;
    stripUrl: string;
    printStatus: string;
  } | null>(null);
  const [toast, setToast] = useState("");

  // Event Wizard / Admin state
  const [newName, setNewName] = useState("");
  const [newDate, setNewDate] = useState("");
  const [newCredit, setNewCredit] = useState("189 Wedding Studio");
  const [newAccent, setNewAccent] = useState("#9E7C44");
  const [newRetention, setNewRetention] = useState(30);
  const [newZones, setNewZones] = useState("พิธีเช้า, Backdrop, ฉลองเย็น, After-Party");
  const [cleanupReport, setCleanupReport] = useState<string>("");
  const [stuName, setStuName] = useState("");
  const [stuSlug, setStuSlug] = useState("");
  const [seedingDemo, setSeedingDemo] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const camInputRef = useRef<HTMLInputElement | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(""), 3200);
  };

  useEffect(() => {
    document.title = "189 Wedding Studio — Cloud Studio";
    fetch("/api/health").then((r) => r.json()).then(setHealth).catch(() => setHealth({ ok: false, dbBound: false, r2Bound: false }));
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : { authenticated: false }))
      .then((d) => { if (d.authenticated) setRole(d.role); })
      .catch(() => {})
      .finally(() => setAuthChecked(true));
  }, []);

  const loadEvents = useCallback(async () => {
    const r = await fetch("/api/events");
    if (!r.ok) return [];
    const d = await r.json();
    const list: CloudEvent[] = d.events || [];
    setEvents(list);
    setActiveEventId((prev) => (prev && list.some((e) => e.id === prev) ? prev : list[0]?.id || ""));
    return list;
  }, []);

  const loadEventData = useCallback(async (evtId: string, autoPickFirst = false) => {
    if (!evtId) { setPhotos([]); setStrips([]); return; }
    const [pr, sr] = await Promise.all([
      fetch(`/api/events/${evtId}/photos`),
      fetch(`/api/events/${evtId}/strips`),
    ]);
    if (pr.ok) {
      const pd = await pr.json();
      const plist: CloudPhoto[] = pd.photos || [];
      setPhotos(plist);
      if (autoPickFirst && plist.length > 0) setSelectedIds([plist[0].id]);
    }
    if (sr.ok) {
      const sd = await sr.json();
      setStrips(sd.strips || []);
    }
  }, []);

  const loadBridgeAndQueue = useCallback(async () => {
    const [br, qr] = await Promise.all([fetch("/api/bridge/status"), fetch("/api/print-queue")]);
    if (br.ok) setBridge(await br.json());
    if (qr.ok) setQueueJobs((await qr.json()).jobs || []);
  }, []);

  const loadAdminData = useCallback(async () => {
    if (role !== "owner") return;
    const [sr, str] = await Promise.all([fetch("/api/admin/stats"), fetch("/api/admin/studios")]);
    if (sr.ok) setStats(await sr.json());
    if (str.ok) setStudios((await str.json()).studios || []);
  }, [role]);

  useEffect(() => {
    if (!role) return;
    void loadEvents();
    void loadBridgeAndQueue();
    if (role === "owner") void loadAdminData();
    const timer = window.setInterval(() => void loadBridgeAndQueue(), 8000);
    return () => window.clearInterval(timer);
  }, [role, loadEvents, loadBridgeAndQueue, loadAdminData]);

  useEffect(() => {
    if (!role || !activeEventId) return;
    void loadEventData(activeEventId, true);
    const ev = events.find((e) => e.id === activeEventId);
    if (ev) {
      setTemplateId(ev.templateId || "postcard-signature");
      setCustomTitle(ev.title || ev.name);
      setCustomSub(ev.subtitle || ev.dateText);
      setCustomFooter(ev.footerText || "");
      setUploadFolder(ev.folders[0] || "");
      setFolderFilter("all");
    }
  }, [role, activeEventId]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeEvent = useMemo(() => events.find((e) => e.id === activeEventId) || null, [events, activeEventId]);
  const template = useMemo(() => getCloudTemplate(templateId), [templateId]);

  const visiblePhotos = useMemo(() => {
    let list = folderFilter === "all" ? photos : photos.filter((p) => p.folder === folderFilter);
    if (searchQ.trim()) {
      const q = searchQ.trim().toLowerCase();
      list = list.filter((p) => p.filename.toLowerCase().includes(q) || p.folder.toLowerCase().includes(q));
    }
    return sortOrder === "oldest" ? [...list].reverse() : list;
  }, [photos, folderFilter, searchQ, sortOrder]);

  // Live 300 DPI Canvas Preview
  useEffect(() => {
    if (selectedIds.length === 0) { setPreviewUrl(""); return; }
    const chosen = selectedIds.map((id) => photos.find((p) => p.id === id)?.url).filter((u): u is string => Boolean(u));
    if (chosen.length === 0) { setPreviewUrl(""); return; }
    let cancelled = false;
    const t = window.setTimeout(() => {
      composeStripInBrowser({
        template,
        photoUrls: chosen,
        guestUrl: `${window.location.origin}/p/preview`,
        fit,
        filter,
        photoLab: lab,
        branding: {
          showCustomText: true,
          title: customTitle || activeEvent?.name || "189 Wedding",
          subtitle: customSub || activeEvent?.dateText || "",
          footerText: customFooter || "",
          watermarkText: activeEvent?.watermarkEnabled ? activeEvent.studioCredit : "",
        },
      })
        .then((res) => { if (!cancelled) setPreviewUrl(res.stripDataUrl); })
        .catch(() => {});
    }, 140);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [selectedIds, photos, template, fit, filter, lab, customTitle, customSub, customFooter, activeEvent]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginErr("");
    setLoggingIn(true);
    try {
      const r = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setLoginErr(d.error || "เข้าสู่ระบบไม่สำเร็จ"); return; }
      setRole(d.role);
      setPin("");
    } catch {
      setLoginErr("ไม่สามารถติดต่อ /api/auth/login ได้");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || !activeEventId) return;
    const files = Array.from(fileList);
    setUploadingMsg(`อัปโหลด 0/${files.length}...`);
    let uploaded = 0;
    try {
      for (let i = 0; i < files.length; i++) {
        setUploadingMsg(`ย่อ & ส่ง ${i + 1}/${files.length}...`);
        const resized = await resizeImageForCloud(files[i], 2400, 0.88);
        const fd = new FormData();
        fd.append("file", resized.fullBlob, resized.filename);
        fd.append("thumb", resized.thumbBlob, "thumb.jpg");
        fd.append("filename", resized.filename);
        fd.append("folder", uploadFolder);
        fd.append("width", String(resized.width));
        fd.append("height", String(resized.height));
        const r = await fetch(`/api/events/${activeEventId}/photos`, { method: "POST", body: fd });
        if (r.ok) uploaded++;
      }
      notify(`อัปโหลดสำเร็จ ${uploaded}/${files.length} รูป (2400px q88)`);
      await loadEventData(activeEventId, true);
      if (role === "owner") await loadAdminData();
    } catch (err: any) {
      notify(err?.message || "อัปโหลดไม่สำเร็จ");
    } finally {
      setUploadingMsg("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (camInputRef.current) camInputRef.current.value = "";
    }
  };

  const toggleSelectPhoto = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= template.photosRequired) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const handleAutoPickLatest = () => {
    const need = template.photosRequired;
    const picks = visiblePhotos.slice(0, need).map((p) => p.id);
    if (picks.length === 0) return;
    setSelectedIds(picks);
    notify(`เลือก ${picks.length} ภาพล่าสุดให้แล้ว`);
  };

  const handleComposeAndUpload = async () => {
    if (!activeEvent || selectedIds.length === 0 || composing) return;
    setComposing(true);
    try {
      const chosen = selectedIds.map((id) => photos.find((p) => p.id === id)?.url).filter((u): u is string => Boolean(u));
      const uuid = generateShortUuid();
      const guestUrl = `${window.location.origin}/p/${uuid}?openExternalBrowser=1`;
      const composed = await composeStripInBrowser({
        template,
        photoUrls: chosen,
        guestUrl,
        fit,
        filter,
        photoLab: lab,
        branding: {
          showCustomText: true,
          title: customTitle || activeEvent.name,
          subtitle: customSub || activeEvent.dateText,
          footerText: customFooter,
          watermarkText: activeEvent.watermarkEnabled ? activeEvent.studioCredit : "",
        },
      });
      const fd = new FormData();
      fd.append("uuid", uuid);
      fd.append("templateId", template.id);
      fd.append("folder", uploadFolder || (folderFilter === "all" ? "" : folderFilter));
      fd.append("filter", filter);
      fd.append("printNow", printNow ? "true" : "false");
      fd.append("copies", String(copies));
      fd.append("widthPx", String(template.canvasWidth));
      fd.append("heightPx", String(template.canvasHeight));
      fd.append("strip", composed.stripBlob, `strip_${uuid}.jpg`);
      fd.append("print", composed.printBlob, `print_${uuid}.jpg`);

      const r = await fetch(`/api/events/${activeEvent.id}/strips`, { method: "POST", body: fd });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { notify(d.error || "บันทึกภาพไม่สำเร็จ"); return; }

      setPreviewModalOpen(false);
      setQrResult({ uuid: d.uuid, guestUrl: d.guestUrl, albumUrl: d.albumUrl, stripUrl: composed.stripDataUrl, printStatus: d.printStatus });
      await loadEventData(activeEvent.id);
      await loadBridgeAndQueue();
      if (role === "owner") await loadAdminData();
    } catch (err: any) {
      notify(err?.message || "ประกอบภาพไม่สำเร็จ");
    } finally {
      setComposing(false);
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const r = await fetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newName.trim(),
        dateText: newDate.trim(),
        studioCredit: newCredit.trim() || "189 Wedding Studio",
        themeAccent: newAccent,
        retentionDays: newRetention,
        folders: newZones.split(",").map((z) => z.trim()).filter(Boolean),
      }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { notify(d.error || "สร้างงานไม่สำเร็จ"); return; }
    setNewName("");
    setWizardOpen(false);
    notify(`สร้างงาน “${d.event.name}” แล้ว`);
    await loadEvents();
    setActiveEventId(d.event.id);
    setRoom("studio");
    if (role === "owner") await loadAdminData();
  };

  const handleDeleteEvent = async (evt: CloudEvent) => {
    if (!window.confirm(`ยืนยันลบงาน “${evt.name}” ออกจาก Cloud Studio?`)) return;
    const r = await fetch(`/api/events/${evt.id}`, { method: "DELETE" });
    if (!r.ok) { notify("ลบงานไม่สำเร็จ"); return; }
    notify(`ลบงาน “${evt.name}” เรียบร้อยแล้ว`);
    const nextList = await loadEvents();
    setActiveEventId(nextList[0]?.id || "");
    if (nextList.length === 0) setRoom("studio");
    if (role === "owner") await loadAdminData();
  };

  const handleSeedDemo = async () => {
    if (seedingDemo) return;
    setSeedingDemo(true);
    try {
      const r = await fetch("/api/admin/seed-demo", { method: "POST" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { notify(d.error || "สร้างงานตัวอย่างไม่สำเร็จ"); return; }
      notify(`โหลดงานตัวอย่างแล้ว (${d.photosSeeded} รูป${d.stripsImported ? ` + ${d.stripsImported} สติ๊กเกอร์` : ""})`);
      await loadEvents();
      setActiveEventId(d.eventId || "evt-demo-nonmint");
      await loadEventData(d.eventId || "evt-demo-nonmint", true);
      if (role === "owner") await loadAdminData();
      setWizardOpen(false);
      setRoom("studio");
    } catch {
      notify("ไม่สามารถโหลดงานตัวอย่างได้");
    } finally {
      setSeedingDemo(false);
    }
  };

  const handleRetentionCleanup = async (dryRun: boolean) => {
    const r = await fetch(`/api/admin/retention/cleanup?dryRun=${dryRun ? "1" : "0"}`, { method: "POST" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { notify(d.error || "ตรวจสอบ Retention ไม่สำเร็จ"); return; }
    setCleanupReport(`${dryRun ? "[จำลอง Dry-Run]" : "[ลบเรียบร้อย]"} งานหมดอายุ ${d.expiredEvents} งาน • รูปต้นฉบับ ${d.photosDeleted} ใบ • สติ๊กเกอร์ ${d.stripsDeleted} ใบ • คืนพื้นที่ ${fmtMb(d.freedBytes)}`);
    if (!dryRun) { await loadEvents(); await loadAdminData(); }
  };

  const handleAddStudio = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await fetch("/api/admin/studios", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: stuName, domainSlug: stuSlug }) });
    if (!r.ok) { notify("เพิ่มสตูดิโอไม่สำเร็จ"); return; }
    setStuName(""); setStuSlug(""); notify("เพิ่มโปรไฟล์สตูดิโอแล้ว"); await loadAdminData();
  };

  // -------- Loading / Login --------
  if (!authChecked) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "#6A645B", fontSize: 14 }}>
        กำลังตรวจสอบสถานะ Cloud Studio...
      </div>
    );
  }

  if (!role) {
    const missingBindings = health && (!health.dbBound || !health.r2Bound || !health.authConfigured);
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
        <div className="rise-in" style={{ ...cardStyle, maxWidth: 430, width: "100%", padding: "36px 26px", textAlign: "center" }}>
          <div style={{ width: 48, height: 48, margin: "0 auto 14px", borderRadius: 14, border: "1px solid rgba(158,124,68,0.4)", background: "#FBF8F2", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: displayFont, fontSize: 18, color: "#9E7C44" }}>
            189
          </div>
          <div style={{ fontFamily: serifFont, fontStyle: "italic", fontSize: 28, color: "#171512" }}>Wedding Studio</div>
          <div style={{ fontSize: 10.5, letterSpacing: "0.24em", textTransform: "uppercase", color: "#9E7C44", marginBottom: 18 }}>
            Cloud Web Studio • QR &amp; Hybrid
          </div>
          {missingBindings && (
            <div style={{ textAlign: "left", background: "#F8F3E8", border: "1px solid #E7D9BD", borderRadius: 12, padding: "12px 14px", fontSize: 12, color: "#6C5326", lineHeight: 1.65, marginBottom: 16 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>รอการผูก Cloudflare ครั้งแรก</div>
              <div>• D1 (<code>DB</code>): {health?.dbBound ? "พร้อม ✓" : "ยังไม่ผูก"} • R2 (<code>R2</code>): {health?.r2Bound ? "พร้อม ✓" : "ยังไม่ผูก"}</div>
              <div>• <code>OWNER_PIN</code>: {health?.authConfigured ? "พร้อม ✓" : "ยังไม่ตั้งค่า"}</div>
            </div>
          )}
          <form onSubmit={handleLogin} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <input
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="กรอกรหัส PIN (Owner / Staff)"
              style={{ ...inputStyle, textAlign: "center", fontSize: pin ? 18 : 14, letterSpacing: pin ? "0.28em" : "0.02em", padding: "13px 14px" }}
            />
            {loginErr && <div style={{ color: "#991B1B", fontSize: 12.5 }}>{loginErr}</div>}
            <button type="submit" disabled={loggingIn || pin.length < 4} style={{ ...btnPrimary, padding: 13, opacity: loggingIn || pin.length < 4 ? 0.5 : 1 }}>
              {loggingIn ? "กำลังตรวจสอบ..." : "เข้าสู่ Cloud Studio"}
            </button>
          </form>
          <div style={{ marginTop: 18, display: "flex", justifyContent: "center", gap: 14, fontSize: 12, color: "#8A8479" }}>
            <a href="/album" style={{ color: "#6A645B", textDecoration: "none", borderBottom: "1px solid #DFD7C8" }}>ดูอัลบั้มแขก</a>
            <a href="/manual" style={{ color: "#6A645B", textDecoration: "none", borderBottom: "1px solid #DFD7C8" }}>คู่มือช่างภาพ</a>
          </div>
        </div>
      </div>
    );
  }

  const railItems: Array<{ id: RoomId; label: string; sub: string; icon: string; ownerOnly?: boolean }> = [
    { id: "studio", label: "Studio", sub: "จัดกรอบ & พิมพ์", icon: ICONS.studio },
    { id: "sharing", label: "Sharing", sub: "จุดแชร์รูป / Masonry", icon: ICONS.sharing },
    { id: "frames", label: "Frames & LUT", sub: "คลังเฟรม & สี", icon: ICONS.frames },
    { id: "sync", label: "Sync & FTP", sub: "Bridge & คิวพิมพ์", icon: ICONS.sync },
    { id: "event", label: "Event & Album", sub: "สลับ / สร้าง / ลบงาน", icon: ICONS.event, ownerOnly: true },
    { id: "settings", label: "Settings", sub: "Quota & Multi-Studio", icon: ICONS.settings, ownerOnly: true },
  ];
  const visibleRail = railItems.filter((it) => !it.ownerOnly || role === "owner");
  const queuedCount = queueJobs.filter((q) => q.status === "queued").length;
  const pctRemaining = bridge.state
    ? Math.min(100, Math.round((bridge.state.paperRemaining / Math.max(1, bridge.state.paperCapacity)) * 100))
    : 100;

  return (
    <div style={{ minHeight: "100vh" }}>
      {/* Flagship Top Header (matches Operator UI) */}
      <header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 35,
          height: 68,
          background: "rgba(252,250,246,0.92)",
          backdropFilter: "blur(14px)",
          borderBottom: "1px solid #E8E2D7",
          padding: "0 18px",
          display: "flex",
          alignItems: "center",
        }}
      >
        <div style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          {/* Designer Masthead */}
          <button
            type="button"
            onClick={() => setRoom("studio")}
            style={{ display: "flex", alignItems: "center", gap: 9, background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left", minWidth: 0 }}
          >
            <div style={{ width: 34, height: 34, borderRadius: 10, border: "1px solid rgba(158,124,68,0.42)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: displayFont, fontSize: 12.5, color: "#9E7C44", background: "#FBF8F2", flexShrink: 0 }}>
              189
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 5, lineHeight: 1.15, whiteSpace: "nowrap" }}>
                <span style={{ fontFamily: displayFont, fontSize: 14.5, color: "#9E7C44", letterSpacing: "0.06em" }}>189</span>
                <span style={{ fontFamily: serifFont, fontStyle: "italic", fontSize: 20, color: "#171512", paddingBottom: 1 }}>Wedding Studio</span>
              </div>
              <div style={{ fontSize: 9, color: "#8A8479", letterSpacing: "0.14em", textTransform: "uppercase", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "min(220px, 46vw)" }}>
                {activeEvent ? activeEvent.name : role === "owner" ? "OWNER • CLOUD" : "STAFF • CLOUD"}
              </div>
            </div>
          </button>

          {/* Center Mode Switcher Pill */}
          <div className="atelier-center-pill" style={{ gap: 4, padding: 4, borderRadius: 999, background: "#F2EDE3", border: "1px solid #E6DEC8" }}>
            {[
              ["studio", "Operator"],
              ["sharing", "Sharing"],
              ...(role === "owner" ? [["event", "จัดการงาน"]] : []),
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setRoom(id as RoomId)}
                style={{
                  padding: "6px 16px",
                  borderRadius: 999,
                  border: "none",
                  background: room === id ? "#FFFFFF" : "transparent",
                  color: room === id ? "#171512" : "#6A645B",
                  fontSize: 12.5,
                  fontWeight: room === id ? 600 : 500,
                  fontFamily: "inherit",
                  cursor: "pointer",
                  boxShadow: room === id ? "0 2px 8px rgba(23,21,18,0.08)" : "none",
                  whiteSpace: "nowrap",
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Right Status Pill + Quick Actions */}
          <div style={{ display: "flex", alignItems: "center", gap: 7, flexShrink: 0 }}>
            <button
              type="button"
              className="atelier-desktop-only"
              onClick={() => setRoom("sync")}
              style={{
                alignItems: "center",
                gap: 6,
                padding: "6px 12px",
                borderRadius: 999,
                border: "1px solid #E4DDD0",
                background: "#FFFFFF",
                fontSize: 12,
                color: "#171512",
                fontFamily: "inherit",
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              <span style={{ width: 8, height: 8, borderRadius: 99, background: bridge.online ? "#10B981" : "#9E7C44" }} />
              <span style={{ fontWeight: 500 }}>
                {bridge.online ? `Bridge Ready` : "QR Cloud"}
              </span>
              {bridge.state && (
                <span style={{ color: "#8A8479", fontSize: 11.5 }}>{bridge.state.paperRemaining} แผ่น</span>
              )}
            </button>
            {role === "owner" && (
              <button
                type="button"
                className="atelier-desktop-only"
                onClick={() => setWizardOpen(true)}
                title="สร้างงานใหม่ (Wizard)"
                style={{ ...btnGhost, padding: "6px 11px", fontSize: 12, borderColor: "#D8C5A0", background: "#FBF6EC", color: "#6C5326", whiteSpace: "nowrap" }}
              >
                + งานใหม่
              </button>
            )}
            <a href="/manual" target="_blank" rel="noreferrer" className="atelier-desktop-only" style={{ ...btnGhost, textDecoration: "none", padding: "6px 10px", fontSize: 12 }}>
              คู่มือ
            </a>
            <button
              type="button"
              style={{ ...btnGhost, padding: "6px 10px", fontSize: 12 }}
              onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); setRole(null); }}
            >
              ออก
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Compact Room Bar (< 1024px) */}
      <div className="no-scrollbar atelier-mobile-bar" style={{ gap: 6, overflowX: "auto", padding: "8px 14px", borderBottom: "1px solid #ECE6DA", background: "#FAF8F4" }}>
        {role === "owner" && (
          <button type="button" onClick={() => setWizardOpen(true)} style={{ ...btnGhost, flexShrink: 0, padding: "5px 11px", fontSize: 11.5, borderColor: "#9E7C44", color: "#6C5326", background: "#FBF6EC" }}>
            + สร้างงาน
          </button>
        )}
        {visibleRail.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setRoom(item.id)}
            style={{
              flexShrink: 0,
              padding: "5px 12px",
              borderRadius: 999,
              border: room === item.id ? "1px solid #171512" : "1px solid #E4DDD0",
              background: room === item.id ? "#171512" : "#FFFFFF",
              color: room === item.id ? "#FAF8F4" : "#6A645B",
              fontSize: 11.5,
              fontWeight: 500,
              fontFamily: "inherit",
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="atelier-shell">
        {/* Desktop Collapsible Atelier Left Rail (matches Operator UI Screenshot 2) */}
        <aside className="atelier-rail" style={{ width: railCollapsed ? 72 : 214, padding: railCollapsed ? "16px 8px" : "18px 14px" }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: railCollapsed ? "center" : "space-between", padding: "0 6px", marginBottom: 12 }}>
              {!railCollapsed && (
                <span style={{ fontSize: 9.5, letterSpacing: "0.26em", textTransform: "uppercase", color: "#8A8479", fontWeight: 500 }}>
                  Atelier Menu
                </span>
              )}
              <button
                type="button"
                onClick={() => setRailCollapsed((v) => !v)}
                style={{ width: 24, height: 24, borderRadius: 7, border: "1px solid #E4DDD0", background: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#6A645B" }}
                title={railCollapsed ? "ขยายเมนู" : "ย่อเมนู"}
              >
                <SvgIcon d={railCollapsed ? ICONS.chevR : ICONS.chevL} size={13} />
              </button>
            </div>

            {role === "owner" && (
              <button
                type="button"
                onClick={() => setWizardOpen(true)}
                style={{
                  width: "100%",
                  marginBottom: 10,
                  padding: railCollapsed ? "9px 0" : "9px 10px",
                  borderRadius: 12,
                  border: "1px solid rgba(158,124,68,0.45)",
                  background: "#FBF6EC",
                  color: "#8C6B32",
                  fontSize: 12,
                  fontWeight: 600,
                  fontFamily: "inherit",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                <SvgIcon d={ICONS.plus} size={14} color="#8C6B32" />
                {!railCollapsed && <span>สร้างงานใหม่ (Wizard)</span>}
              </button>
            )}

            <nav style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {visibleRail.map((item) => {
                const active = room === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setRoom(item.id)}
                    title={railCollapsed ? `${item.label} — ${item.sub}` : undefined}
                    style={{
                      width: "100%",
                      position: "relative",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: railCollapsed ? "center" : "flex-start",
                      gap: 11,
                      padding: railCollapsed ? "10px 0" : "10px 12px",
                      borderRadius: 12,
                      border: active ? "1px solid rgba(158,124,68,0.35)" : "1px solid transparent",
                      background: active ? "#FFFFFF" : "transparent",
                      color: active ? "#171512" : "#6A645B",
                      cursor: "pointer",
                      textAlign: "left",
                      fontFamily: "inherit",
                      boxShadow: active ? "0 4px 12px rgba(23,21,18,0.04)" : "none",
                    }}
                  >
                    {active && <span style={{ position: "absolute", left: 0, top: 10, bottom: 10, width: 2.5, borderRadius: 9, background: "#9E7C44" }} />}
                    <SvgIcon d={item.icon} size={17} color={active ? "#9E7C44" : "#6A645B"} />
                    {!railCollapsed && (
                      <div style={{ minWidth: 0, lineHeight: 1.2 }}>
                        <div style={{ fontSize: 12.5, fontWeight: active ? 600 : 500 }}>{item.label}</div>
                        <div style={{ fontSize: 10, color: "#8A8479", marginTop: 2 }}>{item.sub}</div>
                      </div>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Bottom Mini Status Card */}
          <button
            type="button"
            onClick={() => setRoom("sync")}
            style={{
              width: "100%",
              padding: railCollapsed ? 10 : 14,
              borderRadius: 16,
              border: "1px solid #E4DDD0",
              background: "#FFFFFF",
              textAlign: "left",
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            {railCollapsed ? (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                <span style={{ width: 9, height: 9, borderRadius: 99, background: bridge.online ? "#10B981" : "#9E7C44" }} />
                <span style={{ fontSize: 10, fontFamily: "monospace", color: "#6A645B" }}>
                  {bridge.state ? bridge.state.paperRemaining : "R2"}
                </span>
              </div>
            ) : (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11.5, marginBottom: 8 }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600, color: "#171512" }}>
                    <span style={{ width: 7, height: 7, borderRadius: 99, background: "#10B981" }} />
                    R2 Synced
                  </span>
                  <span style={{ fontSize: 10, fontFamily: "monospace", color: "#8A8479" }}>
                    {bridge.online ? "BRIDGE ON" : "QR ONLY"}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "#6A645B", marginBottom: 4 }}>
                  <span>{bridge.state ? "กระดาษคงเหลือ" : "คิวพิมพ์รอส่ง"}</span>
                  <b style={{ color: "#171512" }}>
                    {bridge.state ? `${bridge.state.paperRemaining} / ${bridge.state.paperCapacity}` : `${queuedCount} งาน`}
                  </b>
                </div>
                <div style={{ height: 4, borderRadius: 99, background: "#EFE9DE", overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${pctRemaining}%`, background: "#9E7C44" }} />
                </div>
              </>
            )}
          </button>
        </aside>

        {/* Main Workspace */}
        <main className="atelier-main">
          {/* Empty State */}
          {events.length === 0 && room === "studio" && (
            <div style={{ ...cardStyle, maxWidth: 540, margin: "44px auto", textAlign: "center", padding: 34 }}>
              <h2 style={{ fontFamily: serifFont, fontSize: 30, fontWeight: 400, margin: "0 0 8px" }}>
                ยังไม่มีงานใน Cloud Studio
              </h2>
              <p style={{ color: "#6A645B", fontSize: 13.5, lineHeight: 1.65 }}>
                {role === "owner" ? "เริ่มสร้างงานลูกค้าจริง หรือกดโหลดงานตัวอย่าง 30 รูปเพื่อทดลองเล่นได้ทันทีครับ" : "กรุณาให้ Owner สร้างงานก่อน แล้วรีเฟรชหน้านี้"}
              </p>
              {role === "owner" && (
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10, marginTop: 18 }}>
                  <button type="button" style={btnPrimary} onClick={() => setWizardOpen(true)}>+ สร้างงานแรก</button>
                  <button type="button" style={{ ...btnGhost, borderColor: "#9E7C44", color: "#6C5326", background: "#FBF6EC", padding: "11px 16px" }} disabled={seedingDemo} onClick={() => void handleSeedDemo()}>
                    {seedingDemo ? "กำลังโหลด 30 รูป..." : "✦ โหลดงานตัวอย่าง (NON & MINT • 30 รูป)"}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ROOM 1: STUDIO (exact flagship layout of Operator UI) */}
          {room === "studio" && activeEvent && (
            <div className="atelier-studio-grid">
              {/* Left Column: Toolbar + Zone Pills + 3/4 Col Photo Grid */}
              <div style={{ minWidth: 0 }}>
                {/* Row 1 Toolbar */}
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 10 }}>
                  <h2 style={{ fontSize: 17, fontWeight: 600, margin: 0, display: "inline-flex", alignItems: "center", gap: 8 }}>
                    ภาพจากกล้อง
                    <span style={{ fontSize: 11, fontWeight: 500, background: "#EFECE5", color: "#443F37", padding: "2px 8px", borderRadius: 99 }}>
                      {visiblePhotos.length} ใบ
                    </span>
                    <span style={{ fontSize: 10, letterSpacing: "0.08em", color: "#10B981", fontWeight: 600 }}>● LIVE</span>
                  </h2>
                  <div style={{ flex: 1 }} />
                  <div style={{ position: "relative", minWidth: 145 }}>
                    <input
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      placeholder="ค้นหา..."
                      style={{ ...inputStyle, padding: "6px 12px 6px 28px", borderRadius: 999, fontSize: 12, background: "#FFFFFF" }}
                    />
                    <span style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#9A948A", pointerEvents: "none" }}>
                      <SvgIcon d={ICONS.search} size={13} />
                    </span>
                  </div>
                  <button type="button" onClick={() => setSortOrder((s) => (s === "newest" ? "oldest" : "newest"))} style={{ ...btnGhost, borderRadius: 999, padding: "6px 11px", fontSize: 11.5 }}>
                    {sortOrder === "newest" ? "ใหม่สุด" : "เก่าสุด"}
                  </button>
                  <button type="button" onClick={() => setGridCols((c) => (c === 3 ? 4 : 3))} style={{ ...btnGhost, borderRadius: 999, padding: "6px 10px", fontSize: 11.5 }}>
                    {gridCols === 3 ? "3 คอล" : "4 คอล"}
                  </button>

                  <input ref={camInputRef} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={(e) => void handleUploadFiles(e.target.files)} />
                  <input ref={fileInputRef} type="file" accept="image/jpeg,image/png" multiple style={{ display: "none" }} onChange={(e) => void handleUploadFiles(e.target.files)} />

                  <button type="button" onClick={() => camInputRef.current?.click()} style={{ ...btnGhost, borderRadius: 999, padding: "6px 12px", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <SvgIcon d={ICONS.camera} size={13} /> ถ่ายรูป
                  </button>
                  <button type="button" disabled={Boolean(uploadingMsg)} onClick={() => fileInputRef.current?.click()} style={{ ...btnGhost, borderRadius: 999, padding: "6px 12px", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <SvgIcon d={ICONS.upload} size={13} /> {uploadingMsg || "เพิ่มรูป"}
                  </button>
                  <button
                    type="button"
                    onClick={handleAutoPickLatest}
                    style={{ ...btnGhost, borderRadius: 999, padding: "6px 12px", fontSize: 12, borderColor: "#D8C5A0", background: "#FBF6EC", color: "#8C6B32" }}
                  >
                    ✦ {template.photosRequired} ล่าสุด
                  </button>
                </div>

                {/* Row 2: Event Switcher + Quick Create + Album Link */}
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginBottom: 8 }}>
                  <select
                    value={activeEventId}
                    onChange={(e) => setActiveEventId(e.target.value)}
                    style={{ ...inputStyle, width: "auto", maxWidth: "min(290px, 100%)", borderRadius: 999, padding: "5px 12px", fontSize: 11.5, fontWeight: 600, background: "#FFFFFF" }}
                  >
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>{ev.name}</option>
                    ))}
                  </select>
                  {role === "owner" && (
                    <button type="button" onClick={() => setWizardOpen(true)} style={{ ...btnGhost, flexShrink: 0, borderRadius: 999, padding: "5px 11px", fontSize: 11.5, borderStyle: "dashed", borderColor: "#9E7C44", color: "#8C6B32" }}>
                      + สร้างงานใหม่
                    </button>
                  )}
                  <a href={`/album/${activeEvent.id}`} target="_blank" rel="noreferrer" style={{ ...btnGhost, flexShrink: 0, borderRadius: 999, padding: "5px 11px", fontSize: 11.5, textDecoration: "none", color: "#6A645B" }}>
                    ดูอัลบั้ม ↗
                  </a>
                </div>

                {/* Row 3: Zone Filter Pills (all visible on Desktop!) */}
                <div className="no-scrollbar" style={{ display: "flex", alignItems: "center", gap: 6, overflowX: "auto", paddingBottom: 10, marginBottom: 2 }}>
                  {["all", ...activeEvent.folders].map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setFolderFilter(z)}
                      style={{
                        flexShrink: 0,
                        padding: "5px 12px",
                        borderRadius: 999,
                        fontSize: 11.5,
                        fontWeight: folderFilter === z ? 600 : 400,
                        border: folderFilter === z ? "1px solid #171512" : "1px solid #E4DDD0",
                        background: folderFilter === z ? "#171512" : "#FFFFFF",
                        color: folderFilter === z ? "#FAF8F4" : "#6A645B",
                        cursor: "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      {z === "all" ? "ทุกโซน" : z}
                    </button>
                  ))}
                </div>

                {/* Photo Grid */}
                {visiblePhotos.length === 0 ? (
                  <div style={{ ...cardStyle, padding: "52px 18px", textAlign: "center", color: "#8A8479", fontSize: 13 }}>
                    ยังไม่มีรูปในโซนนี้ — กดปุ่ม <b>เพิ่มรูป</b> หรือ <b>ถ่ายรูป</b> ด้านบนได้เลยครับ
                  </div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`, gap: 12 }}>
                    {visiblePhotos.map((p) => {
                      const idx = selectedIds.indexOf(p.id);
                      const sel = idx !== -1;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => toggleSelectPhoto(p.id)}
                          style={{
                            padding: 0,
                            border: sel ? "2px solid #9E7C44" : "1px solid #E8E2D7",
                            borderRadius: 14,
                            overflow: "hidden",
                            background: "#FFFFFF",
                            cursor: "pointer",
                            textAlign: "left",
                            boxShadow: sel ? "0 8px 22px rgba(158,124,68,0.18)" : "0 4px 12px rgba(23,21,18,0.03)",
                            transition: "transform 0.16s ease, box-shadow 0.16s ease",
                          }}
                        >
                          <div style={{ position: "relative", aspectRatio: "4 / 3", background: "#F5F2EC" }}>
                            <img src={p.thumbUrl} alt={p.filename} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                            {sel && (
                              <span style={{ position: "absolute", top: 8, right: 8, width: 26, height: 26, borderRadius: 99, background: "#9E7C44", color: "#FFFFFF", fontSize: 12.5, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 4px 12px rgba(0,0,0,0.22)" }}>
                                {idx + 1}
                              </span>
                            )}
                            {(p.origin === "demo" || p.origin === "bridge") && (
                              <span style={{ position: "absolute", left: 7, top: 7, fontSize: 9, fontWeight: 600, background: p.origin === "demo" ? "rgba(158,124,68,0.88)" : "rgba(23,21,18,0.78)", color: "#FFFFFF", padding: "2px 6px", borderRadius: 6 }}>
                                {p.origin === "demo" ? "DEMO" : "CAM"}
                              </span>
                            )}
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, padding: "6px 9px", fontSize: 11, color: "#6A645B" }}>
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.filename}</span>
                            <span style={{ flexShrink: 0, color: "#9A948A", fontSize: 10 }}>{fmtTime(p.createdAt)}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Column: Hero Output Panel (matches Operator UI Screenshot 2) */}
              <div style={{ ...cardStyle, padding: 0, overflow: "hidden", position: "sticky", top: 86 }}>
                {/* Tabs */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", borderBottom: "1px solid #ECE6DA" }}>
                  {[
                    ["compose", "จัดกรอบ & พิมพ์"],
                    ["queue", `คิว & QR (${strips.length})`],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setRightTab(id as "compose" | "queue")}
                      style={{
                        padding: "13px 12px",
                        border: "none",
                        borderBottom: rightTab === id ? "2px solid #9E7C44" : "2px solid transparent",
                        background: rightTab === id ? "#FFFFFF" : "#FAF8F4",
                        color: rightTab === id ? "#171512" : "#6A645B",
                        fontSize: 13,
                        fontWeight: rightTab === id ? 600 : 500,
                        fontFamily: "inherit",
                        cursor: "pointer",
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {rightTab === "compose" ? (
                  <div style={{ padding: 16 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                      <span style={{ fontSize: 13, fontWeight: 600 }}>{template.name}</span>
                      <button type="button" onClick={() => setRoom("frames")} style={{ background: "none", border: "none", color: "#8C6B32", fontSize: 12, fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>
                        เปลี่ยนกรอบ
                      </button>
                    </div>

                    {/* Side-by-Side Hero Preview + Controls Stack */}
                    <div className="atelier-hero-split" style={{ marginBottom: 14 }}>
                      <div
                        style={{
                          background: "#F5F2EC",
                          border: "1px solid #ECE6DA",
                          borderRadius: 14,
                          padding: 12,
                          minHeight: 330,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        {previewUrl ? (
                          <img
                            src={previewUrl}
                            alt="Live 300 DPI preview"
                            onClick={() => setPreviewModalOpen(true)}
                            style={{ maxHeight: 380, maxWidth: "100%", borderRadius: 6, boxShadow: "0 14px 32px rgba(23,21,18,0.16)", cursor: "zoom-in" }}
                          />
                        ) : (
                          <div style={{ color: "#8A8479", fontSize: 12.5, textAlign: "center", lineHeight: 1.6 }}>
                            แตะเลือกรูปทางซ้าย<br />{template.photosRequired} ใบ เพื่อดูพรีวิวสด
                          </div>
                        )}
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        <div>
                          <div style={{ fontSize: 10, letterSpacing: "0.14em", color: "#8A8479", fontWeight: 600 }}>PROGRESS</div>
                          <div style={{ fontSize: 16, fontWeight: 600, margin: "2px 0 5px" }}>
                            {selectedIds.length} / {template.photosRequired} รูป
                          </div>
                          <div style={{ height: 4, borderRadius: 99, background: "#EFE9DE", overflow: "hidden" }}>
                            <div style={{ height: "100%", width: `${Math.min(100, (selectedIds.length / template.photosRequired) * 100)}%`, background: "#9E7C44" }} />
                          </div>
                        </div>

                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                          {(["cover", "contain"] as const).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setFit(m)}
                              style={{ ...btnGhost, padding: "7px 6px", fontSize: 11.5, borderColor: fit === m ? "#9E7C44" : "#DFD7C8", background: fit === m ? "#FBF6EC" : "#FFFFFF" }}
                            >
                              {m === "cover" ? "เต็มกรอบ" : "เห็นครบ"}
                            </button>
                          ))}
                        </div>

                        <div>
                          <div style={{ fontSize: 10, letterSpacing: "0.14em", color: "#8A8479", fontWeight: 600, marginBottom: 5 }}>COLOR TONE</div>
                          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                            {(["original", "warm", "bw", "fade"] as CloudPhotoFilter[]).map((f) => (
                              <button
                                key={f}
                                type="button"
                                onClick={() => setFilter(f)}
                                style={{
                                  ...btnGhost,
                                  padding: "7px 6px",
                                  fontSize: 11.5,
                                  borderColor: filter === f ? "#9E7C44" : "#DFD7C8",
                                  background: filter === f ? "#FBF6EC" : "#FFFFFF",
                                }}
                              >
                                {f === "original" ? "Original" : f === "warm" ? "Warm" : f === "bw" ? "B&W" : "Fade"}
                              </button>
                            ))}
                          </div>
                        </div>

                        <button type="button" onClick={() => setShowLab((v) => !v)} style={{ ...btnGhost, width: "100%", padding: "8px 10px", fontSize: 12 }}>
                          Photo Lab {showLab ? "▲" : ""}
                        </button>
                        <button type="button" onClick={() => setSelectedIds([])} style={{ ...btnGhost, width: "100%", padding: "8px 10px", fontSize: 12, color: "#6A645B", display: "flex", alignItems: "center", justifyContent: "center", gap: 5 }}>
                          <SvgIcon d={ICONS.trash} size={13} /> ล้าง
                        </button>
                      </div>
                    </div>

                    {showLab && (
                      <div style={{ background: "#FAF8F4", border: "1px solid #ECE6DA", borderRadius: 12, padding: 11, marginBottom: 12 }}>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 8 }}>
                          {LAB_PRESETS.map((pr) => (
                            <button key={pr.id} type="button" onClick={() => setLab(pr.lab)} style={{ ...btnGhost, padding: "4px 9px", fontSize: 11 }}>
                              {pr.label}
                            </button>
                          ))}
                        </div>
                        {([["brightness", "ความสว่าง", -30, 30], ["contrast", "คอนทราสต์", -30, 30], ["warmth", "โทนอุ่น", -30, 30], ["saturation", "ความสดสี", -50, 50], ["softGlow", "Soft Glow", 0, 40]] as const).map(([key, label, min, max]) => (
                          <label key={key} style={{ display: "grid", gridTemplateColumns: "82px 1fr 28px", alignItems: "center", gap: 6, fontSize: 11.5, marginBottom: 4 }}>
                            <span style={{ color: "#6A645B" }}>{label}</span>
                            <input type="range" min={min} max={max} value={lab[key]} onChange={(e) => setLab((prev) => ({ ...prev, [key]: Number(e.target.value) }))} />
                            <span style={{ textAlign: "right", fontFamily: "monospace", fontSize: 10.5 }}>{lab[key]}</span>
                          </label>
                        ))}
                      </div>
                    )}

                    {/* Frame text fields */}
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 110px", gap: 6, marginBottom: 12 }}>
                      <input value={customTitle} onChange={(e) => setCustomTitle(e.target.value)} placeholder="ชื่อคู่บ่าวสาว" style={{ ...inputStyle, fontSize: 12, padding: "7px 10px" }} />
                      <input value={customSub} onChange={(e) => setCustomSub(e.target.value)} placeholder="วันที่" style={{ ...inputStyle, fontSize: 12, padding: "7px 10px" }} />
                      <input value={customFooter} onChange={(e) => setCustomFooter(e.target.value)} placeholder="ข้อความด้านล่าง" style={{ ...inputStyle, gridColumn: "1 / -1", fontSize: 12, padding: "7px 10px" }} />
                    </div>

                    {/* Copies + Hybrid Toggle */}
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, fontSize: 12.5 }}>
                      <div>
                        <div style={{ fontWeight: 600 }}>จำนวนแผ่น</div>
                        <div style={{ fontSize: 10.5, color: "#8A8479" }}>{template.layoutMode === "postcard" ? "โปสต์การ์ด 1 ใบ" : "สติ๊กเกอร์คู่ 2×6"}</div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "3px 8px", borderRadius: 10, border: "1px solid #DFD7C8", background: "#FAF8F4" }}>
                        <button type="button" onClick={() => setCopies((c) => Math.max(1, c - 1))} style={{ border: "none", background: "none", fontSize: 15, cursor: "pointer", padding: "0 4px" }}>−</button>
                        <b style={{ minWidth: 16, textAlign: "center" }}>{copies}</b>
                        <button type="button" onClick={() => setCopies((c) => Math.min(10, c + 1))} style={{ border: "none", background: "none", fontSize: 15, cursor: "pointer", padding: "0 4px" }}>+</button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setPrintNow((v) => !v)}
                      style={{
                        width: "100%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "9px 12px",
                        borderRadius: 11,
                        border: "1px solid #E4DDD0",
                        background: "#FAF8F4",
                        marginBottom: 10,
                        cursor: "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 500, color: "#171512" }}>
                        สั่งพิมพ์หน้างาน (Hybrid){" "}
                        <span style={{ fontSize: 10.5, color: bridge.online ? "#15803D" : "#8A8479" }}>
                          {bridge.online ? "• พร้อม" : "• QR-Only"}
                        </span>
                      </span>
                      <span style={{ width: 34, height: 19, borderRadius: 99, background: printNow ? "#9E7C44" : "#CFC6B8", position: "relative", transition: "background 0.2s" }}>
                        <span style={{ position: "absolute", top: 2, left: printNow ? 17 : 2, width: 15, height: 15, borderRadius: 99, background: "#FFFFFF", transition: "left 0.2s" }} />
                      </span>
                    </button>

                    {/* Side-by-side Preview / Generate QR Buttons */}
                    <div style={{ display: "grid", gridTemplateColumns: "5fr 7fr", gap: 8 }}>
                      <button
                        type="button"
                        disabled={selectedIds.length === 0}
                        onClick={() => setPreviewModalOpen(true)}
                        style={{ ...btnGhost, padding: "12px 10px", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, opacity: selectedIds.length === 0 ? 0.4 : 1 }}
                      >
                        <SvgIcon d={ICONS.eye} size={15} /> พรีวิว
                      </button>
                      <button
                        type="button"
                        disabled={selectedIds.length === 0 || composing}
                        onClick={() => void handleComposeAndUpload()}
                        style={{ ...btnPrimary, padding: "12px 10px", display: "flex", alignItems: "center", justifyContent: "center", gap: 6, opacity: selectedIds.length === 0 || composing ? 0.4 : 1 }}
                      >
                        <SvgIcon d={ICONS.qr} size={15} color="#FAF8F4" />
                        {composing ? "กำลังบันทึก..." : printNow ? "ส่งพิมพ์ + QR" : "สร้าง QR เท่านั้น"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ padding: 14, maxHeight: 540, overflowY: "auto" }}>
                    {strips.length === 0 ? (
                      <div style={{ padding: "32px 12px", textAlign: "center", color: "#8A8479", fontSize: 12.5 }}>
                        ยังไม่มีสติ๊กเกอร์ในงานนี้
                      </div>
                    ) : (
                      <div style={{ display: "grid", gap: 10 }}>
                        {strips.map((s) => (
                          <div key={s.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: 8, borderRadius: 12, border: "1px solid #ECE6DA", background: "#FAF8F4" }}>
                            <img src={s.stripUrl} alt={s.uuid} style={{ width: 52, height: 74, objectFit: "cover", borderRadius: 6, border: "1px solid #E4DDD0" }} />
                            <div style={{ flex: 1, minWidth: 0, fontSize: 12 }}>
                              <b>#{s.uuid}</b>
                              <div style={{ fontSize: 10.5, color: "#8A8479" }}>{s.folder || "ทั่วไป"} • {s.printStatus}</div>
                            </div>
                            <button
                              type="button"
                              style={{ ...btnGhost, padding: "6px 10px", fontSize: 11.5 }}
                              onClick={() => setQrResult({ uuid: s.uuid, guestUrl: `${s.guestUrl}?openExternalBrowser=1`, albumUrl: `${window.location.origin}/album/${activeEvent.id}`, stripUrl: s.stripUrl, printStatus: s.printStatus })}
                            >
                              QR
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ROOM 2: SHARING MASONRY WALL */}
          {room === "sharing" && (
            <div>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 16 }}>
                <div>
                  <h2 style={{ fontFamily: serifFont, fontSize: 30, fontWeight: 400, margin: 0 }}>Sharing Station</h2>
                  <div style={{ fontSize: 12.5, color: "#6A645B" }}>
                    แตะที่ภาพเพื่อเปิด QR Code ให้แขกสแกนรับรูปได้ทันที ({strips.length} สติ๊กเกอร์)
                  </div>
                </div>
                {activeEvent && (
                  <a href={`/album/${activeEvent.id}`} target="_blank" rel="noreferrer" style={{ ...btnPrimary, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6 }}>
                    เปิดอัลบั้มแขก ↗
                  </a>
                )}
              </div>
              {strips.length === 0 ? (
                <div style={{ ...cardStyle, padding: 44, textAlign: "center", color: "#8A8479", fontSize: 13 }}>
                  ยังไม่มีสติ๊กเกอร์ที่สร้าง QR — กลับไปที่หน้า <b>Studio</b> เพื่อสร้างภาพแรกครับ
                </div>
              ) : (
                <div className="masonry-grid">
                  {strips.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className="masonry-card"
                      onClick={() => setQrResult({ uuid: s.uuid, guestUrl: `${s.guestUrl}?openExternalBrowser=1`, albumUrl: `${window.location.origin}/album/${activeEvent?.id || ""}`, stripUrl: s.stripUrl, printStatus: s.printStatus })}
                      style={{ width: "100%", padding: 8, background: "#FFFFFF", border: "1px solid #E8E2D7", borderRadius: 14, cursor: "pointer", textAlign: "center" }}
                    >
                      <img src={s.stripUrl} alt={s.uuid} loading="lazy" style={{ width: "100%", borderRadius: 8, display: "block" }} />
                      <div style={{ fontSize: 11, color: "#6A645B", marginTop: 6, fontFamily: "monospace" }}>#{s.uuid}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ROOM 3: FRAMES & LUT */}
          {room === "frames" && (
            <div>
              <h2 style={{ fontFamily: serifFont, fontSize: 30, fontWeight: 400, margin: "0 0 6px" }}>Frames &amp; Photo Lab</h2>
              <p style={{ fontSize: 13, color: "#6A645B", margin: "0 0 16px" }}>เลือกแม่แบบกรอบ 300 DPI และโทนสี Preset แล้วกลับไปจัดรูปในหน้า Studio ทันที</p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 14, marginBottom: 20 }}>
                {CLOUD_TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => { setTemplateId(t.id); setSelectedIds([]); setRoom("studio"); notify(`เปลี่ยนกรอบเป็น ${t.name}`); }}
                    style={{
                      ...cardStyle,
                      cursor: "pointer",
                      textAlign: "left",
                      borderColor: templateId === t.id ? "#9E7C44" : "#E8E2D7",
                      background: templateId === t.id ? "#FBF8F2" : "#FFFFFF",
                      fontFamily: "inherit",
                    }}
                  >
                    <div style={{ height: 150, display: "flex", alignItems: "center", justifyContent: "center", background: "#F5F2EC", borderRadius: 10, marginBottom: 10, padding: 10 }}>
                      <img src={t.frameUrl} alt={t.name} style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
                    </div>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>{t.name}</div>
                    <div style={{ fontSize: 11.5, color: "#6A645B", marginTop: 2 }}>{t.description}</div>
                  </button>
                ))}
              </div>
              <div style={{ ...cardStyle, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                <b style={{ fontSize: 13, marginRight: 6 }}>Photo Lab Presets:</b>
                {LAB_PRESETS.map((pr) => (
                  <button key={pr.id} type="button" onClick={() => { setLab(pr.lab); setShowLab(true); setRoom("studio"); notify(`ใช้โทน ${pr.label}`); }} style={btnGhost}>
                    {pr.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* ROOM 4: SYNC & FTP (Hybrid Bridge + Print Queue) */}
          {room === "sync" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 380px), 1fr))", gap: 16 }}>
              <div style={cardStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <b style={{ fontSize: 15 }}>Hybrid Bridge (เครื่องพิมพ์หน้างาน)</b>
                  <span style={{ padding: "4px 10px", borderRadius: 99, fontSize: 11, fontWeight: 600, background: bridge.online ? "#DCFCE7" : "#F5F2EC", color: bridge.online ? "#15803D" : "#6A645B" }}>
                    {bridge.online ? "● Online" : "○ QR-Only"}
                  </span>
                </div>
                <p style={{ fontSize: 12.5, color: "#6A645B", lineHeight: 1.65 }}>
                  {bridge.online
                    ? `เชื่อมต่อ ${bridge.state?.printerName} • กระดาษเหลือ ${bridge.state?.paperRemaining}/${bridge.state?.paperCapacity} แผ่น • FTP ${bridge.state?.ftpRunning ? `:${bridge.state?.ftpPort}` : "Off"}`
                    : "ตอนนี้ทำงานแบบ QR-Only บนคลาวด์เต็มรูปแบบ เมื่อเริ่มต่อเครื่องพิมพ์ Dye-Sub ให้ใส่ 3 บรรทัดนี้ในไฟล์ .env บนโน้ตบุ๊ก:"}
                </p>
                <pre style={{ background: "#FAF8F4", border: "1px solid #E8E2D7", borderRadius: 10, padding: 10, fontSize: 11, overflowX: "auto" }}>
{`CLOUD_BRIDGE_URL=${window.location.origin}
CLOUD_BRIDGE_KEY=<ตั้งให้ตรงกับ Secret บน Cloudflare>
CLOUD_BRIDGE_EVENT_ID=${activeEventId || "<event-id>"}`}
                </pre>
              </div>
              <div style={cardStyle}>
                <b style={{ fontSize: 15, display: "block", marginBottom: 10 }}>คิวพิมพ์ทั้งหมด ({queueJobs.length})</b>
                {queueJobs.length === 0 ? (
                  <div style={{ padding: "24px 0", textAlign: "center", fontSize: 13, color: "#8A8479" }}>ยังไม่มีงานในคิวพิมพ์</div>
                ) : (
                  <div style={{ display: "grid", gap: 8 }}>
                    {queueJobs.map((j) => (
                      <div key={j.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 12px", borderRadius: 11, background: "#FAF8F4", border: "1px solid #ECE6DA", fontSize: 12 }}>
                        <div><b>#{j.strip_uuid}</b> • {j.copies} แผ่น</div>
                        <span style={{ padding: "3px 9px", borderRadius: 99, fontSize: 10.5, fontWeight: 600, background: "#E8E2D7" }}>{j.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ROOM 5: EVENT & ALBUM (Owner) */}
          {room === "event" && role === "owner" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))", gap: 16, alignItems: "start" }}>
              <div style={cardStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <b style={{ fontSize: 15 }}>รายการงานทั้งหมด ({events.length})</b>
                  <button type="button" style={{ ...btnPrimary, padding: "7px 12px", fontSize: 12 }} onClick={() => setWizardOpen(true)}>+ สร้างงานใหม่</button>
                </div>
                <div style={{ display: "grid", gap: 8 }}>
                  {events.map((ev) => (
                    <div key={ev.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 12px", borderRadius: 12, border: ev.id === activeEventId ? "1.5px solid #9E7C44" : "1px solid #ECE6DA", background: ev.id === activeEventId ? "#FBF8F2" : "#FAF8F4" }}>
                      <button type="button" onClick={() => { setActiveEventId(ev.id); setRoom("studio"); }} style={{ flex: 1, textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: 0, fontFamily: "inherit" }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: "#171512" }}>{ev.name}</div>
                        <div style={{ fontSize: 11, color: "#8A8479" }}>{ev.photoCount || 0} รูป • {ev.stripCount || 0} สติ๊กเกอร์ • {ev.retentionDays === 0 ? "เก็บถาวร" : `${ev.retentionDays} วัน`}</div>
                      </button>
                      <a href={`/album/${ev.id}`} target="_blank" rel="noreferrer" style={{ ...btnGhost, padding: "5px 9px", fontSize: 11, textDecoration: "none" }}>อัลบั้ม</a>
                      <button type="button" onClick={() => void handleDeleteEvent(ev)} style={{ ...btnGhost, padding: "5px 9px", fontSize: 11, color: "#991B1B", borderColor: "#E5B4B4" }}>ลบ</button>
                    </div>
                  ))}
                </div>
                <button type="button" disabled={seedingDemo} onClick={() => void handleSeedDemo()} style={{ ...btnGhost, width: "100%", marginTop: 12, borderColor: "#9E7C44", color: "#6C5326", background: "#FBF6EC" }}>
                  {seedingDemo ? "กำลังโหลด..." : "✦ โหลด/รีเซ็ตงานตัวอย่าง (NON & MINT • 30 รูป)"}
                </button>
              </div>
              <div style={cardStyle}>
                <b style={{ fontSize: 15, display: "block", marginBottom: 10 }}>พื้นที่ Cloudflare R2 &amp; Retention</b>
                {stats && (
                  <>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 12.5, marginBottom: 12 }}>
                      <div style={{ padding: 10, borderRadius: 10, background: "#FAF8F4" }}>งานทั้งหมด: <b>{stats.eventsCount}</b></div>
                      <div style={{ padding: 10, borderRadius: 10, background: "#FAF8F4" }}>หมดอายุ: <b>{stats.expiredEvents}</b></div>
                      <div style={{ padding: 10, borderRadius: 10, background: "#FAF8F4" }}>รูปต้นฉบับ: <b>{stats.photosCount}</b></div>
                      <div style={{ padding: 10, borderRadius: 10, background: "#FAF8F4" }}>สติ๊กเกอร์: <b>{stats.stripsCount}</b></div>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                      <span>พื้นที่ใช้งาน</span><b>{fmtMb(stats.usedBytes)} / 10 GB ({stats.quotaPct}%)</b>
                    </div>
                    <div style={{ height: 7, borderRadius: 99, background: "#EFE9DE", overflow: "hidden", marginBottom: 12 }}>
                      <div style={{ height: "100%", width: `${Math.max(1, stats.quotaPct)}%`, background: "#9E7C44" }} />
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button type="button" style={btnGhost} onClick={() => void handleRetentionCleanup(true)}>Dry-Run</button>
                      <button type="button" style={{ ...btnGhost, color: "#991B1B", borderColor: "#E5B4B4" }} onClick={() => window.confirm("ยืนยันลบไฟล์ของงานหมดอายุ?") && void handleRetentionCleanup(false)}>ลบงานหมดอายุ</button>
                    </div>
                    {cleanupReport && <div style={{ marginTop: 10, fontSize: 12, padding: 10, borderRadius: 10, background: "#F8F3E8", color: "#6C5326" }}>{cleanupReport}</div>}
                  </>
                )}
              </div>
            </div>
          )}

          {/* ROOM 6: SETTINGS & MULTI-STUDIO */}
          {room === "settings" && role === "owner" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 400px), 1fr))", gap: 16 }}>
              <div style={cardStyle}>
                <b style={{ fontSize: 15, display: "block", marginBottom: 10 }}>โปรไฟล์สตูดิโอ (Multi-Studio)</b>
                <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
                  {studios.map((st) => (
                    <div key={st.id} style={{ padding: "9px 12px", borderRadius: 10, background: "#FAF8F4", border: "1px solid #ECE6DA", fontSize: 12.5 }}>
                      <b>{st.name}</b> <span style={{ color: "#8A8479" }}>/{st.domain_slug} • {st.default_retention_days} วัน</span>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleAddStudio} style={{ display: "grid", gridTemplateColumns: "1fr 110px auto", gap: 6 }}>
                  <input value={stuName} onChange={(e) => setStuName(e.target.value)} placeholder="ชื่อทีม/สตูดิโอ" style={inputStyle} required />
                  <input value={stuSlug} onChange={(e) => setStuSlug(e.target.value)} placeholder="slug" style={inputStyle} required />
                  <button type="submit" style={btnPrimary}>เพิ่ม</button>
                </form>
              </div>
              <div style={cardStyle}>
                <b style={{ fontSize: 15, display: "block", marginBottom: 8 }}>ความปลอดภัย &amp; การตั้งค่า Cloud</b>
                <p style={{ fontSize: 12.5, color: "#6A645B", lineHeight: 1.7, margin: 0 }}>
                  • รหัส <code>OWNER_PIN</code> / <code>STAFF_PIN</code> เก็บแบบ Encrypt บน Cloudflare Secrets<br />
                  • รูปต้นฉบับเก็บในโฟลเดอร์ส่วนตัว <code>private/events/*</code> เปิดดูได้เฉพาะตอนล็อกอิน<br />
                  • เปลี่ยนหรือหมุนรหัส PIN ได้ที่ <b>Cloudflare Dashboard → Pages → Settings → Variables and secrets</b>
                </p>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Create New Event Wizard Modal (accessible from ANY room!) */}
      {wizardOpen && role === "owner" && (
        <div onClick={() => setWizardOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 65, background: "rgba(18,17,15,0.68)", backdropFilter: "blur(6px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <form onClick={(e) => e.stopPropagation()} onSubmit={handleCreateEvent} style={{ ...cardStyle, maxWidth: 460, width: "100%", padding: 24, display: "flex", flexDirection: "column", gap: 11 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontSize: 10, letterSpacing: "0.2em", color: "#9E7C44", fontWeight: 600 }}>30-SECOND SETUP</div>
                <h3 style={{ fontFamily: serifFont, fontSize: 26, fontWeight: 500, margin: "2px 0 0" }}>สร้างงานใหม่</h3>
              </div>
              <button type="button" onClick={() => setWizardOpen(false)} style={{ ...btnGhost, padding: "5px 10px" }}>✕</button>
            </div>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="ชื่องาน เช่น PAIR & TON — Wedding Day" style={inputStyle} required autoFocus />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <input value={newDate} onChange={(e) => setNewDate(e.target.value)} placeholder="วันที่ เช่น 25.12.2026" style={inputStyle} />
              <input value={newCredit} onChange={(e) => setNewCredit(e.target.value)} placeholder="เครดิตลายน้ำ" style={inputStyle} />
            </div>
            <input value={newZones} onChange={(e) => setNewZones(e.target.value)} placeholder="โซนคั่นด้วย ," style={inputStyle} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span style={{ fontSize: 12.5, color: "#6A645B" }}>อายุเก็บไฟล์บน Cloud</span>
              <select value={newRetention} onChange={(e) => setNewRetention(Number(e.target.value))} style={{ ...inputStyle, width: "auto" }}>
                <option value={7}>7 วัน</option>
                <option value={30}>30 วัน (แนะนำ)</option>
                <option value={90}>90 วัน</option>
                <option value={365}>1 ปี</option>
                <option value={0}>เก็บถาวร</option>
              </select>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {ACCENTS.map((hex) => (
                <button key={hex} type="button" onClick={() => setNewAccent(hex)} style={{ width: 26, height: 26, borderRadius: 99, background: hex, border: newAccent === hex ? "3px solid #171512" : "1px solid #DFD7C8", cursor: "pointer" }} />
              ))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 8, marginTop: 4 }}>
              <button type="button" style={btnGhost} onClick={() => setWizardOpen(false)}>ยกเลิก</button>
              <button type="submit" style={btnPrimary}>+ สร้างงานทันที</button>
            </div>
            <button type="button" disabled={seedingDemo} onClick={() => void handleSeedDemo()} style={{ ...btnGhost, fontSize: 12, borderColor: "#D8C5A0", color: "#6C5326", background: "#FBF6EC" }}>
              {seedingDemo ? "กำลังโหลด..." : "✦ หรือโหลดงานตัวอย่าง (NON & MINT • 30 รูป)"}
            </button>
          </form>
        </div>
      )}

      {/* Fullscreen Pre-Print / Pre-QR Preview Modal */}
      {previewModalOpen && previewUrl && (
        <div onClick={() => setPreviewModalOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 68, background: "rgba(18,17,15,0.85)", backdropFilter: "blur(8px)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, padding: 20 }}>
          <img src={previewUrl} alt="Full preview" style={{ maxHeight: "76vh", maxWidth: "92vw", borderRadius: 8, boxShadow: "0 24px 60px rgba(0,0,0,0.45)" }} />
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" style={btnGhost} onClick={() => setPreviewModalOpen(false)}>กลับไปแก้ไข</button>
            <button type="button" disabled={composing} style={{ ...btnPrimary, background: "#9E7C44" }} onClick={() => void handleComposeAndUpload()}>
              {composing ? "กำลังบันทึก..." : printNow ? "ยืนยันส่งพิมพ์ + QR" : "ยืนยันสร้าง QR ทันที"}
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div style={{ position: "fixed", bottom: 20, left: "50%", transform: "translateX(-50%)", zIndex: 80, background: "#171512", color: "#FAF8F4", padding: "10px 18px", borderRadius: 999, fontSize: 13, boxShadow: "0 14px 30px rgba(0,0,0,0.22)" }}>
          {toast}
        </div>
      )}

      {qrResult && <QrResultModal result={qrResult} onClose={() => setQrResult(null)} />}
    </div>
  );
}
