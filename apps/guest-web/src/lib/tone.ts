// Colour work is done on pixels, not with canvas `ctx.filter`, because Safari ignores that property.
export type CloudPhotoFilter = "original" | "warm" | "bw" | "fade";

export interface CloudPhotoLab {
  brightness: number; // -30..30
  contrast: number; // -30..30
  warmth: number; // -30..30
  saturation: number; // -50..50
  softGlow: number; // 0..40
  skin: number; // 0..100
}

// Three rows of [r, g, b, offset].
type Matrix = number[];
const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

function then(first: Matrix, next: Matrix): Matrix {
  const out: Matrix = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      let v = c === 3 ? next[r * 4 + 3] : 0;
      for (let k = 0; k < 3; k++) v += next[r * 4 + k] * first[k * 4 + c];
      out.push(v);
    }
  }
  return out;
}

const scale = (r: number, g = r, b = r, off = 0): Matrix => [r, 0, 0, off, 0, g, 0, off, 0, 0, b, off];
const contrast = (c: number) => scale(c, c, c, 127.5 * (1 - c));
const saturate = (s: number): Matrix => {
  const [r, g, b] = [0.213 * (1 - s), 0.715 * (1 - s), 0.072 * (1 - s)];
  return [r + s, g, b, 0, r, g + s, b, 0, r, g, b + s, 0];
};
const sepia = (a: number): Matrix => {
  const k = 1 - a;
  return [
    0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k, 0,
    0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k, 0,
    0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k, 0,
  ];
};

/** Returns null when nothing needs to change. */
export function toneMatrix(filter: CloudPhotoFilter, lab: CloudPhotoLab): Matrix | null {
  const b = 1 + lab.brightness / 100;
  const c = 1 + lab.contrast / 100;
  const s = Math.max(0, 1 + lab.saturation / 100);
  const steps: Matrix[] =
    filter === "bw"
      ? [saturate(0), contrast(1.08 * c), scale(0.97 * b)]
      : filter === "warm"
      ? [sepia(0.18), saturate(1.08 * s), scale(1.03 * b), contrast(c)]
      : filter === "fade"
      ? [saturate(0.84 * s), contrast(0.92 * c), scale(1.06 * b)]
      : [scale(b), contrast(c), saturate(s)];
  if (filter !== "bw" && lab.warmth) {
    const w = lab.warmth / 100;
    steps.push(scale(1 + w * 0.4, 1 + w * 0.06, 1 - w * 0.5));
  }
  const m = steps.reduce(then, IDENTITY);
  return m.every((v, i) => Math.abs(v - IDENTITY[i]) < 1e-6) ? null : m;
}

export function applyMatrix(px: Uint8ClampedArray, m: Matrix): void {
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i];
    const g = px[i + 1];
    const b = px[i + 2];
    px[i] = m[0] * r + m[1] * g + m[2] * b + m[3];
    px[i + 1] = m[4] * r + m[5] * g + m[6] * b + m[7];
    px[i + 2] = m[8] * r + m[9] * g + m[10] * b + m[11];
  }
}
