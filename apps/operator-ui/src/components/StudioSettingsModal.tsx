import React, { useEffect, useState } from "react";
import type {
  AlbumAnalytics,
  AuthConfigUpdate,
  AuthStatus,
  EventProfile,
  FtpStatus,
  HealthStatus,
  LutInfo,
  PrinterDeviceInfo,
  StudioSettings,
  TemplateSummary,
} from "@backdrop/shared";
import { apiFetch } from "../lib/auth";
import {
  IconAlert,
  IconCheck,
  IconCloud,
  IconCopy,
  IconHardDrive,
  IconLock,
  IconPlus,
  IconPrinter,
  IconRefresh,
  IconTrash,
  IconWifi,
  IconX,
} from "./Icons";

interface StudioSettingsModalProps {
  engineUrl: string;
  settings: StudioSettings;
  templates: TemplateSummary[];
  luts: LutInfo[];
  events: EventProfile[];
  activeEvent: EventProfile | null;
  health: HealthStatus | null;
  authStatus: AuthStatus | null;
  onSaveAuthConfig: (patch: AuthConfigUpdate) => Promise<void>;
  onRevokeOtherSessions: () => Promise<void>;
  onLogout: () => Promise<void>;
  onSaveSettings: (patch: Partial<StudioSettings>) => Promise<void>;
  onOpenFrameBuilder: () => void;
  onDeleteTemplate: (id: string) => Promise<void>;
  onUploadLut: (file: File) => Promise<void>;
  onDeleteLut: (id: string) => Promise<void>;
  onCreateEvent: (input: { name: string; dateText: string; studioCredit: string }) => Promise<void>;
  onUpdateEvent: (id: string, patch: Partial<EventProfile>) => Promise<void>;
  onActivateEvent: (id: string) => Promise<void>;
  onUploadEventMedia: (id: string, kind: "cover" | "logo", file: File) => Promise<void>;
  onDeleteEventMedia: (id: string, kind: "cover" | "logo") => Promise<void>;
  onResetPaper: () => Promise<void>;
  onRetrySync: () => Promise<void>;
  onBackupSession: () => Promise<string>;
  onCleanupOrphans: () => Promise<string>;
  onResetSession: () => Promise<void>;
  onCopyText: (text: string) => void;
  initialTab?: "frame" | "event" | "printer" | "system";
  onClose: () => void;
}

const ACCENT_PRESETS = ["#A68449", "#1A1917", "#6E5A4F", "#4A6B5D", "#7A5268", "#3F5B78"];

export const StudioSettingsModal: React.FC<StudioSettingsModalProps> = ({
  engineUrl,
  settings,
  templates,
  luts,
  events,
  activeEvent,
  health,
  authStatus,
  onSaveAuthConfig,
  onRevokeOtherSessions,
  onLogout,
  onSaveSettings,
  onOpenFrameBuilder,
  onDeleteTemplate,
  onUploadLut,
  onDeleteLut,
  onCreateEvent,
  onUpdateEvent,
  onActivateEvent,
  onUploadEventMedia,
  onDeleteEventMedia,
  onResetPaper,
  onRetrySync,
  onBackupSession,
  onCleanupOrphans,
  onResetSession,
  onCopyText,
  initialTab = "frame",
  onClose,
}) => {
  const [tab, setTab] = useState<"frame" | "event" | "printer" | "system">(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [draft, setDraft] = useState<StudioSettings>(settings);
  const [eventDraft, setEventDraft] = useState<EventProfile | null>(activeEvent);
  const [newEventName, setNewEventName] = useState("");
  const [newZoneName, setNewZoneName] = useState("");
  const [uploadingMedia, setUploadingMedia] = useState<"cover" | "logo" | null>(null);
  const [newEventDate, setNewEventDate] = useState(
    new Date().toLocaleDateString("en-GB").replace(/\//g, " . ")
  );
  const [creatingEvent, setCreatingEvent] = useState(false);

  const [saving, setSaving] = useState(false);
  const [printers, setPrinters] = useState<PrinterDeviceInfo[]>([]);
  const [loadingPrinters, setLoadingPrinters] = useState(false);
  const [ftpStatus, setFtpStatus] = useState<FtpStatus | null>(null);
  const [analytics, setAnalytics] = useState<AlbumAnalytics | null>(null);
  const [testingPrint, setTestingPrint] = useState(false);
  const [testPrintResult, setTestPrintResult] = useState<{
    ok: boolean;
    message: string;
    jpgUrl?: string;
  } | null>(null);
  const [backupMsg, setBackupMsg] = useState<string>("");
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  const [operatorPinInput, setOperatorPinInput] = useState("");
  const [coworkPinInput, setCoworkPinInput] = useState("");
  const [sharingPinInput, setSharingPinInput] = useState("");
  const [savingAuth, setSavingAuth] = useState(false);
  const [authMsg, setAuthMsg] = useState("");

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    setEventDraft(activeEvent);
  }, [activeEvent]);

  useEffect(() => {
    if (tab === "printer") {
      setLoadingPrinters(true);
      Promise.all([
        apiFetch(`${engineUrl}/api/printers`).then((r) => r.json()),
        apiFetch(`${engineUrl}/api/ftp/status`).then((r) => r.json()),
      ])
        .then(([pr, ftp]) => {
          setPrinters(pr.printers || []);
          setFtpStatus(ftp);
        })
        .catch(() => {})
        .finally(() => setLoadingPrinters(false));
    } else if (tab === "event") {
      apiFetch(`${engineUrl}/api/analytics`)
        .then((r) => r.json())
        .then(setAnalytics)
        .catch(() => {});
    }
  }, [tab, engineUrl]);

  const handleTestPrint = async () => {
    setTestingPrint(true);
    setTestPrintResult(null);
    try {
      if (draft.printerOverride !== settings.printerOverride) {
        await onSaveSettings({ printerOverride: draft.printerOverride });
      }
      const res = await apiFetch(`${engineUrl}/api/printers/test`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "พิมพ์ทดสอบไม่สำเร็จ");
      setTestPrintResult({
        ok: true,
        message:
          data.mode === "mock"
            ? "สร้างแผ่นทดสอบ calibration_test เรียบร้อย (โหมด Mock)"
            : `ส่งแผ่นทดสอบไปที่เครื่อง ${data.printerName} แล้ว`,
        jpgUrl: `${engineUrl}${data.jpgUrl}`,
      });
    } catch (err: any) {
      setTestPrintResult({
        ok: false,
        message: err?.message || "พิมพ์ทดสอบไม่สำเร็จ",
      });
    } finally {
      setTestingPrint(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings(draft);
      if (eventDraft && activeEvent && eventDraft.id === activeEvent.id) {
        await onUpdateEvent(eventDraft.id, {
          name: eventDraft.name,
          dateText: eventDraft.dateText,
          studioCredit: eventDraft.studioCredit,
          watermarkEnabled: eventDraft.watermarkEnabled,
          themeAccent: eventDraft.themeAccent,
          pdpaEnabled: eventDraft.pdpaEnabled,
          expiresAt: eventDraft.expiresAt,
        });
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleCreateEventClick = async () => {
    if (!newEventName.trim() || creatingEvent) return;
    setCreatingEvent(true);
    try {
      await onCreateEvent({
        name: newEventName.trim(),
        dateText: newEventDate.trim(),
        studioCredit: eventDraft?.studioCredit || "189 Wedding Studio",
      });
      setNewEventName("");
    } finally {
      setCreatingEvent(false);
    }
  };

  const usedSheets = health?.totalPrintedSheets ?? 0;
  const capacity = draft.paperCapacity || health?.paperCapacity || 700;
  const remaining = Math.max(0, capacity - usedSheets);
  const pctUsed = Math.min(100, Math.round((usedSheets / Math.max(1, capacity)) * 100));

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-4 animate-backdrop-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl rounded-t-3xl sm:rounded-3xl bg-surface border border-line shadow-modal overflow-hidden animate-modal-in flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="shrink-0 px-5 sm:px-6 py-4 border-b border-line flex items-center justify-between">
          <div>
            <h2 className="font-sans text-lg sm:text-xl font-semibold text-ink leading-none">
              ตั้งค่าสตูดิโอ
            </h2>
            <p className="text-xs text-ink-muted mt-1">
              กรอบข้อความ • หลายงาน &amp; PDPA • เครื่องพิมพ์ &amp; FTP ไร้สาย • Kiosk
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-surface-subtle hover:bg-line text-ink-muted hover:text-ink flex items-center justify-center transition"
            aria-label="ปิด"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Tabs */}
        <div className="shrink-0 px-5 sm:px-6 py-3 border-b border-line flex items-center gap-2 overflow-x-auto no-scrollbar">
          {(
            [
              ["frame", "กรอบ & ข้อความ"],
              ["event", "งาน / PDPA / สถิติ"],
              ["printer", "เครื่องพิมพ์ & FTP"],
              ["system", "Cloud & Kiosk"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-xs font-medium leading-normal transition ${
                tab === key
                  ? "bg-btn-primary text-btn-primary-text shadow-sm"
                  : "text-ink-muted hover:text-ink bg-surface-subtle"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 min-h-0 space-y-5">
          {/* TAB 1: FRAME & BRANDING */}
          {tab === "frame" && (
            <>
              <div>
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="text-xs font-semibold text-ink">
                    เลือกรูปแบบกรอบ (300 DPI)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenFrameBuilder();
                    }}
                    className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent-soft px-3 py-1 text-[11px] font-semibold text-accent hover:bg-accent/20 transition"
                  >
                    <IconPlus className="w-3 h-3" />
                    สร้างกรอบจาก PNG (Canva)
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {templates.map((tpl) => {
                    const selected = draft.activeTemplateId === tpl.id;
                    const isCustom = tpl.id.startsWith("custom-");
                    return (
                      <div
                        key={tpl.id}
                        className={`relative rounded-2xl border p-3 text-left transition flex flex-col gap-2 ${
                          selected
                            ? "border-accent ring-2 ring-accent/25 bg-accent-soft/60"
                            : "border-line bg-surface hover:border-line-strong"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((d) => ({ ...d, activeTemplateId: tpl.id }))
                          }
                          className="text-left flex flex-col gap-2"
                        >
                          <div className="h-28 w-full rounded-xl bg-surface-subtle border border-line/60 flex items-center justify-center p-2 overflow-hidden relative">
                            <img
                              src={`${engineUrl}${tpl.frameUrl}`}
                              alt={tpl.name}
                              className="h-full w-auto object-contain rounded-[2px] shadow-sm"
                            />
                            {selected && (
                              <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-accent text-white flex items-center justify-center">
                                <IconCheck className="w-3 h-3" />
                              </span>
                            )}
                          </div>
                          <div>
                            <div className="text-xs font-semibold text-ink leading-tight">
                              {tpl.name}
                            </div>
                            <div className="text-[10px] text-ink-muted mt-0.5 leading-snug">
                              {tpl.description || `${tpl.photosRequired} รูป`}
                            </div>
                          </div>
                        </button>
                        {isCustom && (
                          <button
                            type="button"
                            onClick={() => void onDeleteTemplate(tpl.id)}
                            className="absolute bottom-2.5 right-2.5 text-ink-subtle hover:text-rose-600 p-1"
                            title="ลบกรอบนี้"
                          >
                            <IconTrash className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* .cube LUT Import section */}
              <div className="border-t border-line pt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-ink">
                      นำเข้าโทนสี .cube LUT (Lightroom / Premiere)
                    </div>
                    <div className="text-[11px] text-ink-muted">
                      ใช้งานร่วมกับภาพทุกใบตอนประกอบสติ๊กเกอร์อัตโนมัติ
                    </div>
                  </div>
                  <label className="cursor-pointer inline-flex items-center gap-1 rounded-full border border-line bg-surface-subtle hover:bg-line px-3 py-1.5 text-[11px] font-medium text-ink">
                    <IconPlus className="w-3 h-3" />
                    นำเข้า .cube
                    <input
                      type="file"
                      accept=".cube"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void onUploadLut(f);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, activeLutId: "" }))}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium border ${
                      !draft.activeLutId
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-surface text-ink-muted"
                    }`}
                  >
                    ไม่ใช้ LUT
                  </button>
                  {luts.map((lut) => (
                    <span
                      key={lut.id}
                      className={`inline-flex items-center gap-1.5 rounded-full pl-3 pr-1.5 py-1 text-[11px] font-medium border ${
                        draft.activeLutId === lut.id
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-surface text-ink"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setDraft((d) => ({ ...d, activeLutId: lut.id }))}
                      >
                        {lut.name} ({lut.type.toUpperCase()} {lut.size})
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteLut(lut.id)}
                        className="p-0.5 hover:text-rose-600"
                        title="ลบ LUT"
                      >
                        <IconX className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div className="border-t border-line pt-4 space-y-3">
                <button
                  type="button"
                  onClick={() =>
                    setDraft((d) => ({
                      ...d,
                      branding: {
                        ...d.branding,
                        showCustomText: !d.branding.showCustomText,
                      },
                    }))
                  }
                  className="w-full flex items-center justify-between rounded-xl border border-line bg-surface-subtle/60 px-3.5 py-2.5 text-left"
                >
                  <div>
                    <div className="text-xs font-semibold text-ink">
                      ใช้ข้อความกำหนดเองบนกรอบ (ไม่ต้องแก้ Photoshop)
                    </div>
                    <div className="text-[11px] text-ink-muted">
                      แสดงชื่อบ่าวสาว / วันที่ / ข้อความไทยท้ายเฟรมอัตโนมัติ
                    </div>
                  </div>
                  <span
                    className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                      draft.branding.showCustomText ? "bg-accent" : "bg-line-strong"
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                        draft.branding.showCustomText
                          ? "translate-x-[18px]"
                          : "translate-x-0.5"
                      }`}
                    />
                  </span>
                </button>

                {draft.branding.showCustomText && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 animate-fade-up">
                    <label className="block sm:col-span-2">
                      <span className="text-[11px] font-medium text-ink-muted">
                        ชื่อหัวเรื่อง / ชื่อบ่าวสาว
                      </span>
                      <input
                        type="text"
                        value={draft.branding.title}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            branding: { ...d.branding, title: e.target.value },
                          }))
                        }
                        placeholder="เช่น NON & MINT"
                        className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus:border-accent"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-ink-muted">
                        วันที่ / สถานที่
                      </span>
                      <input
                        type="text"
                        value={draft.branding.subtitle}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            branding: { ...d.branding, subtitle: e.target.value },
                          }))
                        }
                        placeholder="22 . 12 . 2026"
                        className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus:border-accent"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-medium text-ink-muted">
                        ข้อความท้ายกรอบ
                      </span>
                      <input
                        type="text"
                        value={draft.branding.footerText}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            branding: { ...d.branding, footerText: e.target.value },
                          }))
                        }
                        placeholder="ขอบคุณที่มาร่วมงาน"
                        className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus:border-accent"
                      />
                    </label>
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 2: MULTI-EVENT, BRANDED ALBUM, WATERMARK, PDPA & ANALYTICS */}
          {tab === "event" && (
            <div className="space-y-5">
              {/* Analytics Snapshot + Download Album ZIP */}
              {analytics && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="rounded-2xl border border-line bg-surface-subtle/60 p-3 text-center">
                      <div className="text-[10px] text-ink-subtle uppercase tracking-wider">ภาพชุด</div>
                      <div className="text-xl font-semibold text-ink tabular-nums mt-0.5">
                        {analytics.totalStrips}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-line bg-surface-subtle/60 p-3 text-center">
                      <div className="text-[10px] text-ink-subtle uppercase tracking-wider">แผ่นพิมพ์</div>
                      <div className="text-xl font-semibold text-ink tabular-nums mt-0.5">
                        {analytics.totalSheets}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-line bg-surface-subtle/60 p-3 text-center">
                      <div className="text-[10px] text-ink-subtle uppercase tracking-wider">สแกน QR</div>
                      <div className="text-xl font-semibold text-accent tabular-nums mt-0.5">
                        {analytics.totalScans}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-line bg-surface-subtle/60 p-3 text-center">
                      <div className="text-[10px] text-ink-subtle uppercase tracking-wider">ดาวน์โหลด</div>
                      <div className="text-xl font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                        {analytics.totalDownloads}
                      </div>
                    </div>
                  </div>
                  {analytics.totalStrips > 0 && activeEvent && (
                    <a
                      href={`${engineUrl}/api/album/download.zip?eventId=${activeEvent.id}`}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-surface hover:bg-surface-subtle py-2 text-xs font-semibold text-ink transition"
                    >
                      ดาวน์โหลดอัลบั้มงานนี้ทั้งหมด (.zip)
                    </a>
                  )}
                </div>
              )}

              {/* Switch / Create Event */}
              <div className="rounded-2xl border border-line bg-surface-subtle/50 p-4 space-y-3">
                <div className="text-xs font-semibold text-ink">
                  จัดการหลายงาน (Multi-Event Profiles)
                </div>
                <div className="flex flex-wrap gap-2">
                  {events.map((evt) => {
                    const isCurrent = evt.id === activeEvent?.id;
                    return (
                      <button
                        key={evt.id}
                        type="button"
                        onClick={() => onActivateEvent(evt.id)}
                        className={`rounded-full px-3 py-1.5 text-xs font-medium border transition ${
                          isCurrent
                            ? "border-accent bg-accent-soft text-accent font-semibold"
                            : "border-line bg-surface text-ink-muted hover:text-ink"
                        }`}
                      >
                        {evt.name}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="text"
                    value={newEventName}
                    onChange={(e) => setNewEventName(e.target.value)}
                    placeholder="สร้างงานใหม่ เช่น งานแต่งบอส & พลอย"
                    className="flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink focus:outline-none focus:border-accent"
                  />
                  <input
                    type="text"
                    value={newEventDate}
                    onChange={(e) => setNewEventDate(e.target.value)}
                    placeholder="วันที่"
                    className="sm:w-32 rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink focus:outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    disabled={!newEventName.trim() || creatingEvent}
                    onClick={handleCreateEventClick}
                    className="inline-flex items-center justify-center gap-1 rounded-xl bg-btn-primary text-btn-primary-text px-3.5 py-2 text-xs font-semibold disabled:opacity-40"
                  >
                    <IconPlus className="w-3.5 h-3.5" />
                    สร้างงาน
                  </button>
                </div>
              </div>

              {/* Active Event Branding / Watermark / PDPA */}
              {eventDraft && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-line pt-4">
                  <label className="block">
                    <span className="text-[11px] font-medium text-ink-muted">ชื่ออีเวนต์ (แสดงบนอัลบั้ม)</span>
                    <input
                      type="text"
                      value={eventDraft.name}
                      onChange={(e) => setEventDraft({ ...eventDraft, name: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-medium text-ink-muted">เครดิตสตูดิโอ / ลายน้ำดิจิทัล</span>
                    <input
                      type="text"
                      value={eventDraft.studioCredit}
                      onChange={(e) =>
                        setEventDraft({ ...eventDraft, studioCredit: e.target.value })
                      }
                      placeholder="เช่น Studio Name • @ig"
                      className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-medium text-ink-muted">วันหมดอายุอัลบั้ม (เว้นว่างได้)</span>
                    <input
                      type="date"
                      value={eventDraft.expiresAt ? eventDraft.expiresAt.slice(0, 10) : ""}
                      onChange={(e) =>
                        setEventDraft({
                          ...eventDraft,
                          expiresAt: e.target.value ? `${e.target.value}T23:59:59Z` : null,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink"
                    />
                  </label>
                  <div>
                    <span className="text-[11px] font-medium text-ink-muted">สีธีมหน้าอัลบั้ม (/album &amp; QR)</span>
                    <div className="flex items-center gap-2 mt-2">
                      {ACCENT_PRESETS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setEventDraft({ ...eventDraft, themeAccent: hex })}
                          className={`w-6 h-6 rounded-full border-2 transition ${
                            eventDraft.themeAccent === hex
                              ? "border-ink scale-110"
                              : "border-transparent"
                          }`}
                          style={{ backgroundColor: hex }}
                          title={hex}
                        />
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setEventDraft({
                        ...eventDraft,
                        watermarkEnabled: !eventDraft.watermarkEnabled,
                      })
                    }
                    className="sm:col-span-2 flex items-center justify-between rounded-xl border border-line bg-surface-subtle/60 px-3.5 py-2.5 text-left"
                  >
                    <div>
                      <div className="text-xs font-semibold text-ink">
                        ฝังแถบเครดิตสตูดิโอเฉพาะไฟล์โหลดมือถือ
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        ใบสติ๊กเกอร์ที่พิมพ์จริงให้แขกจะสะอาดไม่มีลายน้ำ
                      </div>
                    </div>
                    <span
                      className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                        eventDraft.watermarkEnabled ? "bg-accent" : "bg-line-strong"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                          eventDraft.watermarkEnabled ? "translate-x-[18px]" : "translate-x-0.5"
                        }`}
                      />
                    </span>
                  </button>

                  {/* Cover Banner & Studio Logo PNG */}
                  <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="rounded-xl border border-line bg-surface-subtle/50 p-3 space-y-2">
                      <div className="text-[11px] font-semibold text-ink">
                        รูปปกอัลบั้ม (Cover Banner หน้า /album)
                      </div>
                      {activeEvent?.coverUrl ? (
                        <div className="relative overflow-hidden rounded-lg border border-line aspect-[2/1] bg-black/5">
                          <img
                            src={`${engineUrl}${activeEvent.coverUrl}`}
                            alt="Event Cover"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      ) : (
                        <div className="rounded-lg border border-dashed border-line-strong py-5 text-center text-[10.5px] text-ink-subtle">
                          ยังไม่ได้เลือกรูปปก (แนวนอน 2:1)
                        </div>
                      )}
                      <div className="flex gap-2">
                        <label className="flex-1 text-center cursor-pointer rounded-lg border border-line bg-surface hover:bg-surface-subtle py-1.5 text-[11px] font-medium text-ink transition">
                          {uploadingMedia === "cover" ? "กำลังอัปโหลด..." : "อัปโหลดรูปปก"}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              if (!file || !activeEvent) return;
                              setUploadingMedia("cover");
                              try {
                                await onUploadEventMedia(activeEvent.id, "cover", file);
                              } finally {
                                setUploadingMedia(null);
                              }
                            }}
                          />
                        </label>
                        {activeEvent?.coverUrl && (
                          <button
                            type="button"
                            onClick={() => void onDeleteEventMedia(activeEvent.id, "cover")}
                            className="rounded-lg border border-rose-500/30 text-rose-600 px-2.5 text-[11px]"
                          >
                            ลบ
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="rounded-xl border border-line bg-surface-subtle/50 p-3 space-y-2">
                      <div className="text-[11px] font-semibold text-ink">
                        โลโก้สตูดิโอ (.png ลายน้ำ &amp; หน้าอัลบั้ม)
                      </div>
                      {activeEvent?.logoUrl ? (
                        <div className="rounded-lg border border-line py-4 px-3 bg-[#1A1815] flex items-center justify-center">
                          <img
                            src={`${engineUrl}${activeEvent.logoUrl}`}
                            alt="Studio Logo"
                            className="max-h-10 max-w-full object-contain"
                          />
                        </div>
                      ) : (
                        <div className="rounded-lg border border-dashed border-line-strong py-5 text-center text-[10.5px] text-ink-subtle">
                          ยังไม่ได้อัปโหลดโลโก้ (พื้นโปร่งใส)
                        </div>
                      )}
                      <div className="flex gap-2">
                        <label className="flex-1 text-center cursor-pointer rounded-lg border border-line bg-surface hover:bg-surface-subtle py-1.5 text-[11px] font-medium text-ink transition">
                          {uploadingMedia === "logo" ? "กำลังอัปโหลด..." : "อัปโหลดโลโก้"}
                          <input
                            type="file"
                            accept="image/png,image/webp,image/jpeg"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              if (!file || !activeEvent) return;
                              setUploadingMedia("logo");
                              try {
                                await onUploadEventMedia(activeEvent.id, "logo", file);
                              } finally {
                                setUploadingMedia(null);
                              }
                            }}
                          />
                        </label>
                        {activeEvent?.logoUrl && (
                          <button
                            type="button"
                            onClick={() => void onDeleteEventMedia(activeEvent.id, "logo")}
                            className="rounded-lg border border-rose-500/30 text-rose-600 px-2.5 text-[11px]"
                          >
                            ลบ
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Event Sub-folders / Zones */}
                  <div className="sm:col-span-2 rounded-xl border border-line bg-surface-subtle/50 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-ink">
                        โฟลเดอร์ย่อย / โซนในงาน (เช่น พิธีเช้า, ฉลองเย็น, Backdrop)
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(eventDraft.folders || []).length === 0 && (
                        <span className="text-[11px] text-ink-subtle">ยังไม่มีโซนย่อย</span>
                      )}
                      {(eventDraft.folders || []).map((z) => {
                        const isActive = eventDraft.activeFolder === z;
                        return (
                          <span
                            key={z}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${
                              isActive
                                ? "border-accent bg-accent-soft text-accent font-medium"
                                : "border-line bg-surface text-ink-muted"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setEventDraft({
                                  ...eventDraft,
                                  activeFolder: isActive ? "" : z,
                                })
                              }
                              title="ตั้งเป็นโซนรับภาพใหม่เริ่มต้น"
                            >
                              {z}
                              {isActive ? " • รับภาพอยู่" : ""}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEventDraft({
                                  ...eventDraft,
                                  folders: (eventDraft.folders || []).filter((x) => x !== z),
                                  activeFolder:
                                    eventDraft.activeFolder === z ? "" : eventDraft.activeFolder,
                                })
                              }
                              className="text-ink-subtle hover:text-rose-600"
                              aria-label={`ลบโซน ${z}`}
                            >
                              ×
                            </button>
                          </span>
                        );
                      })}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newZoneName}
                        onChange={(e) => setNewZoneName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && newZoneName.trim()) {
                            e.preventDefault();
                            const name = newZoneName.trim().slice(0, 40);
                            if (!(eventDraft.folders || []).includes(name)) {
                              setEventDraft({
                                ...eventDraft,
                                folders: [...(eventDraft.folders || []), name],
                              });
                            }
                            setNewZoneName("");
                          }
                        }}
                        placeholder="เพิ่มโซน เช่น พิธีเช้า"
                        className="flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const name = newZoneName.trim().slice(0, 40);
                          if (!name) return;
                          if (!(eventDraft.folders || []).includes(name)) {
                            setEventDraft({
                              ...eventDraft,
                              folders: [...(eventDraft.folders || []), name],
                            });
                          }
                          setNewZoneName("");
                        }}
                        className="rounded-lg border border-accent/40 bg-accent-soft text-accent px-3 py-1.5 text-xs font-medium"
                      >
                        + เพิ่มโซน
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setEventDraft({ ...eventDraft, pdpaEnabled: !eventDraft.pdpaEnabled })
                    }
                    className="sm:col-span-2 flex items-center justify-between rounded-xl border border-line bg-surface-subtle/60 px-3.5 py-2.5 text-left"
                  >
                    <div>
                      <div className="text-xs font-semibold text-ink">
                        แสดงข้อความแจ้งเตือน PDPA หน้าดาวน์โหลด
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        เหมาะกับงานองค์กร แบรนด์ และอีเวนต์ที่ต้องการความเป็นมืออาชีพ
                      </div>
                    </div>
                    <span
                      className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                        eventDraft.pdpaEnabled ? "bg-accent" : "bg-line-strong"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                          eventDraft.pdpaEnabled ? "translate-x-[18px]" : "translate-x-0.5"
                        }`}
                      />
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: PRINTER, CALIBRATION & CAMERA FTP HUB */}
          {tab === "printer" && (
            <div className="space-y-5">
              {/* Built-in Camera FTP Hub */}
              <div className="rounded-2xl border border-line bg-surface-subtle/60 p-4 space-y-3">
                <button
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, ftpEnabled: !d.ftpEnabled }))}
                  className="w-full flex items-center justify-between text-left"
                >
                  <div className="flex items-start gap-2.5">
                    <IconWifi className="w-4 h-4 text-accent mt-0.5 shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-ink">
                        Built-in Camera FTP Hub (รับรูปไร้สายจากกล้อง)
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        ต่อ Sony / Canon / Nikon / Fuji ส่ง JPG เข้า Watch Folder โดยไม่ต้องใช้สาย USB
                      </div>
                    </div>
                  </div>
                  <span
                    className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                      draft.ftpEnabled ? "bg-accent" : "bg-line-strong"
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                        draft.ftpEnabled ? "translate-x-[18px]" : "translate-x-0.5"
                      }`}
                    />
                  </span>
                </button>

                {draft.ftpEnabled && (
                  <div className="space-y-2.5 pt-2 border-t border-line">
                    <div className="grid grid-cols-3 gap-2">
                      <label className="block">
                        <span className="text-[10px] text-ink-muted">Port</span>
                        <input
                          type="number"
                          value={draft.ftpPort}
                          onChange={(e) =>
                            setDraft((d) => ({ ...d, ftpPort: Number(e.target.value) || 2121 }))
                          }
                          className="mt-0.5 w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-mono"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] text-ink-muted">User</span>
                        <input
                          type="text"
                          value={draft.ftpUser}
                          onChange={(e) => setDraft((d) => ({ ...d, ftpUser: e.target.value }))}
                          className="mt-0.5 w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-mono"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] text-ink-muted">Password</span>
                        <input
                          type="text"
                          value={draft.ftpPass}
                          onChange={(e) => setDraft((d) => ({ ...d, ftpPass: e.target.value }))}
                          className="mt-0.5 w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-mono"
                        />
                      </label>
                    </div>
                    <div className="flex items-center justify-between rounded-xl bg-surface border border-line px-3 py-2 text-[11px]">
                      <span className="font-mono text-ink truncate">
                        ftp://{health?.lanIp || ftpStatus?.host || "LAN-IP"}:{draft.ftpPort}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onCopyText(
                            `ftp://${health?.lanIp || ftpStatus?.host || "127.0.0.1"}:${draft.ftpPort}`
                          )
                        }
                        className="inline-flex items-center gap-1 text-accent font-medium shrink-0"
                      >
                        <IconCopy className="w-3 h-3" />
                        คัดลอก
                      </button>
                    </div>
                    <div className="text-[10px] text-ink-subtle">
                      สถานะ: {ftpStatus?.running ? "กำลังเปิดรับไฟล์" : "กดบันทึกการตั้งค่าเพื่อเริ่ม FTP"} • รับรูปแล้ว{" "}
                      {ftpStatus?.uploadsReceived ?? 0} ใบ
                    </div>
                  </div>
                )}
              </div>

              {/* Paper counter */}
              <div className="rounded-2xl border border-line bg-surface-subtle/60 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-ink">
                      ตัวนับม้วนกระดาษ 4×6
                    </div>
                    <div className="text-[11px] text-ink-muted mt-0.5 tabular-nums">
                      พิมพ์ไปแล้ว {usedSheets} แผ่น • เหลือประมาณ {remaining} แผ่น
                    </div>
                  </div>
                  {remaining <= 50 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400 px-2.5 py-0.5 text-[10px] font-semibold">
                      <IconAlert className="w-3 h-3" />
                      ใกล้หมด
                    </span>
                  )}
                </div>

                <div className="h-2.5 rounded-full bg-line overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      remaining <= 15
                        ? "bg-rose-500"
                        : remaining <= 50
                        ? "bg-amber-500"
                        : "bg-accent"
                    }`}
                    style={{ width: `${pctUsed}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="flex items-center gap-2 text-xs text-ink-muted">
                    <span>ความจุม้วน (แผ่น):</span>
                    <input
                      type="number"
                      min={10}
                      max={2000}
                      value={draft.paperCapacity}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          paperCapacity: Number(e.target.value) || 700,
                        }))
                      }
                      className="w-24 rounded-lg border border-line bg-surface px-2.5 py-1 text-xs text-ink tabular-nums"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={onResetPaper}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface hover:bg-surface-subtle px-3 py-1.5 text-xs font-medium text-ink transition"
                  >
                    <IconRefresh className="w-3.5 h-3.5" />
                    รีเซ็ตม้วนใหม่
                  </button>
                </div>
              </div>

              {/* Printer Picker */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink">เลือกเครื่องพิมพ์</span>
                  <span className="text-[11px] font-mono text-ink-muted">
                    {health?.printerName || "MOCK_PRINTER"}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, printerOverride: "mock" }))}
                  className={`w-full flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs text-left transition ${
                    draft.printerOverride === "mock" ||
                    (!draft.printerOverride && health?.printerMode === "mock")
                      ? "border-accent bg-accent-soft/60 text-ink"
                      : "border-line bg-surface hover:border-line-strong text-ink-muted"
                  }`}
                >
                  <IconPrinter className="w-4 h-4 shrink-0" />
                  <div className="flex-1 min-w-0 font-medium text-ink">
                    Mock Mode (บันทึกไฟล์อย่างเดียว)
                  </div>
                </button>

                {!loadingPrinters &&
                  printers.map((p) => {
                    const active =
                      draft.printerOverride === p.name ||
                      (!draft.printerOverride && health?.printerName === p.name);
                    return (
                      <button
                        key={p.deviceId}
                        type="button"
                        onClick={() => setDraft((d) => ({ ...d, printerOverride: p.name }))}
                        className={`w-full flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs text-left transition ${
                          active
                            ? "border-accent bg-accent-soft/60 text-ink"
                            : "border-line bg-surface hover:border-line-strong text-ink-muted"
                        }`}
                      >
                        <IconPrinter className="w-4 h-4 shrink-0" />
                        <div className="flex-1 min-w-0 font-medium text-ink truncate">
                          {p.name}
                        </div>
                        {active && (
                          <span className="w-4 h-4 rounded-full bg-accent text-white flex items-center justify-center shrink-0">
                            <IconCheck className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </button>
                    );
                  })}

                <div className="rounded-xl border border-line bg-surface-subtle/60 p-3 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="text-xs">
                    <div className="font-semibold text-ink">พิมพ์แผ่นทดสอบ (Calibration)</div>
                    <div className="text-[10px] text-ink-muted">
                      เช็กเส้นตัด 2×6, สีผิว, ภาษาไทย และ QR บนกระดาษจริง
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={testingPrint}
                    onClick={handleTestPrint}
                    className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-btn-primary text-btn-primary-text px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
                  >
                    <IconPrinter className="w-3.5 h-3.5" />
                    {testingPrint ? "กำลังสร้าง..." : "พิมพ์ทดสอบ 1 แผ่น"}
                  </button>
                </div>

                {testPrintResult && (
                  <div
                    className={`rounded-xl border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                      testPrintResult.ok
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-rose-500/30 bg-rose-500/10 text-rose-600"
                    }`}
                  >
                    <span>{testPrintResult.message}</span>
                    {testPrintResult.jpgUrl && (
                      <a
                        href={testPrintResult.jpgUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="underline font-semibold"
                      >
                        เปิดดูแผ่นทดสอบ
                      </a>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setDraft((d) => ({ ...d, autoPrintCowork: !d.autoPrintCowork }))
                  }
                  className="w-full flex items-center justify-between rounded-xl border border-line bg-surface-subtle/60 px-3.5 py-2.5 text-left"
                >
                  <div>
                    <div className="text-xs font-semibold text-ink">
                      Cowork Auto-Print (พิมพ์ทันทีจากมือถือผู้ช่วย)
                    </div>
                    <div className="text-[11px] text-ink-muted">
                      หากปิดไว้ งานจาก /cowork จะเข้าคิว “รออนุมัติ” ให้โต๊ะหลักกดพิมพ์
                    </div>
                  </div>
                  <span
                    className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                      draft.autoPrintCowork ? "bg-accent" : "bg-line-strong"
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                        draft.autoPrintCowork ? "translate-x-[18px]" : "translate-x-0.5"
                      }`}
                    />
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 4: CLOUD, BACKUP & KIOSK */}
          {tab === "system" && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-line bg-surface-subtle/60 p-4 flex items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <IconCloud className="w-5 h-5 text-ink-muted mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-ink">Cloudflare R2 Sync</div>
                    <div className="text-[11px] text-ink-muted mt-0.5">
                      {health?.cloudEnabled
                        ? `รออัปโหลด ${health.pendingUploads} • ล้มเหลว ${health.failedUploads}`
                        : "ยังไม่ได้ตั้งค่า R2 — ทำงานโหมดออฟไลน์ LAN 100%"}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!health?.cloudEnabled}
                  onClick={onRetrySync}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface hover:bg-surface-subtle disabled:opacity-40 px-3 py-1.5 text-xs font-medium text-ink transition"
                >
                  <IconRefresh className="w-3.5 h-3.5" />
                  ซิงก์ใหม่
                </button>
              </div>

              <div className="rounded-2xl border border-line bg-surface-subtle/60 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                    <IconHardDrive className="w-4 h-4 text-ink-muted" />
                    สำรองข้อมูล &amp; ล้างคิวงานปัจจุบัน
                  </div>
                  {health?.freeDiskGb !== null && health?.freeDiskGb !== undefined && (
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        health.freeDiskGb < 2 ? "text-rose-600 font-semibold" : "text-ink-muted"
                      }`}
                    >
                      ว่าง {health.freeDiskGb} GB
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const msg = await onBackupSession();
                      setBackupMsg(msg);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface hover:bg-surface-subtle px-3.5 py-2 text-xs font-medium text-ink transition"
                  >
                    <IconHardDrive className="w-3.5 h-3.5" />
                    สำรองข้อมูลตอนนี้
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const msg = await onCleanupOrphans();
                      setBackupMsg(msg);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface hover:border-accent/50 hover:bg-accent-soft/40 px-3.5 py-2 text-xs font-medium text-ink transition"
                  >
                    <IconRefresh className="w-3.5 h-3.5" />
                    ล้างไฟล์กำพร้า
                  </button>

                  {!confirmReset ? (
                    <button
                      type="button"
                      onClick={() => setConfirmReset(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-3.5 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 transition"
                    >
                      <IconTrash className="w-3.5 h-3.5" />
                      ล้างคิวงานปัจจุบัน
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs">
                      <span className="text-rose-700 dark:text-rose-300 font-medium">
                        ยืนยัน? (สำรองให้อัตโนมัติ)
                      </span>
                      <button
                        type="button"
                        disabled={resetting}
                        onClick={async () => {
                          setResetting(true);
                          try {
                            await onResetSession();
                            setConfirmReset(false);
                            onClose();
                          } finally {
                            setResetting(false);
                          }
                        }}
                        className="rounded-lg bg-rose-600 text-white px-2.5 py-1 text-[11px] font-semibold"
                      >
                        {resetting ? "..." : "เริ่มเลย"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="text-ink-muted hover:text-ink text-[11px]"
                      >
                        ยกเลิก
                      </button>
                    </div>
                  )}
                </div>

                {backupMsg && (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400 break-all">
                    {backupMsg}
                  </p>
                )}
              </div>

              {/* Security & Role-Based Login */}
              <div className="rounded-2xl border border-accent/30 bg-accent-soft/35 p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                    <IconLock className="w-4 h-4 text-accent" />
                    ระบบ Login แยกสิทธิ์ (สำหรับออนไลน์ / Tunnel / LAN)
                  </div>
                  {authStatus && (
                    <span className="text-[10.5px] rounded-full border border-line bg-surface px-2.5 py-0.5 text-ink-muted">
                      เซสชันเปิดอยู่ {authStatus.activeSessions} เครื่อง
                    </span>
                  )}
                </div>

                <p className="text-[11px] text-ink-muted leading-relaxed">
                  เมื่อเปิดผ่านลิงก์สาธารณะ (Cloudflare Tunnel) ระบบจะ<b>บังคับ Login เสมออัตโนมัติ</b> ส่วนในวง Wi-Fi เดียวกันเลือกเปิด/ปิดได้ด้านล่าง
                </p>

                <button
                  type="button"
                  disabled={!authStatus?.configured.operator && !operatorPinInput.trim()}
                  onClick={async () => {
                    if (!authStatus) return;
                    setSavingAuth(true);
                    setAuthMsg("");
                    try {
                      await onSaveAuthConfig({
                        requireLoginOnLan: !authStatus.requireLoginOnLan,
                      });
                      setAuthMsg(
                        !authStatus.requireLoginOnLan
                          ? "เปิดบังคับ Login ในวง Wi-Fi แล้ว"
                          : "ปิดบังคับ Login ในวง Wi-Fi แล้ว (Public/Tunnel ยังบังคับเสมอ)"
                      );
                    } finally {
                      setSavingAuth(false);
                    }
                  }}
                  className="w-full flex items-center justify-between rounded-xl border border-line bg-surface px-3.5 py-2.5 text-left disabled:opacity-50"
                >
                  <div>
                    <div className="text-xs font-medium text-ink">
                      บังคับ Login ในวง Wi-Fi เดียวกัน (LAN)
                    </div>
                    <div className="text-[10.5px] text-ink-subtle">
                      {authStatus?.configured.operator
                        ? "เปิดไว้เมื่ออยากให้มือถือ/iPad ทุกเครื่องใส่รหัสก่อนใช้งาน"
                        : "ตั้งรหัส Operator ด้านล่างก่อนเพื่อเปิดสวิตช์นี้"}
                    </div>
                  </div>
                  <span
                    className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                      authStatus?.requireLoginOnLan ? "bg-accent" : "bg-line-strong"
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white shadow transform transition-transform mt-0.5 ${
                        authStatus?.requireLoginOnLan ? "translate-x-[18px]" : "translate-x-0.5"
                      }`}
                    />
                  </span>
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      ["operator", "Operator (เจ้าของ)", operatorPinInput, setOperatorPinInput],
                      ["cowork", "Cowork (ผู้ช่วย)", coworkPinInput, setCoworkPinInput],
                      ["sharing", "Sharing (จุดแชร์)", sharingPinInput, setSharingPinInput],
                    ] as const
                  ).map(([rKey, label, val, setVal]) => {
                    const isSet = Boolean(authStatus?.configured[rKey]);
                    return (
                      <div key={rKey} className="rounded-xl border border-line bg-surface p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-medium text-ink truncate">{label}</span>
                          <span
                            className={`text-[9.5px] px-1.5 py-0.5 rounded-full ${
                              isSet
                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : "bg-surface-subtle text-ink-subtle"
                            }`}
                          >
                            {isSet ? "ตั้งแล้ว" : "ยังไม่ตั้ง"}
                          </span>
                        </div>
                        <input
                          type="password"
                          value={val}
                          onChange={(e) => setVal(e.target.value)}
                          placeholder={isSet ? "เว้นว่าง = ใช้รหัสเดิม" : "อย่างน้อย 4 ตัว"}
                          className="w-full rounded-lg border border-line bg-surface-subtle/50 px-2.5 py-1.5 text-xs text-ink focus:outline-none focus:border-accent"
                        />
                        {isSet && (
                          <button
                            type="button"
                            onClick={async () => {
                              setSavingAuth(true);
                              setAuthMsg("");
                              try {
                                const patch: AuthConfigUpdate =
                                  rKey === "operator"
                                    ? { operatorPin: null }
                                    : rKey === "cowork"
                                    ? { coworkPin: null }
                                    : { sharingPin: null };
                                await onSaveAuthConfig(patch);
                                setAuthMsg(`ล้างรหัส ${label} แล้ว`);
                              } finally {
                                setSavingAuth(false);
                              }
                            }}
                            className="text-[10px] text-rose-600 dark:text-rose-400 hover:underline"
                          >
                            ล้างรหัสนี้
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      savingAuth ||
                      (!operatorPinInput.trim() && !coworkPinInput.trim() && !sharingPinInput.trim())
                    }
                    onClick={async () => {
                      setSavingAuth(true);
                      setAuthMsg("");
                      try {
                        const patch: AuthConfigUpdate = {};
                        if (operatorPinInput.trim()) patch.operatorPin = operatorPinInput.trim();
                        if (coworkPinInput.trim()) patch.coworkPin = coworkPinInput.trim();
                        if (sharingPinInput.trim()) patch.sharingPin = sharingPinInput.trim();
                        await onSaveAuthConfig(patch);
                        setOperatorPinInput("");
                        setCoworkPinInput("");
                        setSharingPinInput("");
                        setAuthMsg("บันทึกรหัสเข้าใช้งานเรียบร้อย (เข้ารหัสด้วย scrypt แล้ว)");
                      } catch (err: any) {
                        setAuthMsg(err?.message || "บันทึกรหัสไม่สำเร็จ");
                      } finally {
                        setSavingAuth(false);
                      }
                    }}
                    className="rounded-xl bg-btn-primary hover:bg-btn-primary-hover disabled:opacity-40 text-btn-primary-text px-4 py-2 text-xs font-medium transition"
                  >
                    {savingAuth ? "กำลังบันทึก..." : "บันทึกรหัสเข้าใช้งาน"}
                  </button>

                  {authStatus && authStatus.activeSessions > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        await onRevokeOtherSessions();
                        setAuthMsg("ออกจากระบบอุปกรณ์อื่นทั้งหมดแล้ว");
                      }}
                      className="rounded-xl border border-line bg-surface hover:bg-surface-subtle px-3 py-2 text-xs font-medium text-ink transition"
                    >
                      เตะอุปกรณ์อื่นออก
                    </button>
                  )}

                  {authStatus?.authRequired && (
                    <button
                      type="button"
                      onClick={() => void onLogout()}
                      className="ml-auto rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 transition"
                    >
                      ออกจากระบบ
                    </button>
                  )}
                </div>

                {authMsg && (
                  <p className="text-[11px] text-accent font-medium">{authMsg}</p>
                )}
              </div>

              <div className="rounded-2xl border border-line bg-surface-subtle/60 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                  <IconLock className="w-4 h-4 text-accent" />
                  รหัส PIN ออกจากโหมด Kiosk
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={8}
                  value={draft.kioskPin}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, kioskPin: e.target.value.replace(/\D/g, "") }))
                  }
                  placeholder="เช่น 1234"
                  className="w-40 rounded-xl border border-line bg-surface px-3 py-2 text-sm font-mono text-ink tracking-widest focus:outline-none focus:border-accent"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 px-5 sm:px-6 py-4 border-t border-line bg-surface-subtle/40 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-line bg-surface hover:bg-surface-subtle px-4 py-2 text-xs font-medium text-ink transition"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="rounded-xl bg-btn-primary hover:bg-btn-primary-hover text-btn-primary-text px-5 py-2 text-xs font-semibold transition disabled:opacity-50"
          >
            {saving ? "กำลังบันทึก..." : "บันทึกการตั้งค่า"}
          </button>
        </div>
      </div>
    </div>
  );
};
