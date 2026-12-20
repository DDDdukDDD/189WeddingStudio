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
  archivedAt?: string | null;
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
  claimed_by?: string | null;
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
  fontSize: 13.5,
  fontWeight: 500,
  fontFamily: "inherit",
  cursor: "pointer",
};

const btnGhost: React.CSSProperties = {
  background: "#FFFFFF",
  color: "#171512",
  border: "1px solid #DFD7C8",
  borderRadius: 12,
  padding: "9px 14px",
  fontSize: 12.5,
  fontWeight: 500,
  fontFamily: "inherit",
  cursor: "pointer",
};

const cardStyle: React.CSSProperties = {
  background: "#FFFFFF",
  border: "1px solid #E8E2D7",
  borderRadius: 18,
  padding: 18,
  boxShadow: "0 14px 36px rgba(23, 21, 18, 0.04)",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "10px 12px",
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

function QrResultModal({
  result,
  onClose,
}: {
  result: { uuid: string; guestUrl: string; albumUrl: string; stripDataUrl: string; printStatus: string };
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
        zIndex: 60,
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
        style={{
          ...cardStyle,
          maxWidth: 460,
          width: "100%",
          padding: 24,
          textAlign: "center",
          maxHeight: "92vh",
          overflowY: "auto",
        }}
      >
        <div style={{ fontSize: 10.5, letterSpacing: "0.22em", color: "#9E7C44", textTransform: "uppercase", fontWeight: 600 }}>
          {result.printStatus === "queued" ? "Queued for Hybrid Print + QR Ready" : "QR Code Ready"}
        </div>
        <h3 style={{ fontFamily: serifFont, fontSize: 28, fontWeight: 500, margin: "6px 0 4px" }}>
          พร้อมให้แขกสแกนรับรูป
        </h3>
        <div style={{ fontSize: 12, color: "#6A645B", marginBottom: 14 }}>
          รหัสภาพ: <code style={{ fontWeight: 600, color: "#171512" }}>#{result.uuid}</code>
          {result.printStatus === "queued" && " • ส่งเข้าคิวพิมพ์หน้างานแล้ว"}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 14, justifyContent: "center", alignItems: "center", marginBottom: 16 }}>
          <img
            src={result.stripDataUrl}
            alt="Composed strip"
            style={{ maxHeight: 220, borderRadius: 8, border: "1px solid #E8E2D7", boxShadow: "0 10px 24px rgba(0,0,0,0.1)" }}
          />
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
          <a
            href={lineUrl}
            target="_blank"
            rel="noreferrer"
            style={{ ...btnGhost, textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
          >
            <span style={{ width: 8, height: 8, borderRadius: 99, background: "#06C755" }} />
            ส่งเข้า LINE
          </a>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <a
            href={result.albumUrl}
            target="_blank"
            rel="noreferrer"
            style={{ ...btnGhost, textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center" }}
          >
            เปิดอัลบั้มทั้งงาน
          </a>
          <button type="button" style={btnPrimary} onClick={onClose}>
            เสร็จ / จัดภาพถัดไป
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

  const [tab, setTab] = useState<"studio" | "queue" | "admin">("studio");
  const [events, setEvents] = useState<CloudEvent[]>([]);
  const [activeEventId, setActiveEventId] = useState<string>("");
  const [photos, setPhotos] = useState<CloudPhoto[]>([]);
  const [strips, setStrips] = useState<CloudStrip[]>([]);
  const [bridge, setBridge] = useState<BridgeStatus>({ online: false, state: null });
  const [queueJobs, setQueueJobs] = useState<PrintQueueRow[]>([]);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [studios, setStudios] = useState<StudioProfile[]>([]);

  // Studio composer state
  const [folderFilter, setFolderFilter] = useState<string>("all");
  const [uploadFolder, setUploadFolder] = useState<string>("Backdrop");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [templateId, setTemplateId] = useState<string>("postcard-signature");
  const [fit, setFit] = useState<"cover" | "contain">("cover");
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
    stripDataUrl: string;
    printStatus: string;
  } | null>(null);
  const [toast, setToast] = useState("");

  // Admin Event Wizard form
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

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(""), 3200);
  };

  useEffect(() => {
    document.title = "189 Wedding Studio — Cloud Studio";
    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setHealth(d))
      .catch(() => setHealth({ ok: false, dbBound: false, r2Bound: false }));
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : { authenticated: false }))
      .then((d) => {
        if (d.authenticated) setRole(d.role);
      })
      .catch(() => {})
      .finally(() => setAuthChecked(true));
  }, []);

  const loadEvents = useCallback(async () => {
    const r = await fetch("/api/events");
    if (!r.ok) return;
    const d = await r.json();
    const list: CloudEvent[] = d.events || [];
    setEvents(list);
    setActiveEventId((prev) => (prev && list.some((e) => e.id === prev) ? prev : list[0]?.id || ""));
  }, []);

  const loadEventData = useCallback(async (evtId: string) => {
    if (!evtId) {
      setPhotos([]);
      setStrips([]);
      return;
    }
    const [pr, sr] = await Promise.all([
      fetch(`/api/events/${evtId}/photos`),
      fetch(`/api/events/${evtId}/strips`),
    ]);
    if (pr.ok) {
      const pd = await pr.json();
      setPhotos(pd.photos || []);
    }
    if (sr.ok) {
      const sd = await sr.json();
      setStrips(sd.strips || []);
    }
  }, []);

  const loadBridgeAndQueue = useCallback(async () => {
    const [br, qr] = await Promise.all([fetch("/api/bridge/status"), fetch("/api/print-queue")]);
    if (br.ok) setBridge(await br.json());
    if (qr.ok) {
      const qd = await qr.json();
      setQueueJobs(qd.jobs || []);
    }
  }, []);

  const loadAdminData = useCallback(async () => {
    if (role !== "owner") return;
    const [sr, str] = await Promise.all([fetch("/api/admin/stats"), fetch("/api/admin/studios")]);
    if (sr.ok) setStats(await sr.json());
    if (str.ok) {
      const sd = await str.json();
      setStudios(sd.studios || []);
    }
  }, [role]);

  useEffect(() => {
    if (!role) return;
    void loadEvents();
    void loadBridgeAndQueue();
    if (role === "owner") void loadAdminData();
    const timer = window.setInterval(() => {
      void loadBridgeAndQueue();
    }, 8000);
    return () => window.clearInterval(timer);
  }, [role, loadEvents, loadBridgeAndQueue, loadAdminData]);

  useEffect(() => {
    if (!role || !activeEventId) return;
    void loadEventData(activeEventId);
    const ev = events.find((e) => e.id === activeEventId);
    if (ev) {
      setTemplateId(ev.templateId || "postcard-signature");
      setCustomTitle(ev.title || ev.name);
      setCustomSub(ev.subtitle || ev.dateText);
      setCustomFooter(ev.footerText || "");
      setUploadFolder(ev.folders[0] || "");
      setSelectedIds([]);
      setFolderFilter("all");
    }
  }, [role, activeEventId]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeEvent = useMemo(
    () => events.find((e) => e.id === activeEventId) || null,
    [events, activeEventId]
  );
  const template = useMemo(() => getCloudTemplate(templateId), [templateId]);

  const visiblePhotos = useMemo(
    () => (folderFilter === "all" ? photos : photos.filter((p) => p.folder === folderFilter)),
    [photos, folderFilter]
  );

  // Live lightweight preview rendered directly on Canvas whenever selection/template/filter changes
  useEffect(() => {
    if (selectedIds.length === 0) {
      setPreviewUrl("");
      return;
    }
    const chosen = selectedIds
      .map((id) => photos.find((p) => p.id === id)?.url)
      .filter((u): u is string => Boolean(u));
    if (chosen.length === 0) {
      setPreviewUrl("");
      return;
    }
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
        .then((res) => {
          if (!cancelled) setPreviewUrl(res.stripDataUrl);
        })
        .catch(() => {});
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [selectedIds, photos, template, fit, filter, lab, customTitle, customSub, customFooter, activeEvent]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginErr("");
    setLoggingIn(true);
    try {
      const r = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setLoginErr(d.error || "เข้าสู่ระบบไม่สำเร็จ");
        return;
      }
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
    setUploadingMsg(`กำลังย่อรูป 0/${files.length}...`);
    let uploaded = 0;
    try {
      for (let i = 0; i < files.length; i++) {
        setUploadingMsg(`กำลังย่อและอัปโหลด ${i + 1}/${files.length} (2400px q88)...`);
        const resized = await resizeImageForCloud(files[i], 2400, 0.88);
        const fd = new FormData();
        fd.append("file", resized.fullBlob, resized.filename);
        fd.append("thumb", resized.thumbBlob, "thumb.jpg");
        fd.append("filename", resized.filename);
        fd.append("folder", uploadFolder);
        fd.append("width", String(resized.width));
        fd.append("height", String(resized.height));
        const r = await fetch(`/api/events/${activeEventId}/photos`, { method: "POST", body: fd });
        if (!r.ok) {
          const err = await r.json().catch(() => ({}));
          notify(err.error || `อัปโหลด ${files[i].name} ไม่สำเร็จ`);
        } else {
          uploaded++;
        }
      }
      notify(`อัปโหลดสำเร็จ ${uploaded}/${files.length} รูป`);
      await loadEventData(activeEventId);
      if (role === "owner") await loadAdminData();
    } catch (err: any) {
      notify(err?.message || "เกิดข้อผิดพลาดระหว่างอัปโหลด");
    } finally {
      setUploadingMsg("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const toggleSelectPhoto = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= template.photosRequired) {
        return [...prev.slice(1), id];
      }
      return [...prev, id];
    });
  };

  const handleComposeAndUpload = async () => {
    if (!activeEvent || selectedIds.length === 0 || composing) return;
    setComposing(true);
    try {
      const chosen = selectedIds
        .map((id) => photos.find((p) => p.id === id)?.url)
        .filter((u): u is string => Boolean(u));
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
      if (!r.ok) {
        notify(d.error || "บันทึกภาพลง Cloud ไม่สำเร็จ");
        return;
      }

      setQrResult({
        uuid: d.uuid,
        guestUrl: d.guestUrl,
        albumUrl: d.albumUrl,
        stripDataUrl: composed.stripDataUrl,
        printStatus: d.printStatus,
      });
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
        folders: newZones
          .split(",")
          .map((z) => z.trim())
          .filter(Boolean),
      }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      notify(d.error || "สร้างงานไม่สำเร็จ");
      return;
    }
    setNewName("");
    notify(`สร้างงาน “${d.event.name}” แล้ว`);
    await loadEvents();
    setActiveEventId(d.event.id);
    setTab("studio");
  };

  const handleRetentionCleanup = async (dryRun: boolean) => {
    const r = await fetch(`/api/admin/retention/cleanup?dryRun=${dryRun ? "1" : "0"}`, {
      method: "POST",
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      notify(d.error || "ตรวจสอบ Retention ไม่สำเร็จ");
      return;
    }
    setCleanupReport(
      `${dryRun ? "[จำลอง Dry-Run]" : "[ลบเรียบร้อย]"} งานหมดอายุ ${d.expiredEvents} งาน • รูปต้นฉบับ ${d.photosDeleted} ใบ • สติ๊กเกอร์ ${d.stripsDeleted} ใบ • คืนพื้นที่ ${fmtMb(d.freedBytes)}`
    );
    if (!dryRun) {
      await loadEvents();
      await loadAdminData();
    }
  };

  const handleAddStudio = async (e: React.FormEvent) => {
    e.preventDefault();
    const r = await fetch("/api/admin/studios", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: stuName, domainSlug: stuSlug }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      notify(d.error || "เพิ่มสตูดิโอไม่สำเร็จ");
      return;
    }
    setStuName("");
    setStuSlug("");
    notify("เพิ่มโปรไฟล์สตูดิโอแล้ว");
    await loadAdminData();
  };

  const handleSeedDemo = async () => {
    if (seedingDemo) return;
    setSeedingDemo(true);
    try {
      const r = await fetch("/api/admin/seed-demo", { method: "POST" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        notify(d.error || "สร้างงานตัวอย่างไม่สำเร็จ");
        return;
      }
      notify(`โหลดงานตัวอย่างแล้ว (${d.photosSeeded} รูป${d.stripsImported ? ` + ${d.stripsImported} สติ๊กเกอร์` : ""})`);
      await loadEvents();
      setActiveEventId(d.eventId || "evt-demo-nonmint");
      await loadEventData(d.eventId || "evt-demo-nonmint");
      if (role === "owner") await loadAdminData();
      setTab("studio");
    } catch {
      notify("ไม่สามารถโหลดงานตัวอย่างได้");
    } finally {
      setSeedingDemo(false);
    }
  };

  // -------- Loading / Login / Setup Status Screen --------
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
          <div
            style={{
              width: 48,
              height: 48,
              margin: "0 auto 14px",
              borderRadius: 14,
              border: "1px solid rgba(158,124,68,0.4)",
              background: "#FBF8F2",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: displayFont,
              fontSize: 18,
              color: "#9E7C44",
            }}
          >
            189
          </div>
          <div style={{ fontFamily: serifFont, fontStyle: "italic", fontSize: 28, color: "#171512" }}>
            Wedding Studio
          </div>
          <div style={{ fontSize: 10.5, letterSpacing: "0.24em", textTransform: "uppercase", color: "#9E7C44", marginBottom: 18 }}>
            Cloud Web Studio • QR &amp; Hybrid
          </div>

          {missingBindings && (
            <div
              style={{
                textAlign: "left",
                background: "#F8F3E8",
                border: "1px solid #E7D9BD",
                borderRadius: 12,
                padding: "12px 14px",
                fontSize: 12,
                color: "#6C5326",
                lineHeight: 1.65,
                marginBottom: 16,
              }}
            >
              <div style={{ fontWeight: 600, marginBottom: 4 }}>รอการผูก Cloudflare ครั้งแรก (5 นาทีจบ)</div>
              <div>• D1 Database (<code>DB</code>): {health?.dbBound ? "พร้อม ✓" : "ยังไม่ผูก"}</div>
              <div>• R2 Bucket (<code>R2</code>): {health?.r2Bound ? "พร้อม ✓" : "ยังไม่ผูก"}</div>
              <div>• Secret <code>OWNER_PIN</code>: {health?.authConfigured ? "พร้อม ✓" : "ยังไม่ตั้งค่า"}</div>
              <div style={{ marginTop: 6, fontSize: 11.5 }}>
                ผูกเสร็จที่ <b>Cloudflare Dashboard → Pages → Settings</b> แล้วเปิดหน้านี้ล็อกอินใช้งานได้ทันทีโดยไม่ต้องลงโปรแกรมในเครื่อง
              </div>
            </div>
          )}

          <form onSubmit={handleLogin} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <input
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="กรอกรหัส PIN (Owner / Staff)"
              style={{
                ...inputStyle,
                textAlign: "center",
                fontSize: pin ? 18 : 14,
                letterSpacing: pin ? "0.28em" : "0.02em",
                padding: "13px 14px",
              }}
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

  // -------- Authenticated Cloud Studio Shell --------
  return (
    <div style={{ minHeight: "100vh", paddingBottom: 48 }}>
      {/* Top Bar */}
      <header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 30,
          background: "rgba(252,250,246,0.92)",
          backdropFilter: "blur(14px)",
          borderBottom: "1px solid #E8E2D7",
          padding: "10px 16px",
        }}
      >
        <div style={{ maxWidth: 1280, margin: "0 auto", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div style={{ width: 32, height: 32, borderRadius: 9, border: "1px solid rgba(158,124,68,0.45)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: displayFont, fontSize: 12, color: "#9E7C44", background: "#FBF8F2" }}>
              189
            </div>
            <div>
              <div style={{ fontFamily: serifFont, fontStyle: "italic", fontSize: 20, lineHeight: 1.05, color: "#171512" }}>
                Wedding Studio
              </div>
              <div style={{ fontSize: 10, color: "#8A8479", letterSpacing: "0.08em" }}>
                {role === "owner" ? "OWNER" : "STAFF"} • {bridge.online ? `🖨 ${bridge.state?.printerName}` : "☁ QR-Only Cloud"}
              </div>
            </div>
          </div>

          <div className="studio-header-actions" style={{ display: "flex", alignItems: "center", gap: 6, order: 2 }}>
            <a href="/manual" target="_blank" rel="noreferrer" style={{ ...btnGhost, textDecoration: "none", padding: "6px 11px", fontSize: 12 }}>
              คู่มือ
            </a>
            <button
              type="button"
              style={{ ...btnGhost, padding: "6px 11px", fontSize: 12 }}
              onClick={async () => {
                await fetch("/api/auth/logout", { method: "POST" });
                setRole(null);
              }}
            >
              ออก
            </button>
          </div>

          <div className="no-scrollbar studio-header-nav" style={{ display: "flex", gap: 6, overflowX: "auto" }}>
            {[
              ["studio", "Studio"],
              ["queue", `คิวพิมพ์${queueJobs.filter((q) => q.status === "queued").length ? ` (${queueJobs.filter((q) => q.status === "queued").length})` : ""}`],
              ...(role === "owner" ? [["admin", "จัดการงาน & ระบบ"]] : []),
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id as any)}
                style={{
                  padding: "7px 14px",
                  borderRadius: 999,
                  border: tab === id ? "1px solid #9E7C44" : "1px solid #E4DDD0",
                  background: tab === id ? "#171512" : "#FFFFFF",
                  color: tab === id ? "#FAF8F4" : "#171512",
                  fontSize: 12.5,
                  fontWeight: 500,
                  fontFamily: "inherit",
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {toast && (
        <div
          style={{
            position: "fixed",
            bottom: 20,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 70,
            background: "#171512",
            color: "#FAF8F4",
            padding: "10px 18px",
            borderRadius: 999,
            fontSize: 13,
            boxShadow: "0 14px 30px rgba(0,0,0,0.22)",
          }}
        >
          {toast}
        </div>
      )}

      <main style={{ maxWidth: 1280, margin: "0 auto", padding: "18px 16px" }}>
        {/* Empty State if no event yet */}
        {events.length === 0 && tab === "studio" ? (
          <div style={{ ...cardStyle, maxWidth: 520, margin: "40px auto", textAlign: "center", padding: 32 }}>
            <h2 style={{ fontFamily: serifFont, fontSize: 28, fontWeight: 500, margin: "0 0 8px" }}>
              ยังไม่มีงานใน Cloud Studio
            </h2>
            <p style={{ color: "#6A645B", fontSize: 13.5, lineHeight: 1.6 }}>
              {role === "owner"
                ? "ไปที่แท็บ “จัดการงาน & ระบบ” เพื่อสร้างงานแรกใน 30 วินาทีครับ"
                : "กรุณาให้ Owner สร้างงานใหม่ก่อน แล้วรีเฟรชหน้านี้ครับ"}
            </p>
            {role === "owner" && (
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10, marginTop: 18 }}>
                <button type="button" style={btnPrimary} onClick={() => setTab("admin")}>
                  + สร้างงานแรก
                </button>
                <button
                  type="button"
                  style={{ ...btnGhost, borderColor: "#9E7C44", color: "#6C5326", background: "#FBF6EC", padding: "11px 16px" }}
                  disabled={seedingDemo}
                  onClick={() => void handleSeedDemo()}
                >
                  {seedingDemo ? "กำลังโหลด 30 รูปตัวอย่าง..." : "✦ โหลดงานตัวอย่าง (NON & MINT • 30 รูป)"}
                </button>
              </div>
            )}
          </div>
        ) : null}

        {/* TAB 1: STUDIO */}
        {tab === "studio" && activeEvent && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", gap: 18, alignItems: "start" }}>
            {/* Left: Event Bar + Upload + Photo Grid */}
            <div style={{ display: "flex", flexDirection: "column", gap: 14, gridColumn: "span 1" }}>
              <div style={cardStyle}>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
                  <select
                    value={activeEventId}
                    onChange={(e) => setActiveEventId(e.target.value)}
                    style={{ ...inputStyle, flex: "1 1 200px", fontWeight: 600 }}
                  >
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.name} ({ev.stripCount || 0} สติ๊กเกอร์)
                      </option>
                    ))}
                  </select>
                  <a
                    href={`/album/${activeEvent.id}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{ ...btnGhost, textDecoration: "none", whiteSpace: "nowrap" }}
                  >
                    ดูอัลบั้มงาน ↗
                  </a>
                </div>

                {/* Upload Controls */}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                  <select
                    value={uploadFolder}
                    onChange={(e) => setUploadFolder(e.target.value)}
                    style={{ ...inputStyle, width: "auto", minWidth: 120 }}
                  >
                    <option value="">ไม่ระบุโซน</option>
                    {activeEvent.folders.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png"
                    multiple
                    style={{ display: "none" }}
                    onChange={(e) => void handleUploadFiles(e.target.files)}
                  />
                  <button
                    type="button"
                    style={{ ...btnPrimary, flex: "1 1 160px" }}
                    disabled={Boolean(uploadingMsg)}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {uploadingMsg || "↑ อัปโหลด / ถ่ายรูป (2400px)"}
                  </button>
                </div>

                {/* Zone Filter Pills */}
                <div className="no-scrollbar" style={{ display: "flex", gap: 6, overflowX: "auto", marginTop: 12 }}>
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
                        border: folderFilter === z ? "1px solid #171512" : "1px solid #E8E2D7",
                        background: folderFilter === z ? "#171512" : "#FAF8F4",
                        color: folderFilter === z ? "#FFFFFF" : "#6A645B",
                        cursor: "pointer",
                        fontFamily: "inherit",
                      }}
                    >
                      {z === "all" ? `ทั้งหมด (${photos.length})` : z}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3-Col Photo Grid */}
              <div style={cardStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>
                    คลังภาพ ({visiblePhotos.length} ใบ)
                  </div>
                  <div style={{ fontSize: 11.5, color: "#8A8479" }}>
                    แตะเลือก {selectedIds.length}/{template.photosRequired} ช่อง
                  </div>
                </div>
                {visiblePhotos.length === 0 ? (
                  <div style={{ padding: "36px 12px", textAlign: "center", color: "#8A8479", fontSize: 13 }}>
                    ยังไม่มีรูปในโซนนี้ — กดปุ่ม <b>อัปโหลด / ถ่ายรูป</b> ด้านบนได้เลย
                  </div>
                ) : (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
                    {visiblePhotos.map((p) => {
                      const slotIdx = selectedIds.indexOf(p.id);
                      const isSel = slotIdx !== -1;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => toggleSelectPhoto(p.id)}
                          style={{
                            position: "relative",
                            padding: 0,
                            border: isSel ? "2px solid #9E7C44" : "1px solid #E8E2D7",
                            borderRadius: 10,
                            overflow: "hidden",
                            aspectRatio: "4 / 3",
                            background: "#F5F2EC",
                            cursor: "pointer",
                          }}
                        >
                          <img
                            src={p.thumbUrl}
                            alt={p.filename}
                            loading="lazy"
                            style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                          />
                          {isSel && (
                            <span
                              style={{
                                position: "absolute",
                                top: 6,
                                right: 6,
                                width: 22,
                                height: 22,
                                borderRadius: 99,
                                background: "#9E7C44",
                                color: "#FFFFFF",
                                fontSize: 12,
                                fontWeight: 700,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              {slotIdx + 1}
                            </span>
                          )}
                          {(p.origin === "bridge" || p.origin === "demo") && (
                            <span
                              style={{
                                position: "absolute",
                                left: 5,
                                bottom: 5,
                                fontSize: 9,
                                background: p.origin === "demo" ? "rgba(158,124,68,0.88)" : "rgba(23,21,18,0.75)",
                                color: "#FFFFFF",
                                padding: "2px 5px",
                                borderRadius: 5,
                              }}
                            >
                              {p.origin === "demo" ? "DEMO" : "CAM"}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Recent QR Strips */}
              {strips.length > 0 && (
                <div style={cardStyle}>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>
                    สติ๊กเกอร์ &amp; QR ล่าสุด ({strips.length})
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(92px, 1fr))", gap: 8 }}>
                    {strips.slice(0, 12).map((s) => (
                      <a
                        key={s.id}
                        href={s.guestUrl}
                        target="_blank"
                        rel="noreferrer"
                        style={{ display: "block", borderRadius: 8, overflow: "hidden", border: "1px solid #E8E2D7", textDecoration: "none" }}
                      >
                        <img src={s.stripUrl} alt={s.uuid} loading="lazy" style={{ width: "100%", display: "block" }} />
                        <div style={{ fontSize: 9.5, textAlign: "center", padding: "3px 4px", color: "#6A645B", background: "#FAF8F4" }}>
                          #{s.uuid.slice(0, 6)}
                        </div>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Right: Hero Live Preview + Frame & Photo Lab Controls */}
            <div style={cardStyle}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>{template.name}</div>
                <select
                  value={templateId}
                  onChange={(e) => {
                    setTemplateId(e.target.value);
                    setSelectedIds([]);
                  }}
                  style={{ ...inputStyle, width: "auto", padding: "6px 10px", fontSize: 12 }}
                >
                  {CLOUD_TEMPLATES.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </div>

              <div
                style={{
                  background: "#F5F2EC",
                  border: "1px solid #ECE6DA",
                  borderRadius: 14,
                  padding: 16,
                  minHeight: 300,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  marginBottom: 14,
                }}
              >
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Live 300 DPI preview"
                    style={{ maxHeight: 420, maxWidth: "100%", borderRadius: 6, boxShadow: "0 16px 36px rgba(23,21,18,0.16)" }}
                  />
                ) : (
                  <div style={{ color: "#8A8479", fontSize: 13, textAlign: "center", lineHeight: 1.6 }}>
                    แตะเลือกรูปทางซ้าย {template.photosRequired} ใบ<br />
                    เพื่อดูตัวอย่างกรอบ 300 DPI สดตรงนี้
                  </div>
                )}
              </div>

              {/* Fit + Color Tone */}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                {(["cover", "contain"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setFit(m)}
                    style={{
                      ...btnGhost,
                      padding: "6px 12px",
                      fontSize: 12,
                      borderColor: fit === m ? "#9E7C44" : "#DFD7C8",
                      background: fit === m ? "#FBF6EC" : "#FFFFFF",
                    }}
                  >
                    {m === "cover" ? "เต็มกรอบ" : "เห็นครบ"}
                  </button>
                ))}
                {(["original", "warm", "bw", "fade"] as CloudPhotoFilter[]).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFilter(f)}
                    style={{
                      ...btnGhost,
                      padding: "6px 11px",
                      fontSize: 12,
                      borderColor: filter === f ? "#171512" : "#DFD7C8",
                      background: filter === f ? "#171512" : "#FFFFFF",
                      color: filter === f ? "#FAF8F4" : "#171512",
                    }}
                  >
                    {f === "original" ? "Original" : f === "warm" ? "Warm" : f === "bw" ? "B&W" : "Fade"}
                  </button>
                ))}
                <button type="button" onClick={() => setShowLab((v) => !v)} style={{ ...btnGhost, padding: "6px 11px", fontSize: 12 }}>
                  Photo Lab {showLab ? "▲" : "▼"}
                </button>
              </div>

              {showLab && (
                <div style={{ background: "#FAF8F4", border: "1px solid #ECE6DA", borderRadius: 12, padding: 12, marginBottom: 12 }}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                    {LAB_PRESETS.map((pr) => (
                      <button
                        key={pr.id}
                        type="button"
                        onClick={() => setLab(pr.lab)}
                        style={{ ...btnGhost, padding: "5px 10px", fontSize: 11.5 }}
                      >
                        {pr.label}
                      </button>
                    ))}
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
                    <label key={key} style={{ display: "grid", gridTemplateColumns: "88px 1fr 32px", alignItems: "center", gap: 8, fontSize: 12, marginBottom: 5 }}>
                      <span style={{ color: "#6A645B" }}>{label}</span>
                      <input
                        type="range"
                        min={min}
                        max={max}
                        value={lab[key]}
                        onChange={(e) => setLab((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                      />
                      <span style={{ textAlign: "right", fontFamily: "monospace", fontSize: 11 }}>{lab[key]}</span>
                    </label>
                  ))}
                </div>
              )}

              {/* Branding Text Inputs */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
                <input value={customTitle} onChange={(e) => setCustomTitle(e.target.value)} placeholder="ชื่อคู่บ่าวสาว" style={inputStyle} />
                <input value={customSub} onChange={(e) => setCustomSub(e.target.value)} placeholder="วันที่" style={inputStyle} />
                <input value={customFooter} onChange={(e) => setCustomFooter(e.target.value)} placeholder="ข้อความด้านล่าง" style={{ ...inputStyle, gridColumn: "1 / -1" }} />
              </div>

              {/* Hybrid Print Toggle */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "10px 12px",
                  borderRadius: 12,
                  background: "#FAF8F4",
                  border: "1px solid #E8E2D7",
                  marginBottom: 12,
                }}
              >
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600 }}>ส่งพิมพ์ออกเครื่องหน้างาน (Hybrid)</div>
                  <div style={{ fontSize: 11, color: bridge.online ? "#15803D" : "#8A8479" }}>
                    {bridge.online
                      ? `Online: ${bridge.state?.printerName} (${bridge.state?.paperRemaining}/${bridge.state?.paperCapacity} แผ่น)`
                      : "ยังไม่ได้เชื่อม Bridge — ปิดไว้เพื่อสร้าง QR อย่างเดียว"}
                  </div>
                </div>
                <input type="checkbox" checked={printNow} onChange={(e) => setPrintNow(e.target.checked)} style={{ width: 18, height: 18 }} />
              </div>

              {printNow && (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12, fontSize: 12.5 }}>
                  <span>จำนวนแผ่นพิมพ์</span>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <button type="button" style={btnGhost} onClick={() => setCopies((c) => Math.max(1, c - 1))}>-</button>
                    <b style={{ minWidth: 20, textAlign: "center" }}>{copies}</b>
                    <button type="button" style={btnGhost} onClick={() => setCopies((c) => Math.min(10, c + 1))}>+</button>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={selectedIds.length === 0 || composing}
                onClick={handleComposeAndUpload}
                style={{
                  ...btnPrimary,
                  width: "100%",
                  padding: 14,
                  opacity: selectedIds.length === 0 || composing ? 0.45 : 1,
                }}
              >
                {composing
                  ? "กำลังประกอบ 300 DPI & อัปโหลด R2..."
                  : printNow
                  ? `สร้าง QR + ส่งพิมพ์ (${copies} แผ่น)`
                  : "สร้าง QR เท่านั้น (ขึ้นคลาวด์ R2)"}
              </button>
            </div>
          </div>
        )}

        {/* TAB 2: HYBRID PRINT QUEUE */}
        {tab === "queue" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={cardStyle}>
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 600 }}>
                    สถานะเครื่องพิมพ์หน้างาน (Hybrid Bridge)
                  </div>
                  <div style={{ fontSize: 12.5, color: "#6A645B", marginTop: 4 }}>
                    {bridge.online
                      ? `เชื่อมต่อแล้ว (${bridge.ageSec} วิที่แล้ว) — เครื่องพิมพ์: ${bridge.state?.printerName} • กระดาษเหลือ ${bridge.state?.paperRemaining}/${bridge.state?.paperCapacity} • FTP: ${bridge.state?.ftpRunning ? `:${bridge.state?.ftpPort}` : "Off"}`
                      : "ยังไม่พบโน้ตบุ๊กหน้างานออนไลน์ — เมื่อต่อเครื่องพิมพ์ Dye-Sub ให้ใส่ CLOUD_BRIDGE_URL และ CLOUD_BRIDGE_KEY ในไฟล์ .env บนโน้ตบุ๊ก"}
                  </div>
                </div>
                <span
                  style={{
                    padding: "6px 12px",
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 600,
                    background: bridge.online ? "#DCFCE7" : "#F5F2EC",
                    color: bridge.online ? "#15803D" : "#6A645B",
                  }}
                >
                  {bridge.online ? "● Bridge Online" : "○ QR-Only Mode"}
                </span>
              </div>
            </div>

            <div style={cardStyle}>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 10 }}>
                คิวพิมพ์ทั้งหมด ({queueJobs.length})
              </div>
              {queueJobs.length === 0 ? (
                <div style={{ fontSize: 13, color: "#8A8479", padding: "24px 0", textAlign: "center" }}>
                  ยังไม่มีงานในคิวพิมพ์ — ตอนนี้ทำงานแบบ QR-Only ทั้งหมด
                </div>
              ) : (
                <div style={{ display: "grid", gap: 8 }}>
                  {queueJobs.map((j) => (
                    <div
                      key={j.id}
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        padding: "10px 12px",
                        borderRadius: 12,
                        border: "1px solid #ECE6DA",
                        background: "#FAF8F4",
                        fontSize: 12.5,
                      }}
                    >
                      <div>
                        <b>#{j.strip_uuid}</b> • {j.event_name || "Event"} • {j.copies} แผ่น
                        <div style={{ fontSize: 11, color: "#8A8479" }}>
                          โดย {j.requested_by} • {new Date(j.created_at).toLocaleString("th-TH")}
                          {j.error_msg ? ` • Error: ${j.error_msg}` : ""}
                        </div>
                      </div>
                      <span
                        style={{
                          padding: "4px 10px",
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 600,
                          background:
                            j.status === "printed"
                              ? "#DCFCE7"
                              : j.status === "failed"
                              ? "#FEE2E2"
                              : j.status === "printing"
                              ? "#FEF3C7"
                              : "#E8E2D7",
                          color:
                            j.status === "printed"
                              ? "#15803D"
                              : j.status === "failed"
                              ? "#991B1B"
                              : "#443F37",
                        }}
                      >
                        {j.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: OWNER ADMIN, RETENTION & MULTI-STUDIO */}
        {tab === "admin" && role === "owner" && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", gap: 18, alignItems: "start" }}>
            {/* Create Event */}
            <form onSubmit={handleCreateEvent} style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>สร้างงานใหม่ (30 วินาที)</div>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="ชื่องาน เช่น NON & MINT — Wedding Day" style={inputStyle} required />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input value={newDate} onChange={(e) => setNewDate(e.target.value)} placeholder="วันที่ เช่น 22.12.2026" style={inputStyle} />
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
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setNewAccent(hex)}
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 99,
                      background: hex,
                      border: newAccent === hex ? "3px solid #171512" : "1px solid #DFD7C8",
                      cursor: "pointer",
                    }}
                  />
                ))}
              </div>
              <button type="submit" style={btnPrimary}>+ สร้างงานและเริ่มอัปโหลดได้เลย</button>
              <button
                type="button"
                style={{ ...btnGhost, borderColor: "#9E7C44", color: "#6C5326", background: "#FBF6EC" }}
                disabled={seedingDemo}
                onClick={() => void handleSeedDemo()}
              >
                {seedingDemo ? "กำลังโหลดงานตัวอย่าง..." : "✦ โหลด/รีเซ็ตงานตัวอย่าง (NON & MINT • 30 รูป)"}
              </button>
            </form>

            {/* Phase 3: Storage Quota + Retention Cleanup */}
            <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>พื้นที่ Cloudflare R2 &amp; นโยบายลบอัตโนมัติ</div>
              {stats ? (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 12.5 }}>
                    <div style={{ padding: 10, borderRadius: 10, background: "#FAF8F4" }}>งานทั้งหมด: <b>{stats.eventsCount}</b></div>
                    <div style={{ padding: 10, borderRadius: 10, background: "#FAF8F4" }}>งานหมดอายุ: <b>{stats.expiredEvents}</b></div>
                    <div style={{ padding: 10, borderRadius: 10, background: "#FAF8F4" }}>รูปต้นฉบับ: <b>{stats.photosCount}</b></div>
                    <div style={{ padding: 10, borderRadius: 10, background: "#FAF8F4" }}>สติ๊กเกอร์ QR: <b>{stats.stripsCount}</b></div>
                  </div>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                      <span>พื้นที่ใช้งาน</span>
                      <b>{fmtMb(stats.usedBytes)} / 10 GB ({stats.quotaPct}%)</b>
                    </div>
                    <div style={{ height: 8, borderRadius: 99, background: "#EFE9DE", overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${Math.max(1, stats.quotaPct)}%`, background: stats.quotaPct > 80 ? "#DC2626" : "#9E7C44" }} />
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button type="button" style={btnGhost} onClick={() => void handleRetentionCleanup(true)}>
                      ตรวจจำลอง (Dry-Run)
                    </button>
                    <button
                      type="button"
                      style={{ ...btnGhost, borderColor: "#E5B4B4", color: "#991B1B" }}
                      onClick={() => {
                        if (window.confirm("ยืนยันลบไฟล์ของงานที่หมดอายุแล้วออกจาก R2?")) {
                          void handleRetentionCleanup(false);
                        }
                      }}
                    >
                      ลบงานหมดอายุจริง
                    </button>
                  </div>
                  {cleanupReport && (
                    <div style={{ fontSize: 12, background: "#F8F3E8", border: "1px solid #E7D9BD", padding: 10, borderRadius: 10, color: "#6C5326" }}>
                      {cleanupReport}
                    </div>
                  )}
                </>
              ) : (
                <div style={{ fontSize: 12.5, color: "#8A8479" }}>กำลังโหลดสถิติ...</div>
              )}
            </div>

            {/* Phase 3: Multi-Studio Profiles */}
            <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>โปรไฟล์สตูดิโอ (Multi-Studio Foundation)</div>
              <div style={{ display: "grid", gap: 6 }}>
                {studios.map((st) => (
                  <div key={st.id} style={{ padding: "9px 12px", borderRadius: 10, background: "#FAF8F4", border: "1px solid #ECE6DA", fontSize: 12.5 }}>
                    <b>{st.name}</b> <span style={{ color: "#8A8479" }}>/{st.domain_slug} • เก็บ {st.default_retention_days} วัน</span>
                  </div>
                ))}
              </div>
              <form onSubmit={handleAddStudio} style={{ display: "grid", gridTemplateColumns: "1fr 120px auto", gap: 6 }}>
                <input value={stuName} onChange={(e) => setStuName(e.target.value)} placeholder="ชื่อทีม/สตูดิโอ" style={inputStyle} required />
                <input value={stuSlug} onChange={(e) => setStuSlug(e.target.value)} placeholder="slug" style={inputStyle} required />
                <button type="submit" style={btnPrimary}>เพิ่ม</button>
              </form>
            </div>

            {/* Phase 2: Hybrid Bridge Quick Setup */}
            <div style={{ ...cardStyle, fontSize: 12.5, lineHeight: 1.65, color: "#443F37" }}>
              <div style={{ fontSize: 15, fontWeight: 600, color: "#171512", marginBottom: 6 }}>
                เชื่อมเครื่องพิมพ์หน้างาน (Hybrid Bridge)
              </div>
              เมื่อเริ่มรับงานพิมพ์ Dye-Sub ให้เติม 3 บรรทัดนี้ในไฟล์ <code>.env</code> บนโน้ตบุ๊กที่เสียบเครื่องพิมพ์:
              <pre style={{ background: "#FAF8F4", border: "1px solid #E8E2D7", borderRadius: 10, padding: 10, fontSize: 11, overflowX: "auto" }}>
{`CLOUD_BRIDGE_URL=${window.location.origin}
CLOUD_BRIDGE_KEY=<ตั้งค่าให้ตรงกับ Secret บน Cloudflare>
CLOUD_BRIDGE_EVENT_ID=${activeEventId || "<event-id>"}`}
              </pre>
              จากนั้นกด <b>START_STUDIO.bat</b> — คิวพิมพ์จากหน้าเว็บ <code>/studio</code> จะถูกดึงลงเครื่องพิมพ์หน้างานอัตโนมัติ และรูปจากกล้อง FTP จะถูกดันขึ้นหน้าเว็บนี้ทันที
            </div>
          </div>
        )}
      </main>

      {qrResult && <QrResultModal result={qrResult} onClose={() => setQrResult(null)} />}
    </div>
  );
}
