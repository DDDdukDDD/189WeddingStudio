import assert from "node:assert/strict";
import { test } from "node:test";
import { applyMatrix, toneMatrix, type CloudPhotoLab } from "../src/lib/tone.ts";

const none: CloudPhotoLab = { brightness: 0, contrast: 0, warmth: 0, saturation: 0, softGlow: 0 };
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
test("warmth moves skin towards red, coolness towards blue", () => {
  const warm = run([180, 150, 130], "original", { ...none, warmth: 20 });
  const cool = run([180, 150, 130], "original", { ...none, warmth: -20 });
  assert.ok(warm[0] > 180 && warm[2] < 130);
  assert.ok(cool[0] < 180 && cool[2] > 130);
});
