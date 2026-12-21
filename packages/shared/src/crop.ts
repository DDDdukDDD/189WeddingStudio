export interface SlotAdjustment {
  offsetX: number; // -1 (left) .. 1 (right)
  offsetY: number; // -1 (top) .. 1 (bottom)
  zoom: number; // 1 .. 2.5
  fit?: "cover" | "contain";
}

/** People stand near the top of upright photos, so a photo too tall for its slot loses its bottom, not heads. */
export const DEFAULT_CROP: SlotAdjustment = { offsetX: 0, offsetY: -0.8, zoom: 1, fit: "cover" };

/** Where the whole photo is drawn so that the slot shows the chosen part of it. */
export function placePhoto(srcW: number, srcH: number, width: number, height: number, at: SlotAdjustment) {
  const contain = at.fit === "contain";
  const scale = contain
    ? Math.min(width / srcW, height / srcH)
    : Math.max(width / srcW, height / srcH) * Math.max(1, at.zoom);
  const w = srcW * scale;
  const h = srcH * scale;
  return {
    x: ((width - w) * (contain ? 1 : 1 + at.offsetX)) / 2,
    y: ((height - h) * (contain ? 1 : 1 + at.offsetY)) / 2,
    width: w,
    height: h,
  };
}
