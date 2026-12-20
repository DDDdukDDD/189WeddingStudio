/** Average of the square around each pixel, in time that does not depend on the radius. */
function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const pass = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let x = 0; x < Math.min(r, w); x++) sum += src[row + x];
    for (let x = 0; x < w; x++) {
      if (x + r < w) sum += src[row + x + r];
      if (x - r > 0) sum -= src[row + x - r - 1];
      pass[row + x] = sum / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1);
    }
  }
  const sums = new Float64Array(w);
  for (let y = 0; y < Math.min(r, h); y++) for (let x = 0; x < w; x++) sums[x] += pass[y * w + x];
  for (let y = 0; y < h; y++) {
    const n = Math.min(h - 1, y + r) - Math.max(0, y - r) + 1;
    for (let x = 0; x < w; x++) {
      if (y + r < h) sums[x] += pass[(y + r) * w + x];
      if (y - r > 0) sums[x] -= pass[(y - r - 1) * w + x];
      out[y * w + x] = sums[x] / n;
    }
  }
  return out;
}

/** 1 inside low..high, fading to 0 over `soft` on either side. */
const within = (v: number, low: number, high: number, soft: number) =>
  Math.max(0, Math.min(1, (v - low) / soft + 1, (high - v) / soft + 1));

/**
 * Evens out small blemishes on skin-coloured areas. Eyes, hair, lace and outlines are strong edges, so
 * they stay sharp, and some skin texture always remains. Never changes the shape of a face or its colour.
 * Works on pixels so that the website, the laptop and Safari all give the same card.
 */
export function smoothSkin(
  px: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  amount: number, // 0..100
  channels: 3 | 4 = 4
): void {
  const k = Math.max(0, Math.min(100, amount || 0)) / 100;
  const n = w * h;
  if (!k || !n) return;
  const r = Math.max(2, Math.round(Math.min(w, h) * 0.008));

  const light = new Float32Array(n);
  const square = new Float32Array(n);
  let skin: Float32Array = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += channels) {
    const R = px[p];
    const G = px[p + 1];
    const B = px[p + 2];
    const y = 0.299 * R + 0.587 * G + 0.114 * B;
    light[i] = y;
    square[i] = y * y;
    const cb = 128 + 0.564 * (B - y);
    const cr = 128 + 0.713 * (R - y);
    skin[i] = within(cb, 82, 122, 8) * within(cr, 137, 172, 6) * within(y, 45, 250, 20);
  }
  skin = boxBlur(skin, w, h, r);

  // Guided filter: flat areas take the local average, edges keep their own value.
  const mean = boxBlur(light, w, h, r);
  const meanSquare = boxBlur(square, w, h, r);
  const keep = (6 + 12 * k) ** 2;
  let a: Float32Array = new Float32Array(n);
  let b: Float32Array = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const spread = Math.max(0, meanSquare[i] - mean[i] * mean[i]);
    a[i] = spread / (spread + keep);
    b[i] = mean[i] * (1 - a[i]);
  }
  a = boxBlur(a, w, h, r);
  b = boxBlur(b, w, h, r);

  const strength = 0.8 * Math.min(1, 0.35 + k);
  for (let i = 0, p = 0; i < n; i++, p += channels) {
    const change = (a[i] * light[i] + b[i] - light[i]) * skin[i] * strength;
    if (Math.abs(change) < 0.5) continue;
    for (let c = 0; c < 3; c++) px[p + c] = Math.max(0, Math.min(255, Math.round(px[p + c] + change)));
  }
}
