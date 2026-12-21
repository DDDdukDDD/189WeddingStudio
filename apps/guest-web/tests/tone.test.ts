import assert from "node:assert/strict";
import { test } from "node:test";
import { applyMatrix, toneMatrix, type CloudPhotoLab } from "../src/lib/tone.ts";
import { zip } from "../src/lib/zip.ts";
import { DEFAULT_CROP, placePhoto } from "../../../packages/shared/src/crop.ts";
import { TONES } from "../../../packages/shared/src/tone.ts";
import { smoothSkin } from "../../../packages/shared/src/skin.ts";

const none: CloudPhotoLab = { brightness: 0, contrast: 0, warmth: 0, saturation: 0, softGlow: 0, skin: 0 };
const run = (rgb: number[], ...args: Parameters<typeof toneMatrix>) => {
  const px = new Uint8ClampedArray([...rgb, 255]);
  applyMatrix(px, toneMatrix(...args)!);
  return [...px];
};

test("the natural tone leaves photos untouched", () => assert.equal(toneMatrix("original", none), null));
test("black and white removes all colour and keeps opacity", () => {
  const [r, g, b, a] = run([200, 90, 40], "bw", none);
  assert.ok(r === g && g === b);
  assert.equal(a, 255);
});
test("every tone is different, and keeps skin looking like skin", () => {
  const skin = TONES.map((t) => run([205, 160, 138], t.id, { ...none, contrast: 0.0002 }).slice(0, 3));
  assert.equal(new Set(skin.map(String)).size, TONES.length);
  for (const [i, [r, g, b]] of skin.entries()) {
    if (TONES[i].id === "bw") continue;
    assert.ok(r > g && g > b - 8, `${TONES[i].id} gave ${[r, g, b]}`);
    assert.ok(r - b < 125 && r < 250, `${TONES[i].id} gave ${[r, g, b]}`);
  }
});
test("warmth moves skin towards red, coolness towards blue", () => {
  const warm = run([180, 150, 130], "original", { ...none, warmth: 20 });
  const cool = run([180, 150, 130], "original", { ...none, warmth: -20 });
  assert.ok(warm[0] > 180 && warm[2] < 130);
  assert.ok(cool[0] < 180 && cool[2] > 130);
});

test("skin smoothing calms blemishes but keeps edges, other colours, and the overall shade", () => {
  const w = 200;
  const h = 200;
  const px = new Uint8ClampedArray(w * h * 4);
  const noise = (i: number) => ((i * 7919) % 13) - 6;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const base = x < 90 ? [205, 160, 138] : x < 110 ? [40, 28, 24] : [70, 110, 190]; // skin, hair, blue suit
      for (let c = 0; c < 3; c++) px[i * 4 + c] = base[c] + noise(i);
      px[i * 4 + 3] = 255;
    }
  const before = px.slice();
  const stats = (d: Uint8ClampedArray, x0: number, x1: number) => {
    const v: number[] = [];
    for (let y = 20; y < 180; y++) for (let x = x0; x < x1; x++) v.push(d[(y * w + x) * 4]);
    const mean = v.reduce((a, b) => a + b) / v.length;
    return { mean, spread: Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length) };
  };
  smoothSkin(px, w, h, 60);
  assert.ok(stats(px, 20, 75).spread < stats(before, 20, 75).spread * 0.6);
  assert.ok(Math.abs(stats(px, 20, 75).mean - stats(before, 20, 75).mean) < 1);
  assert.ok(stats(px, 20, 75).spread > 0.5, "some texture must remain");
  assert.deepEqual(stats(px, 130, 190), stats(before, 130, 190));
  assert.ok(stats(px, 80, 88).mean - stats(px, 92, 108).mean > 150);

  const same = before.slice();
  smoothSkin(same, w, h, 0);
  assert.deepEqual(same, before);
});

test("the album download is a zip that other programs can read", async () => {
  const bytes = new TextEncoder().encode("123456789");
  const out = new DataView(await zip([{ name: "a.jpg", bytes }, { name: "b.jpg", bytes }]).arrayBuffer());
  assert.equal(out.getUint32(0), 0x504b0304);
  assert.equal(out.getUint32(14, true), 0xcbf43926); // the published CRC-32 check value
  const end = out.byteLength - 22;
  const index = out.getUint32(end + 16, true);
  assert.equal(out.getUint32(index), 0x504b0102);
  assert.equal(index + out.getUint32(end + 12, true), end);
  const second = index + 46 + 5;
  assert.equal(out.getUint32(second), 0x504b0102);
  assert.equal(out.getUint32(out.getUint32(second + 42, true)), 0x504b0304);
});

test("an upright photo keeps its heads, and the chosen part always fills the slot", () => {
  const tall = placePhoto(1600, 2400, 1110, 1390, DEFAULT_CROP);
  const cut = -tall.y / tall.height;
  assert.ok(cut < 0.03, `only a sliver may go from the top, was ${cut}`);
  for (const zoom of [1, 1.7])
    for (const offsetX of [-1, 0, 1])
      for (const offsetY of [-1, 0, 1])
        for (const [w, h] of [[1600, 2400], [2400, 1600]]) {
          const p = placePhoto(w, h, 1110, 1390, { offsetX, offsetY, zoom });
          assert.ok(p.x < 0.01 && p.y < 0.01 && p.x + p.width > 1109.99 && p.y + p.height > 1389.99);
        }
  const whole = placePhoto(1600, 2400, 1110, 1390, { ...DEFAULT_CROP, fit: "contain" });
  assert.ok(whole.x > -0.01 && whole.y > -0.01 && whole.height <= 1390.01);
});
