import React, { useEffect, useState } from "react";
import {
  DEFAULT_PHOTO_LAB,
  type EventBranding,
  type PhotoFilter,
  type PhotoLabSettings,
  type RawPhotoRecord,
  type SlotAdjustment,
  type TemplateConfig,
} from "@backdrop/shared";
import {
  IconArrowDown,
  IconArrowUp,
  IconCrop,
  IconPlus,
  IconQr,
  IconX,
} from "./Icons";

export const CSS_FILTER_MAP: Record<PhotoFilter, string> = {
  original: "none",
  warm: "sepia(0.18) saturate(1.08) brightness(1.03)",
  bw: "grayscale(1) contrast(1.08) brightness(0.98)",
  fade: "contrast(0.92) brightness(1.06) saturate(0.84)",
};

export function buildCombinedCssFilter(
  filter: PhotoFilter,
  lab: PhotoLabSettings = DEFAULT_PHOTO_LAB
): string {
  const parts: string[] = [];
  if (filter !== "original") parts.push(CSS_FILTER_MAP[filter]);
  if (lab.brightness) parts.push(`brightness(${(1 + lab.brightness / 100).toFixed(2)})`);
  if (lab.contrast) parts.push(`contrast(${(1 + lab.contrast / 100).toFixed(2)})`);
  if (lab.saturation && filter !== "bw") {
    parts.push(`saturate(${Math.max(0.1, 1 + lab.saturation / 100).toFixed(2)})`);
  }
  if (lab.warmth > 0 && filter !== "bw") {
    parts.push(`sepia(${((lab.warmth / 30) * 0.22).toFixed(2)})`);
  } else if (lab.warmth < 0 && filter !== "bw") {
    parts.push(`hue-rotate(${Math.round((lab.warmth / 30) * 12)}deg)`);
  }
  return parts.length > 0 ? parts.join(" ") : "none";
}

function hasThai(str: string): boolean {
  return /[\u0E00-\u0E7F]/.test(str);
}

function fitFontSize(text: string, baseSize: number, maxWidth: number, isThai: boolean): number {
  if (!text) return baseSize;
  const visibleLen = isThai
    ? text.replace(/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g, "").length
    : text.length;
  const charFactor = isThai ? 0.56 : 0.62;
  const estimated = visibleLen * baseSize * charFactor;
  if (estimated <= maxWidth) return baseSize;
  return Math.max(16, Math.floor((baseSize * maxWidth) / estimated));
}

export function BrandingSvgOverlay(props: {
  branding?: EventBranding;
  textArea?: TemplateConfig["strips"][number]["textArea"];
  viewWidth: number;
  viewHeight: number;
}): React.ReactElement | null {
  const { branding, textArea, viewWidth, viewHeight } = props;
  if (!branding?.showCustomText || !textArea) return null;

  const { width, height: th, align = "left", coverBg = "#FAF7F2" } = textArea;
  const isLandscapeBar = width >= 1000 && th <= 210;
  const isWide = width >= 600;

  const title = branding.title || "";
  const subtitle = branding.subtitle || "";
  const footerText = branding.footerText || "";
  const maxTextW = width - 16;

  const titleBase = isLandscapeBar ? 54 : isWide ? 68 : 44;
  const subBase = isLandscapeBar ? 28 : isWide ? 36 : 25;
  const footerBase = isLandscapeBar ? 26 : isWide ? 34 : 23;

  const titleThai = hasThai(title);
  const subThai = hasThai(subtitle);
  const footerThai = hasThai(footerText);

  const titleSize = fitFontSize(title, titleBase, maxTextW, titleThai);
  const subSize = fitFontSize(subtitle, subBase, maxTextW, subThai);
  const footerSize = fitFontSize(footerText, footerBase, maxTextW, footerThai);

  const x = align === "center" ? width / 2 : 6;
  const anchor = align === "center" ? "middle" : "start";

  const titleY = isLandscapeBar ? Math.round(th * 0.36) : Math.round(th * 0.31);
  const subY = isLandscapeBar
    ? Math.round(th * 0.62)
    : Math.round(titleY + titleSize * 0.72 + 12);
  const footerY = isLandscapeBar ? Math.round(th * 0.89) : Math.round(th * 0.84);

  const serifStack = "'Cormorant Garamond', Georgia, 'Times New Roman', serif";
  const sansStack = "'IBM Plex Sans Thai', 'Leelawadee UI', 'Tahoma', Arial, sans-serif";

  return (
    <svg
      viewBox={`0 0 ${width} ${th}`}
      style={{
        left: `${(textArea.x / viewWidth) * 100}%`,
        top: `${(textArea.y / viewHeight) * 100}%`,
        width: `${(width / viewWidth) * 100}%`,
        height: `${(th / viewHeight) * 100}%`,
      }}
      className="pointer-events-none absolute"
    >
      <rect x="0" y="0" width={width} height={th} fill={coverBg} />
      <text
        x={x}
        y={titleY}
        textAnchor={anchor}
        fontFamily={titleThai ? sansStack : serifStack}
        fontSize={titleSize}
        fontWeight={700}
        fill="#1A1917"
        letterSpacing={titleThai ? 0 : 1.5}
      >
        {title}
      </text>
      <text
        x={x}
        y={subY}
        textAnchor={anchor}
        fontFamily={sansStack}
        fontSize={subSize}
        fontWeight={500}
        fill="#4F4A42"
        letterSpacing={subThai ? 0 : 2.5}
      >
        {subtitle}
      </text>
      <text
        x={x}
        y={footerY}
        textAnchor={anchor}
        fontFamily={sansStack}
        fontSize={footerSize}
        fontWeight={500}
        fill="#3E3932"
        letterSpacing={footerThai ? 0 : 2}
      >
        {footerText}
      </text>
    </svg>
  );
}

interface LiveStripPreviewProps {
  engineUrl: string;
  template: TemplateConfig | null;
  slots: (string | null)[];
  adjustments: SlotAdjustment[];
  filter: PhotoFilter;
  photoLab?: PhotoLabSettings;
  branding?: EventBranding;
  photosById: Map<string, RawPhotoRecord>;
  activeSlotIndex: number | null;
  editingCropIndex: number | null;
  onSelectSlotTarget: (index: number) => void;
  onEditCrop: (index: number | null) => void;
  onChangeAdjustment: (index: number, adj: SlotAdjustment) => void;
  onClearSlot: (index: number) => void;
  onMoveSlot: (fromIndex: number, toIndex: number) => void;
  onDropPhotoToSlot: (photoId: string, slotIndex: number) => void;
}

const DEFAULT_HALF_WIDTH = 600;
const DEFAULT_HEIGHT = 1800;
const DEFAULT_SLOTS = [
  { x: 45, y: 55, width: 510, height: 420 },
  { x: 45, y: 510, width: 510, height: 420 },
  { x: 45, y: 965, width: 510, height: 420 },
];
const DEFAULT_QR_SLOT = { x: 425, y: 1560, width: 130, height: 130 };

export const LiveStripPreview: React.FC<LiveStripPreviewProps> = ({
  engineUrl,
  template,
  slots,
  adjustments,
  filter,
  photoLab,
  branding,
  photosById,
  activeSlotIndex,
  editingCropIndex,
  onSelectSlotTarget,
  onEditCrop,
  onChangeAdjustment,
  onClearSlot,
  onMoveSlot,
  onDropPhotoToSlot,
}) => {
  const [frameFailed, setFrameFailed] = useState(false);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const isPostcard =
    template?.layoutMode === "postcard" || (template?.strips?.length ?? 2) <= 1;
  const isLandscape = Boolean(
    template && template.canvasWidth > template.canvasHeight
  );

  const viewWidth = template
    ? isPostcard
      ? template.canvasWidth
      : template.canvasWidth / 2
    : DEFAULT_HALF_WIDTH;
  const height = template ? template.canvasHeight : DEFAULT_HEIGHT;
  const photoSlots = template?.strips?.[0]?.photoSlots ?? DEFAULT_SLOTS;
  const qrSlot = template?.strips?.[0]?.qrSlot ?? DEFAULT_QR_SLOT;
  const textArea = template?.strips?.[0]?.textArea;
  const matteBg = textArea?.coverBg || "#FAF7F2";

  const frameSrc = template
    ? `${engineUrl}/media/templates/${encodeURIComponent(template.id)}/frame`
    : `${engineUrl}/media/frame`;

  useEffect(() => {
    setFrameFailed(false);
  }, [frameSrc]);

  const pctX = (val: number) => `${(val / viewWidth) * 100}%`;
  const pctY = (val: number) => `${(val / height) * 100}%`;

  const handleDragStartSlot = (e: React.DragEvent, fromIndex: number) => {
    e.dataTransfer.setData("application/x-backdrop-slot", String(fromIndex));
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    setDragOverIndex(null);

    const fromSlotRaw = e.dataTransfer.getData("application/x-backdrop-slot");
    if (fromSlotRaw !== "") {
      const fromIndex = Number(fromSlotRaw);
      if (!Number.isNaN(fromIndex) && fromIndex !== targetIndex) {
        onMoveSlot(fromIndex, targetIndex);
      }
      return;
    }

    const photoId = e.dataTransfer.getData("application/x-backdrop-photo");
    if (photoId) {
      onDropPhotoToSlot(photoId, targetIndex);
    }
  };

  const renderBrandingOverlay = () => (
    <BrandingSvgOverlay
      branding={branding}
      textArea={textArea}
      viewWidth={viewWidth}
      viewHeight={height}
    />
  );

  const editingAdj =
    editingCropIndex !== null && slots[editingCropIndex]
      ? adjustments[editingCropIndex] ?? { offsetX: 0, offsetY: 0, zoom: 1, fit: "cover" }
      : null;

  return (
    <div className="relative flex flex-col items-center gap-3 w-full">
      <div
        className={`relative w-full overflow-hidden rounded-[6px] shadow-strip select-none transition-all duration-300 ease-studio ${
          isLandscape
            ? "max-w-[490px]"
            : isPostcard
            ? "max-w-[332px]"
            : "max-w-[232px]"
        }`}
        style={{
          aspectRatio: `${viewWidth} / ${height}`,
          backgroundColor: matteBg,
        }}
      >
        {/* Photo layers behind the transparent PNG frame */}
        {photoSlots.map((rect, idx) => {
          const photoId = slots[idx] ?? null;
          const photo = photoId ? photosById.get(photoId) : null;
          const adj = adjustments[idx] ?? { offsetX: 0, offsetY: 0, zoom: 1, fit: "cover" };
          const isContain = adj.fit === "contain";
          const posX = 50 + adj.offsetX * 50;
          const posY = 50 + adj.offsetY * 50;

          return (
            <div
              key={`layer-${idx}`}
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
                  key={photo.id}
                  src={`${engineUrl}${photo.thumbUrl}`}
                  alt={photo.filename}
                  style={{
                    filter: buildCombinedCssFilter(filter, photoLab),
                    objectFit: isContain ? "contain" : "cover",
                    objectPosition: isContain ? "50% 50%" : `${posX}% ${posY}%`,
                    transform: isContain ? "none" : `scale(${adj.zoom})`,
                    transformOrigin: `${posX}% ${posY}%`,
                  }}
                  className="h-full w-full transition-transform duration-150 animate-fade-up"
                />
              ) : (
                <div className="h-full w-full flex flex-col items-center justify-center text-[#8B8376]">
                  <span className="text-[10px] font-semibold tracking-wider opacity-80">
                    0{idx + 1}
                  </span>
                </div>
              )}
            </div>
          );
        })}

        {/* Real template PNG frame overlay */}
        {!frameFailed && (
          <img
            src={frameSrc}
            alt=""
            aria-hidden="true"
            onError={() => setFrameFailed(true)}
            className="pointer-events-none absolute top-0 left-0 h-full max-w-none"
            style={{ width: isPostcard ? "100%" : "200%" }}
          />
        )}

        {/* Exact SVG branding overlay preview */}
        {renderBrandingOverlay()}

        {/* QR placeholder preview inside exact qrSlot */}
        <div
          style={{
            left: pctX(qrSlot.x),
            top: pctY(qrSlot.y),
            width: pctX(qrSlot.width),
            height: pctY(qrSlot.height),
          }}
          className="pointer-events-none absolute flex flex-col items-center justify-center rounded-[2px] border border-dashed border-[#B5A078]/80 bg-white/85 text-[#5D5342]"
        >
          <IconQr className="w-[54%] h-[54%] opacity-75" />
          <span className="text-[6px] font-semibold tracking-[0.12em] uppercase mt-[1px] opacity-70">
            AUTO
          </span>
        </div>

        {/* Interactive hit-zones floating above frame */}
        {photoSlots.map((rect, idx) => {
          const photoId = slots[idx] ?? null;
          const isTargeted = activeSlotIndex === idx;
          const isCropping = editingCropIndex === idx;
          const isDragOver = dragOverIndex === idx;
          const canMoveUp = idx > 0;
          const canMoveDown = idx < photoSlots.length - 1;

          return (
            <div
              key={`hit-${idx}`}
              style={{
                left: pctX(rect.x),
                top: pctY(rect.y),
                width: pctX(rect.width),
                height: pctY(rect.height),
              }}
              draggable={Boolean(photoId)}
              onDragStart={(e) => photoId && handleDragStartSlot(e, idx)}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (dragOverIndex !== idx) setDragOverIndex(idx);
              }}
              onDragLeave={() => {
                if (dragOverIndex === idx) setDragOverIndex(null);
              }}
              onDrop={(e) => handleDrop(e, idx)}
              onClick={() => onSelectSlotTarget(idx)}
              className={`group absolute cursor-pointer transition-all duration-200 ${
                isDragOver
                  ? "ring-2 ring-inset ring-[#A68449] bg-[#A68449]/20"
                  : isCropping
                  ? "ring-2 ring-inset ring-[#1A1917]"
                  : isTargeted
                  ? "animate-slot-pulse bg-[#A68449]/10"
                  : "hover:bg-black/[0.06]"
              }`}
              title={
                photoId
                  ? `ช่องที่ ${idx + 1} — ลากสลับ หรือกดปุ่มปรับกรอบเพื่อไม่ให้คนโดนตัด`
                  : `ช่องที่ ${idx + 1} — กดแล้วเลือกรูปด้านซ้าย หรือลากรูปมาวาง`
              }
            >
              {!photoId && (
                <div className="h-full w-full flex flex-col items-center justify-center gap-0.5 text-[#7C7366] transition-transform group-hover:scale-105">
                  <span
                    className={`w-6 h-6 rounded-full border flex items-center justify-center ${
                      isTargeted
                        ? "border-[#A68449] bg-[#A68449] text-white"
                        : "border-[#B8AD9B] bg-white/75"
                    }`}
                  >
                    <IconPlus className="w-3 h-3" />
                  </span>
                </div>
              )}

              {photoId && (
                <>
                  <span className="absolute top-1.5 left-1.5 w-4 h-4 rounded-full bg-[#1A1917]/80 text-[#FAF8F4] text-[9px] font-semibold flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    {idx + 1}
                  </span>

                  <div
                    className="absolute top-1.5 right-1.5 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => onEditCrop(isCropping ? null : idx)}
                      className={`w-5 h-5 rounded-full flex items-center justify-center backdrop-blur-sm transition ${
                        isCropping
                          ? "bg-[#A68449] text-white"
                          : "bg-[#1A1917]/80 hover:bg-[#1A1917] text-white"
                      }`}
                      title="ปรับพอดีกรอบ / ซูม / ตำแหน่ง"
                    >
                      <IconCrop className="w-2.5 h-2.5" />
                    </button>
                    {canMoveUp && (
                      <button
                        type="button"
                        onClick={() => onMoveSlot(idx, idx - 1)}
                        className="w-5 h-5 rounded-full bg-[#1A1917]/80 hover:bg-[#1A1917] text-white flex items-center justify-center backdrop-blur-sm transition"
                        title="เลื่อนขึ้น"
                      >
                        <IconArrowUp className="w-2.5 h-2.5" />
                      </button>
                    )}
                    {canMoveDown && (
                      <button
                        type="button"
                        onClick={() => onMoveSlot(idx, idx + 1)}
                        className="w-5 h-5 rounded-full bg-[#1A1917]/80 hover:bg-[#1A1917] text-white flex items-center justify-center backdrop-blur-sm transition"
                        title="เลื่อนลง"
                      >
                        <IconArrowDown className="w-2.5 h-2.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onClearSlot(idx)}
                      className="w-5 h-5 rounded-full bg-[#991B1B]/85 hover:bg-[#991B1B] text-white flex items-center justify-center backdrop-blur-sm transition"
                      title="นำรูปออก"
                    >
                      <IconX className="w-2.5 h-2.5" />
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* Inline crop / fit / pan-zoom controls */}
      {editingCropIndex !== null && editingAdj && (
        <div className="w-full rounded-2xl border border-line bg-surface-subtle/80 p-3 space-y-2.5 animate-fade-up">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-ink">
              จัดภาพช่องที่ {editingCropIndex + 1}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onChangeAdjustment(editingCropIndex, {
                    offsetX: 0,
                    offsetY: 0,
                    zoom: 1,
                    fit: "cover",
                  })
                }
                className="text-ink-muted hover:text-ink underline"
              >
                รีเซ็ต
              </button>
              <button
                type="button"
                onClick={() => onEditCrop(null)}
                className="text-accent font-semibold"
              >
                เสร็จ
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() =>
                onChangeAdjustment(editingCropIndex, {
                  ...editingAdj,
                  fit: "cover",
                })
              }
              className={`rounded-lg py-1.5 text-[11px] font-medium border transition ${
                editingAdj.fit !== "contain"
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-surface text-ink-muted hover:text-ink"
              }`}
            >
              เติมเต็มกรอบ (Fill)
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeAdjustment(editingCropIndex, {
                  ...editingAdj,
                  fit: "contain",
                  offsetX: 0,
                  offsetY: 0,
                  zoom: 1,
                })
              }
              className={`rounded-lg py-1.5 text-[11px] font-medium border transition ${
                editingAdj.fit === "contain"
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-surface text-ink-muted hover:text-ink"
              }`}
            >
              เห็นครบทั้งรูป (Fit)
            </button>
          </div>

          {editingAdj.fit !== "contain" && (
            <>
              <label className="flex items-center gap-2 text-[10px] text-ink-muted">
                <span className="w-12 shrink-0">Zoom</span>
                <input
                  type="range"
                  min="1"
                  max="2.2"
                  step="0.05"
                  value={editingAdj.zoom}
                  onChange={(e) =>
                    onChangeAdjustment(editingCropIndex, {
                      ...editingAdj,
                      zoom: Number(e.target.value),
                    })
                  }
                  className="flex-1 accent-[#A68449]"
                />
                <span className="w-8 text-right tabular-nums">{editingAdj.zoom.toFixed(1)}×</span>
              </label>

              <label className="flex items-center gap-2 text-[10px] text-ink-muted">
                <span className="w-12 shrink-0">ซ้าย-ขวา</span>
                <input
                  type="range"
                  min="-1"
                  max="1"
                  step="0.05"
                  value={editingAdj.offsetX}
                  onChange={(e) =>
                    onChangeAdjustment(editingCropIndex, {
                      ...editingAdj,
                      offsetX: Number(e.target.value),
                    })
                  }
                  className="flex-1 accent-[#A68449]"
                />
              </label>

              <label className="flex items-center gap-2 text-[10px] text-ink-muted">
                <span className="w-12 shrink-0">บน-ล่าง</span>
                <input
                  type="range"
                  min="-1"
                  max="1"
                  step="0.05"
                  value={editingAdj.offsetY}
                  onChange={(e) =>
                    onChangeAdjustment(editingCropIndex, {
                      ...editingAdj,
                      offsetY: Number(e.target.value),
                    })
                  }
                  className="flex-1 accent-[#A68449]"
                />
              </label>
            </>
          )}
        </div>
      )}
    </div>
  );
};
