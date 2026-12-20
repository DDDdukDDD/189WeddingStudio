import React, { useState } from "react";
import type {
  EventBranding,
  PhotoFilter,
  PhotoLabSettings,
  RawPhotoRecord,
  SlotAdjustment,
  TemplateConfig,
} from "@backdrop/shared";
import { BrandingSvgOverlay, buildCombinedCssFilter } from "./LiveStripPreview";
import {
  IconCrop,
  IconLoader,
  IconMinus,
  IconPlus,
  IconPrinter,
  IconQr,
  IconX,
} from "./Icons";

interface PrintPreviewModalProps {
  engineUrl: string;
  template: TemplateConfig | null;
  slots: (string | null)[];
  adjustments: SlotAdjustment[];
  filter: PhotoFilter;
  photoLab?: PhotoLabSettings;
  branding?: EventBranding;
  photosById: Map<string, RawPhotoRecord>;
  copies: number;
  printImmediately: boolean;
  submitting: boolean;
  onChangeFilter: (f: PhotoFilter) => void;
  onChangeAllFit: (fit: "cover" | "contain") => void;
  onChangeCopies: (c: number) => void;
  onEditCropAndClose: () => void;
  onConfirmPrint: () => void;
  onClose: () => void;
}

const FILTER_OPTIONS: Array<{ id: PhotoFilter; label: string }> = [
  { id: "original", label: "Original" },
  { id: "warm", label: "Warm" },
  { id: "bw", label: "B&W" },
  { id: "fade", label: "Fade" },
];

export const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({
  engineUrl,
  template,
  slots,
  adjustments,
  filter,
  photoLab,
  branding,
  photosById,
  copies,
  printImmediately,
  submitting,
  onChangeFilter,
  onChangeAllFit,
  onChangeCopies,
  onEditCropAndClose,
  onConfirmPrint,
  onClose,
}) => {
  const [fallbackIds, setFallbackIds] = useState<Set<string>>(new Set());

  const isPostcard =
    template?.layoutMode === "postcard" || (template?.strips?.length ?? 2) <= 1;
  const isLandscape = Boolean(
    template && template.canvasWidth > template.canvasHeight
  );

  const viewWidth = template
    ? isPostcard
      ? template.canvasWidth
      : template.canvasWidth / 2
    : 600;
  const height = template ? template.canvasHeight : 1800;
  const photoSlots = template?.strips?.[0]?.photoSlots ?? [];
  const qrSlot = template?.strips?.[0]?.qrSlot;
  const textArea = template?.strips?.[0]?.textArea;
  const matteBg = textArea?.coverBg || "#FAF7F2";

  const frameSrc = template
    ? `${engineUrl}/media/templates/${encodeURIComponent(template.id)}/frame`
    : `${engineUrl}/media/frame`;

  const filledCount = slots.filter(Boolean).length;
  const allContain =
    filledCount > 0 && slots.every((s, i) => !s || adjustments[i]?.fit === "contain");

  const pctX = (val: number) => `${(val / viewWidth) * 100}%`;
  const pctY = (val: number) => `${(val / height) * 100}%`;

  const markFallback = (photoId: string) => {
    setFallbackIds((prev) => {
      const next = new Set(prev);
      next.add(photoId);
      return next;
    });
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 animate-backdrop-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full rounded-3xl bg-surface border border-line shadow-modal overflow-hidden animate-modal-in grid grid-cols-1 md:grid-cols-12 max-h-[92vh] ${
          isLandscape ? "max-w-5xl" : "max-w-4xl"
        }`}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 z-10 w-9 h-9 rounded-full bg-surface-subtle/90 hover:bg-line text-ink-muted hover:text-ink flex items-center justify-center transition"
          aria-label="ปิดหน้าต่างพรีวิว"
        >
          <IconX className="w-4 h-4" />
        </button>

        {/* Left: Full-resolution realistic preview before printing */}
        <div
          className={`bg-surface-subtle p-6 sm:p-8 flex items-center justify-center border-b md:border-b-0 md:border-r border-line overflow-auto ${
            isLandscape ? "md:col-span-8" : "md:col-span-6"
          }`}
        >
          <div
            className="relative w-full overflow-hidden rounded-[6px] shadow-strip"
            style={{
              aspectRatio: `${viewWidth} / ${height}`,
              maxWidth: isLandscape ? "620px" : isPostcard ? "390px" : "250px",
              maxHeight: "76vh",
              backgroundColor: matteBg,
            }}
          >
            {photoSlots.map((rect, idx) => {
              const photoId = slots[idx] ?? null;
              const photo = photoId ? photosById.get(photoId) : null;
              const adj = adjustments[idx] ?? {
                offsetX: 0,
                offsetY: 0,
                zoom: 1,
                fit: "cover",
              };
              const isContain = adj.fit === "contain";
              const posX = 50 + adj.offsetX * 50;
              const posY = 50 + adj.offsetY * 50;
              const src =
                photo && (fallbackIds.has(photo.id) || !photo.rawUrl)
                  ? `${engineUrl}${photo.thumbUrl}`
                  : photo
                  ? `${engineUrl}${photo.rawUrl}`
                  : "";

              return (
                <div
                  key={`pv-${idx}`}
                  style={{
                    left: pctX(rect.x),
                    top: pctY(rect.y),
                    width: pctX(rect.width),
                    height: pctY(rect.height),
                    backgroundColor: isContain ? matteBg : "#EDE8DE",
                  }}
                  className="absolute overflow-hidden"
                >
                  {photo ? (
                    <img
                      src={src}
                      alt={photo.filename}
                      onError={() => markFallback(photo.id)}
                      style={{
                        filter: buildCombinedCssFilter(filter, photoLab),
                        objectFit: isContain ? "contain" : "cover",
                        objectPosition: isContain ? "50% 50%" : `${posX}% ${posY}%`,
                        transform: isContain ? "none" : `scale(${adj.zoom})`,
                        transformOrigin: `${posX}% ${posY}%`,
                      }}
                      className="h-full w-full"
                    />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center text-xs text-[#8B8376]">
                      ช่องที่ {idx + 1} (ว่าง)
                    </div>
                  )}
                </div>
              );
            })}

            <img
              src={frameSrc}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-0 h-full max-w-none"
              style={{ width: isPostcard ? "100%" : "200%" }}
            />

            <BrandingSvgOverlay
              branding={branding}
              textArea={textArea}
              viewWidth={viewWidth}
              viewHeight={height}
            />

            {qrSlot && (
              <div
                style={{
                  left: pctX(qrSlot.x),
                  top: pctY(qrSlot.y),
                  width: pctX(qrSlot.width),
                  height: pctY(qrSlot.height),
                }}
                className="pointer-events-none absolute flex flex-col items-center justify-center rounded-[2px] border border-dashed border-[#B5A078]/80 bg-white/90 text-[#5D5342]"
              >
                <IconQr className="w-[54%] h-[54%] opacity-75" />
                <span className="text-[7px] font-semibold tracking-[0.12em] uppercase opacity-75">
                  AUTO QR
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Right: Quick inspection & live tweak controls */}
        <div
          className={`p-6 sm:p-7 flex flex-col justify-between gap-5 overflow-y-auto ${
            isLandscape ? "md:col-span-4" : "md:col-span-6"
          }`}
        >
          <div className="space-y-5">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-accent">
                Pre-Print Check
              </span>
              <h3 className="font-sans text-xl sm:text-2xl font-semibold text-ink mt-1">
                พรีวิวก่อนพิมพ์
              </h3>
              <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                {template?.name} •{" "}
                {isLandscape
                  ? "6×4 นิ้ว แนวนอน"
                  : isPostcard
                  ? "4×6 นิ้ว"
                  : "4×6 นิ้ว (2 แถบ 2×6)"}{" "}
                @ 300 DPI
                <br />
                ยังไม่สร้างคิวพิมพ์และยังไม่นับกระดาษจนกว่าจะกดยืนยัน
              </p>
            </div>

            {/* Framing toggle */}
            <div className="space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-subtle">
                การจัดวางภาพ
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChangeAllFit("cover")}
                  className={`rounded-xl py-2 text-xs font-semibold border transition ${
                    !allContain
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-surface text-ink-muted hover:text-ink"
                  }`}
                >
                  เต็มกรอบ (Fill)
                </button>
                <button
                  type="button"
                  onClick={() => onChangeAllFit("contain")}
                  className={`rounded-xl py-2 text-xs font-semibold border transition ${
                    allContain
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-surface text-ink-muted hover:text-ink"
                  }`}
                >
                  เห็นครบทั้งรูป (Fit)
                </button>
              </div>
            </div>

            {/* Filter toggle */}
            <div className="space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-subtle">
                โทนสีภาพ
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {FILTER_OPTIONS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onChangeFilter(f.id)}
                    className={`rounded-xl py-2 text-xs font-semibold border transition ${
                      filter === f.id
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Copies stepper */}
            <div className="flex items-center justify-between pt-2 border-t border-line">
              <div>
                <div className="text-xs font-medium text-ink">จำนวนแผ่น</div>
                <div className="text-[11px] text-ink-subtle tabular-nums">
                  {isPostcard
                    ? `โปสต์การ์ด ${copies} ใบ`
                    : `สติ๊กเกอร์ ${copies * 2} แถบ`}
                </div>
              </div>
              <div className="inline-flex items-center rounded-full border border-line bg-surface-subtle p-0.5">
                <button
                  type="button"
                  onClick={() => onChangeCopies(Math.max(1, copies - 1))}
                  disabled={copies <= 1}
                  className="w-7 h-7 rounded-full hover:bg-surface disabled:opacity-35 flex items-center justify-center text-ink transition"
                >
                  <IconMinus className="w-3.5 h-3.5" />
                </button>
                <span className="w-8 text-center text-sm font-semibold tabular-nums text-ink">
                  {copies}
                </span>
                <button
                  type="button"
                  onClick={() => onChangeCopies(Math.min(10, copies + 1))}
                  disabled={copies >= 10}
                  className="w-7 h-7 rounded-full hover:bg-surface disabled:opacity-35 flex items-center justify-center text-ink transition"
                >
                  <IconPlus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Fine-tune crop shortcut */}
            <button
              type="button"
              onClick={onEditCropAndClose}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface-subtle/60 hover:bg-surface-subtle py-2 px-3 text-xs font-medium text-ink transition"
            >
              <IconCrop className="w-3.5 h-3.5" />
              กลับไปเลื่อนตำแหน่ง / ซูมรายช่อง
            </button>
          </div>

          {/* Primary confirmation actions */}
          <div className="space-y-2 pt-3 border-t border-line">
            <button
              type="button"
              disabled={submitting || filledCount === 0}
              onClick={onConfirmPrint}
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-btn-primary hover:bg-btn-primary-hover disabled:opacity-40 py-3.5 px-4 text-sm font-semibold text-btn-primary-text shadow-sm transition active:scale-[0.985]"
            >
              {submitting ? (
                <>
                  <IconLoader className="w-4 h-4 animate-spin" />
                  กำลังสร้างไฟล์ &amp; ส่งพิมพ์...
                </>
              ) : printImmediately ? (
                <>
                  <IconPrinter className="w-4 h-4" />
                  ยืนยัน &amp; พิมพ์เลย
                </>
              ) : (
                <>
                  <IconQr className="w-4 h-4" />
                  ยืนยัน &amp; สร้างไฟล์ QR
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-xl text-xs font-medium text-ink-muted hover:text-ink transition"
            >
              ยกเลิกกลับไปแก้ไข
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
