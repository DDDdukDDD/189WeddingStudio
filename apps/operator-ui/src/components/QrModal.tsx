import React, { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { PrintJobRecord } from "@backdrop/shared";
import {
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconCopy,
  IconDownload,
  IconExternalLink,
  IconPrinter,
  IconX,
} from "./Icons";

interface QrModalProps {
  job: PrintJobRecord;
  engineUrl: string;
  mode: "operator" | "gallery";
  kioskLocked?: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onReprint: (jobId: string) => void;
  onCopyUrl: (url: string) => void;
}

const PRINT_STATUS_LABEL: Record<string, string> = {
  pending: "รอพิมพ์",
  printing: "กำลังพิมพ์",
  printed: "พิมพ์แล้ว",
  mock_printed: "บันทึกไฟล์แล้ว",
  failed: "พิมพ์ไม่สำเร็จ",
};

const CLOUD_STATUS_LABEL: Record<string, string> = {
  pending: "รอซิงก์",
  uploading: "กำลังอัปโหลด",
  uploaded: "อัปโหลดแล้ว",
  skipped: "โหมดออฟไลน์",
  failed: "อัปโหลดไม่สำเร็จ",
};

export const QrModal: React.FC<QrModalProps> = ({
  job,
  engineUrl,
  mode,
  kioskLocked = false,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  onReprint,
  onCopyUrl,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    onCopyUrl(job.guestUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 animate-backdrop-in"
    >
      {hasPrev && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPrev();
          }}
          className="hidden md:flex fixed left-5 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-surface/90 text-ink border border-line hover:bg-surface items-center justify-center shadow-card transition"
          aria-label="ภาพก่อนหน้า"
        >
          <IconChevronLeft className="w-5 h-5" />
        </button>
      )}
      {hasNext && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onNext();
          }}
          className="hidden md:flex fixed right-5 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-surface/90 text-ink border border-line hover:bg-surface items-center justify-center shadow-card transition"
          aria-label="ภาพถัดไป"
        >
          <IconChevronRight className="w-5 h-5" />
        </button>
      )}

      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-3xl rounded-3xl bg-surface border border-line shadow-modal overflow-hidden animate-modal-in grid grid-cols-1 md:grid-cols-12"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 z-10 w-9 h-9 rounded-full bg-surface-subtle/90 hover:bg-line text-ink-muted hover:text-ink flex items-center justify-center transition"
          aria-label="ปิดหน้าต่าง"
        >
          <IconX className="w-4 h-4" />
        </button>

        {/* Left: Keepsake Photo Strip */}
        <div className="md:col-span-5 bg-surface-subtle/80 p-6 sm:p-9 flex flex-col items-center justify-center border-b md:border-b-0 md:border-r border-line">
          <div className="p-2 rounded-lg bg-white/80 dark:bg-surface/70 border border-line/80 shadow-strip">
            <img
              src={`${engineUrl}${job.stripFileUrl}`}
              alt={`Photo strip ${job.uuid}`}
              className="max-h-[56vh] md:max-h-[68vh] w-auto rounded-[3px] transition-transform duration-300 ease-studio hover:scale-[1.012]"
            />
          </div>
          <span className="mt-4 text-[9.5px] uppercase tracking-[0.28em] text-ink-subtle">
            189 Wedding Studio
          </span>
        </div>

        {/* Right: QR Code & Actions */}
        <div className="md:col-span-7 p-6 sm:p-9 flex flex-col justify-center items-center text-center">
          <div className="inline-flex items-center gap-2.5 text-[10px] font-medium uppercase tracking-[0.28em] text-accent">
            <span className="h-px w-5 bg-accent/55" />
            <span>Scan to Save</span>
            <span className="h-px w-5 bg-accent/55" />
          </div>
          <h3 className="font-sans text-2xl sm:text-[25px] font-medium text-ink leading-snug mt-2.5 text-balance tracking-tight">
            {mode === "gallery" || kioskLocked
              ? "เก็บภาพความทรงจำนี้ไว้"
              : "สแกน QR Code เพื่อดาวน์โหลด"}
          </h3>
          <p className="text-[13px] font-light text-ink-muted mt-1.5 max-w-xs">
            เปิดกล้องมือถือสแกนเพื่อบันทึกรูปลงเครื่อง รองรับทั้ง iOS, Android และ LINE
          </p>

          <div className="relative mt-6 p-4 rounded-xl bg-white border border-accent/30 shadow-card">
            <span className="pointer-events-none absolute -top-1.5 -left-1.5 w-3.5 h-3.5 border-t border-l border-accent/70 rounded-tl-sm" />
            <span className="pointer-events-none absolute -top-1.5 -right-1.5 w-3.5 h-3.5 border-t border-r border-accent/70 rounded-tr-sm" />
            <span className="pointer-events-none absolute -bottom-1.5 -left-1.5 w-3.5 h-3.5 border-b border-l border-accent/70 rounded-bl-sm" />
            <span className="pointer-events-none absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 border-b border-r border-accent/70 rounded-br-sm" />
            <QRCodeSVG
              value={job.guestUrl}
              size={196}
              level="M"
              fgColor="#171512"
              bgColor="#FFFFFF"
            />
          </div>

          {!kioskLocked && (
            <div className="mt-4 w-full max-w-sm flex items-center gap-2 rounded-xl bg-surface-subtle border border-line px-3 py-2">
              <span className="text-[11px] font-mono text-ink-muted truncate flex-1 text-left">
                {job.guestUrl}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-surface border border-line hover:border-line-strong px-2.5 py-1 text-[11px] font-medium text-ink transition"
              >
                {copied ? (
                  <>
                    <IconCheck className="w-3 h-3 text-emerald-600" />
                    คัดลอกแล้ว
                  </>
                ) : (
                  <>
                    <IconCopy className="w-3 h-3" />
                    คัดลอก
                  </>
                )}
              </button>
            </div>
          )}

          {/* Status pills */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle border border-line px-2.5 py-1 text-ink-muted font-mono">
              #{job.uuid}
            </span>
            {!kioskLocked && (
              <>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle border border-line px-2.5 py-1 text-ink-muted">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      job.printStatus === "failed"
                        ? "bg-rose-500"
                        : job.printStatus === "pending" || job.printStatus === "printing"
                        ? "bg-amber-500 animate-pulse"
                        : "bg-emerald-500"
                    }`}
                  />
                  {PRINT_STATUS_LABEL[job.printStatus] || job.printStatus}
                </span>
                {mode === "operator" && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle border border-line px-2.5 py-1 text-ink-muted">
                    {CLOUD_STATUS_LABEL[job.uploadStatus] || job.uploadStatus}
                  </span>
                )}
              </>
            )}
          </div>

          {/* Actions — hide reprint in Kiosk mode so guests can't spam print */}
          {!kioskLocked && (
            <div className="mt-6 flex flex-wrap gap-2.5 w-full max-w-sm">
              <a
                href={job.guestUrl}
                target="_blank"
                rel="noreferrer"
                className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-line bg-surface hover:bg-surface-subtle text-sm font-medium text-ink transition"
              >
                <IconExternalLink className="w-4 h-4" />
                เปิดหน้าโหลด
              </a>
              <a
                href={`${engineUrl}${job.stripFileUrl}`}
                download={`189_wedding_strip_${job.uuid}.jpg`}
                className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-line bg-surface hover:bg-surface-subtle text-sm font-medium text-ink transition"
                title="ดาวน์โหลดไฟล์ strip"
              >
                <IconDownload className="w-4 h-4" />
              </a>
              {mode === "operator" && (
                <button
                  type="button"
                  onClick={() => onReprint(job.id)}
                  className="flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-btn-primary hover:bg-btn-primary-hover text-btn-primary-text text-sm font-medium transition active:scale-[0.98]"
                >
                  <IconPrinter className="w-4 h-4" />
                  พิมพ์เพิ่ม 1 แผ่น
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
