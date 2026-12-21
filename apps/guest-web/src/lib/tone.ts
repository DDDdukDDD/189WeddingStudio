import {
  contrast,
  IDENTITY,
  saturate,
  scale,
  then,
  toneById,
  type PhotoFilter,
  type ToneMatrix,
} from "../../../../packages/shared/src/tone";

// Colour work is done on pixels, not with canvas `ctx.filter`, because Safari ignores that property.
export { applyMatrix } from "../../../../packages/shared/src/tone";
export type CloudPhotoFilter = PhotoFilter;

export interface CloudPhotoLab {
  brightness: number; // -30..30
  contrast: number; // -30..30
  warmth: number; // -30..30
  saturation: number; // -50..50
  softGlow: number; // 0..40
  skin: number; // 0..100
}

/** The chosen tone followed by the sliders. Returns null when nothing needs to change. */
export function toneMatrix(filter: CloudPhotoFilter, lab: CloudPhotoLab): ToneMatrix | null {
  const steps = [
    [...toneById(filter).matrix],
    scale(1 + lab.brightness / 100),
    contrast(1 + lab.contrast / 100),
  ];
  if (filter !== "bw") {
    const w = lab.warmth / 100;
    steps.push(saturate(Math.max(0, 1 + lab.saturation / 100)), scale(1 + w * 0.4, 1 + w * 0.06, 1 - w * 0.5));
  }
  const m = steps.reduce(then, IDENTITY);
  return m.every((v, i) => Math.abs(v - IDENTITY[i]) < 1e-6) ? null : m;
}
