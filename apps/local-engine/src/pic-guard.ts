import sharp from "sharp";
import type { QualityFlag } from "@backdrop/shared";

export interface PicGuardResult {
  sharpness: number;
  avgLuma: number;
  dhash: string;
  qualityScore: number;
  qualityFlags: QualityFlag[];
}

function hammingDistanceHex(a: string, b: string): number {
  if (!a || !b || a.length !== b.length) return 64;
  let dist = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

/**
 * Computes sharpness, mean luminance, and 64-bit dHash from an already-decoded
 * small buffer (e.g. 512px sRGB JPEG from watcher) to avoid re-decoding huge camera files.
 */
export async function analyzeBufferQuality(
  workBuffer: Buffer,
  existingDhashes: Array<{ id: string; dhash: string }> = [],
  selfId?: string
): Promise<PicGuardResult> {
  // 1. Sharpness (Laplacian variance) + mean luminance on 256px grayscale
  const gray = await sharp(workBuffer)
    .toColorspace("b-w")
    .resize(256, 256, { fit: "inside", withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { data, info } = gray;
  const w = info.width;
  const h = info.height;

  let sumLuma = 0;
  for (let i = 0; i < data.length; i++) {
    sumLuma += data[i];
  }
  const avgLuma = Math.round(sumLuma / Math.max(1, data.length));

  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const lap =
        data[idx - w] +
        data[idx + w] +
        data[idx - 1] +
        data[idx + 1] -
        4 * data[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      lapCount++;
    }
  }
  const meanLap = lapCount > 0 ? lapSum / lapCount : 0;
  const variance = lapCount > 0 ? lapSqSum / lapCount - meanLap * meanLap : 0;
  const sharpness = Math.round(Math.max(0, variance));

  // 2. Perceptual 64-bit dHash (9x8 grayscale horizontal gradient)
  const small = await sharp(workBuffer)
    .toColorspace("b-w")
    .resize(9, 8, { fit: "fill" })
    .raw()
    .toBuffer();

  let hex = "";
  let nibble = 0;
  let bits = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = small[y * 9 + x];
      const right = small[y * 9 + x + 1];
      nibble = (nibble << 1) | (left > right ? 1 : 0);
      bits++;
      if (bits === 4) {
        hex += nibble.toString(16);
        nibble = 0;
        bits = 0;
      }
    }
  }

  // 3. Flag heuristics tuned for event/wedding photography
  const qualityFlags: QualityFlag[] = [];
  if (sharpness < 120) qualityFlags.push("blurry");
  if (avgLuma < 36) qualityFlags.push("dark");
  if (avgLuma > 228) qualityFlags.push("overexposed");

  let isDuplicate = false;
  for (const prev of existingDhashes) {
    if (selfId && prev.id === selfId) continue;
    if (hammingDistanceHex(hex, prev.dhash) <= 5) {
      isDuplicate = true;
      break;
    }
  }
  if (isDuplicate) qualityFlags.push("duplicate");

  // 4. Composite intuitive 0..100 score
  let score = 100;
  if (sharpness < 220) {
    score -= Math.min(45, Math.round(((220 - sharpness) / 220) * 45));
  }
  if (avgLuma < 50) {
    score -= Math.min(30, Math.round(((50 - avgLuma) / 50) * 30));
  } else if (avgLuma > 215) {
    score -= Math.min(30, Math.round(((avgLuma - 215) / 40) * 30));
  }
  if (isDuplicate) score -= 20;
  const qualityScore = Math.max(5, Math.min(100, score));

  return { sharpness, avgLuma, dhash: hex, qualityScore, qualityFlags };
}

/**
 * Single-decode entry point for batch auditing existing files on disk.
 */
export async function analyzePhotoQuality(
  filePath: string,
  existingDhashes: Array<{ id: string; dhash: string }> = [],
  selfId?: string
): Promise<PicGuardResult> {
  const workBuffer = await sharp(filePath)
    .rotate()
    .toColorspace("srgb")
    .resize(512, 512, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer();
  return analyzeBufferQuality(workBuffer, existingDhashes, selfId);
}
