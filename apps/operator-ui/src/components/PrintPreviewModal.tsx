import React, { useState } from "react";
import type {
  EventBranding,
  PhotoFilter,
  PhotoLabSettings,
  RawPhotoRecord,
  SlotAdjustment,
  TemplateConfig,
} from "@backdrop/shared";
import { BrandingSvgOverlay, buildCombinedCssFilter, previewSrc } from "./LiveStripPreview";
import { IconQr, IconX } from "./Icons";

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
  onEditCropAndClose: () => void;
  onConfirmPrint: () => void;
  onClose: () => void;
}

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
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4 sm:p-6 animate-backdrop-in"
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
          className="absolute top-4 right-4 z-10 w-9 h-9 bg-surface-subtle/90 hover:bg-line text-ink-muted hover:text-ink flex items-center justify-center transition"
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
                  ? previewSrc(engineUrl, photo, photoLab)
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
              </div>
            )}
          </div>
        </div>

        <div className={`page p-6 sm:p-7 flex flex-col justify-center gap-4 ${isLandscape ? "md:col-span-4" : "md:col-span-6"}`}>
          <h2>ดูก่อนพิมพ์</h2>
          <p className="mute">
            {template?.name}
            {printImmediately ? ` · ${copies} แผ่น` : " · สร้าง QR อย่างเดียว"}
          </p>
          <button
            type="button"
            className="go"
            disabled={submitting || slots.every((s) => !s)}
            onClick={onConfirmPrint}
          >
            {submitting ? "กำลังสร้าง" : printImmediately ? "สร้าง QR และพิมพ์" : "สร้าง QR"}
          </button>
          <div className="links">
            <button type="button" className="txt" onClick={onEditCropAndClose}>
              เลื่อนและซูมรูป
            </button>
            <button type="button" className="txt" onClick={onClose}>
              กลับไปแก้
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
