/**
 * Photo tones. The website, the on-site preview and the print file all use these same numbers,
 * so a guest gets the colours the operator saw.
 * A matrix is three rows of [r, g, b, offset] on 0..255 values.
 */
export type ToneMatrix = number[];
export const IDENTITY: ToneMatrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

export function then(first: ToneMatrix, next: ToneMatrix): ToneMatrix {
  const out: ToneMatrix = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      let v = c === 3 ? next[r * 4 + 3] : 0;
      for (let k = 0; k < 3; k++) v += next[r * 4 + k] * first[k * 4 + c];
      out.push(v);
    }
  }
  return out;
}

export const scale = (r: number, g = r, b = r): ToneMatrix => [r, 0, 0, 0, 0, g, 0, 0, 0, 0, b, 0];
export const contrast = (c: number): ToneMatrix => {
  const off = 127.5 * (1 - c);
  return [c, 0, 0, off, 0, c, 0, off, 0, 0, c, off];
};
export const saturate = (s: number): ToneMatrix => {
  const [r, g, b] = [0.213 * (1 - s), 0.715 * (1 - s), 0.072 * (1 - s)];
  return [r + s, g, b, 0, r, g + s, b, 0, r, g, b + s, 0];
};
const lift = (r: number, g: number, b: number): ToneMatrix => [1, 0, 0, r, 0, 1, 0, g, 0, 0, 1, b];
const sepia = (a: number): ToneMatrix => {
  const k = 1 - a;
  return [
    0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k, 0,
    0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k, 0,
    0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k, 0,
  ];
};
const mix = (...steps: ToneMatrix[]) => steps.reduce(then, IDENTITY);

export const TONES = [
  { id: "original", label: "ธรรมชาติ", matrix: IDENTITY },
  { id: "airy", label: "ขาวใส", matrix: mix(saturate(0.93), contrast(0.93), scale(1.06, 1.08, 1.12)) },
  { id: "warm", label: "อุ่น", matrix: mix(sepia(0.18), saturate(1.08), scale(1.03)) },
  { id: "golden", label: "แสงทอง", matrix: mix(saturate(1.12), scale(1.08, 1.01, 0.82), lift(4, 2, 0)) },
  { id: "rose", label: "ชมพูอ่อน", matrix: mix(saturate(0.9), contrast(0.95), scale(1.04, 0.985, 1.005), lift(5, 0, 3)) },
  { id: "fade", label: "ฟิล์ม", matrix: mix(saturate(0.84), contrast(0.92), scale(1.06)) },
  { id: "rich", label: "เข้มคม", matrix: mix(saturate(1.16), contrast(1.16)) },
  { id: "bw", label: "คลาสสิก", matrix: mix(saturate(0), contrast(1.08), scale(0.97)) },
] as const;
export type PhotoFilter = (typeof TONES)[number]["id"];

export const toneById = (id: string) => TONES.find((t) => t.id === id) ?? TONES[0];

/** `channels` is 4 for canvas pixels and 3 for a print file. */
export function applyMatrix(px: Uint8ClampedArray, m: ToneMatrix, channels = 4): void {
  for (let i = 0; i < px.length; i += channels) {
    const r = px[i];
    const g = px[i + 1];
    const b = px[i + 2];
    px[i] = m[0] * r + m[1] * g + m[2] * b + m[3];
    px[i + 1] = m[4] * r + m[5] * g + m[6] * b + m[7];
    px[i + 2] = m[8] * r + m[9] * g + m[10] * b + m[11];
  }
}
