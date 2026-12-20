import React, { useState } from "react";
import type { TemplateSummary } from "@backdrop/shared";
import { IconCheck, IconSparkles, IconUpload, IconX } from "./Icons";

interface NewEventWizardModalProps {
  engineUrl: string;
  templates: TemplateSummary[];
  defaultTemplateId: string;
  onCreate: (payload: {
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
  }) => Promise<void>;
  onClose: () => void;
}

const DEFAULT_ZONES = ["พิธีเช้า", "Backdrop", "ฉลองเย็น", "After-Party"];
const ACCENTS = ["#9E7C44", "#171512", "#6E5A4F", "#4A6B5D", "#7A5268", "#3F5B78"];

export const NewEventWizardModal: React.FC<NewEventWizardModalProps> = ({
  engineUrl,
  templates,
  defaultTemplateId,
  onCreate,
  onClose,
}) => {
  const [name, setName] = useState("");
  const [dateText, setDateText] = useState(
    new Date().toLocaleDateString("en-GB").replace(/\//g, " . ")
  );
  const [studioCredit, setStudioCredit] = useState("189 Wedding Studio");
  const [templateId, setTemplateId] = useState(defaultTemplateId);
  const [folders, setFolders] = useState<string[]>([...DEFAULT_ZONES]);
  const [zoneInput, setZoneInput] = useState("");
  const [brandingTitle, setBrandingTitle] = useState("");
  const [brandingFooter, setBrandingFooter] = useState("ขอบคุณที่มาร่วมยินดีในวันสำคัญของเรา");
  const [showCustomText, setShowCustomText] = useState(true);
  const [watermarkEnabled, setWatermarkEnabled] = useState(true);
  const [pdpaEnabled, setPdpaEnabled] = useState(false);
  const [themeAccent, setThemeAccent] = useState("#9E7C44");
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  const handleToggleZone = (z: string) => {
    setFolders((prev) =>
      prev.includes(z) ? prev.filter((x) => x !== z) : [...prev, z]
    );
  };

  const handleAddCustomZone = () => {
    const clean = zoneInput.trim().slice(0, 40);
    if (!clean) return;
    if (!folders.includes(clean)) setFolders((prev) => [...prev, clean]);
    setZoneInput("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        dateText: dateText.trim(),
        studioCredit: studioCredit.trim() || "189 Wedding Studio",
        templateId,
        folders,
        brandingTitle: (brandingTitle || name).trim(),
        brandingFooter: brandingFooter.trim(),
        showCustomText,
        watermarkEnabled,
        pdpaEnabled,
        themeAccent,
        coverFile,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-md flex items-end sm:items-center justify-center sm:p-4 animate-backdrop-in"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-t-3xl sm:rounded-3xl bg-surface border border-line shadow-modal overflow-hidden animate-modal-in flex flex-col max-h-[92vh]"
      >
        <div className="shrink-0 px-6 py-4 border-b border-line flex items-center justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.26em] text-accent font-medium">
              <IconSparkles className="w-3.5 h-3.5" />
              30-Second Setup
            </div>
            <h2 className="font-serif text-2xl sm:text-[26px] font-medium text-ink leading-tight mt-0.5">
              สร้างงานใหม่ (New Event Wizard)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-surface-subtle hover:bg-line text-ink-muted flex items-center justify-center"
            aria-label="ปิด"
          >
            <IconX className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto flex-1 min-h-0 space-y-5">
          {/* 1. Event Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="sm:col-span-2 block">
              <span className="text-[11px] font-medium text-ink-muted">ชื่องาน / คู่บ่าวสาว *</span>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!brandingTitle) setBrandingTitle(e.target.value);
                }}
                placeholder="เช่น NON & MINT — Wedding Day"
                className="mt-1 w-full rounded-xl border border-line bg-surface-subtle/50 px-3.5 py-2.5 text-sm text-ink focus:bg-surface focus:border-accent"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-ink-muted">วันที่จัดงาน</span>
              <input
                type="text"
                value={dateText}
                onChange={(e) => setDateText(e.target.value)}
                className="mt-1 w-full rounded-xl border border-line bg-surface-subtle/50 px-3 py-2 text-xs text-ink"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-ink-muted">เครดิตสตูดิโอ</span>
              <input
                type="text"
                value={studioCredit}
                onChange={(e) => setStudioCredit(e.target.value)}
                className="mt-1 w-full rounded-xl border border-line bg-surface-subtle/50 px-3 py-2 text-xs text-ink"
              />
            </label>
          </div>

          {/* 2. Frame Template */}
          <div>
            <span className="text-[11px] font-medium text-ink-muted block mb-2">
              กรอบเริ่มต้น (300 DPI)
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {templates.map((tpl) => {
                const selected = templateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setTemplateId(tpl.id)}
                    className={`relative rounded-xl border p-2 text-left transition ${
                      selected
                        ? "border-accent bg-accent-soft/50 ring-1 ring-accent/40"
                        : "border-line bg-surface hover:border-line-strong"
                    }`}
                  >
                    <div className="h-20 rounded-lg bg-surface-subtle flex items-center justify-center p-1.5 mb-1.5">
                      <img
                        src={`${engineUrl}${tpl.frameUrl}`}
                        alt={tpl.name}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <div className="text-[10.5px] font-medium text-ink truncate">{tpl.name}</div>
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-accent text-white flex items-center justify-center">
                        <IconCheck className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Zones */}
          <div>
            <span className="text-[11px] font-medium text-ink-muted block mb-2">
              โซน / โฟลเดอร์ย่อยในงาน
            </span>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {Array.from(new Set([...DEFAULT_ZONES, ...folders])).map((z) => {
                const on = folders.includes(z);
                return (
                  <button
                    key={z}
                    type="button"
                    onClick={() => handleToggleZone(z)}
                    className={`rounded-full border px-3 py-1 text-[11px] transition ${
                      on
                        ? "border-accent bg-accent-soft text-accent font-medium"
                        : "border-line bg-surface text-ink-muted"
                    }`}
                  >
                    {on ? "✓ " : "+ "}
                    {z}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={zoneInput}
                onChange={(e) => setZoneInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddCustomZone();
                  }
                }}
                placeholder="เพิ่มโซนเอง เช่น VIP Lounge"
                className="flex-1 rounded-xl border border-line bg-surface-subtle/50 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={handleAddCustomZone}
                className="rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink"
              >
                เพิ่ม
              </button>
            </div>
          </div>

          {/* 4. Branding & Cover Banner */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-2.5">
              <label className="block">
                <span className="text-[11px] font-medium text-ink-muted">ชื่อบนกรอบสติ๊กเกอร์</span>
                <input
                  type="text"
                  value={brandingTitle}
                  onChange={(e) => setBrandingTitle(e.target.value)}
                  placeholder="เช่น NON & MINT"
                  className="mt-1 w-full rounded-xl border border-line bg-surface-subtle/50 px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-ink-muted">ข้อความท้ายกรอบ</span>
                <input
                  type="text"
                  value={brandingFooter}
                  onChange={(e) => setBrandingFooter(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-line bg-surface-subtle/50 px-3 py-2 text-xs"
                />
              </label>
              <div className="flex items-center gap-2 pt-0.5">
                {ACCENTS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setThemeAccent(hex)}
                    className={`w-6 h-6 rounded-full border-2 transition ${
                      themeAccent === hex ? "border-ink scale-110" : "border-transparent"
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-[11px] font-medium text-ink-muted block">
                รูปปกอัลบั้ม (Hero Cover — ไม่บังคับ)
              </span>
              <label className="block cursor-pointer overflow-hidden rounded-xl border border-dashed border-line-strong bg-surface-subtle/50 hover:border-accent transition aspect-[2/1] relative">
                {coverPreview ? (
                  <img src={coverPreview} alt="" className="w-full h-full object-cover" />
                ) : (
                  <div className="h-full flex flex-col items-center justify-center gap-1 text-ink-subtle text-[11px]">
                    <IconUpload className="w-4 h-4" />
                    <span>เลือกรูปแนวนอน 2:1</span>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    e.target.value = "";
                    setCoverFile(f);
                    if (f) {
                      const reader = new FileReader();
                      reader.onload = () => setCoverPreview(String(reader.result));
                      reader.readAsDataURL(f);
                    }
                  }}
                />
              </label>
              <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-ink-muted">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showCustomText}
                    onChange={(e) => setShowCustomText(e.target.checked)}
                    className="accent-[#9E7C44]"
                  />
                  พิมพ์ชื่อบนกรอบ
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={watermarkEnabled}
                    onChange={(e) => setWatermarkEnabled(e.target.checked)}
                    className="accent-[#9E7C44]"
                  />
                  แถบเครดิตไฟล์ดิจิทัล
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pdpaEnabled}
                    onChange={(e) => setPdpaEnabled(e.target.checked)}
                    className="accent-[#9E7C44]"
                  />
                  แจ้งเตือน PDPA
                </label>
              </div>
            </div>
          </div>
        </div>

        <div className="shrink-0 px-6 py-4 border-t border-line bg-surface-subtle/40 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-line bg-surface px-4 py-2 text-xs font-medium text-ink"
          >
            ยกเลิก
          </button>
          <button
            type="submit"
            disabled={!name.trim() || submitting}
            className="rounded-xl bg-btn-primary hover:bg-btn-primary-hover disabled:opacity-40 text-btn-primary-text px-5 py-2 text-xs font-semibold transition"
          >
            {submitting ? "กำลังสร้างงาน..." : "สร้างและเริ่มงานทันที"}
          </button>
        </div>
      </form>
    </div>
  );
};
