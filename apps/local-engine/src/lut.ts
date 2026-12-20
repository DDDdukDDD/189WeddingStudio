import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { LutInfo } from "@backdrop/shared";
import { config } from "./config.js";

export interface ParsedLut {
  id: string;
  name: string;
  type: "3d" | "1d";
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  table: Float32Array;
}

export function getLutsDir(): string {
  const dir = path.join(config.dataDir, "luts");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function parseCubeLut(content: string, id: string, fallbackName: string): ParsedLut {
  const lines = content.split(/\r?\n/);
  let title = fallbackName;
  let size3d = 0;
  let size1d = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;

    if (line.toUpperCase().startsWith("TITLE")) {
      const m = line.match(/TITLE\s+"?([^"]+)"?/i);
      if (m) title = m[1].trim();
      continue;
    }
    if (line.toUpperCase().startsWith("LUT_3D_SIZE")) {
      size3d = parseInt(line.split(/\s+/)[1], 10);
      continue;
    }
    if (line.toUpperCase().startsWith("LUT_1D_SIZE")) {
      size1d = parseInt(line.split(/\s+/)[1], 10);
      continue;
    }
    if (line.toUpperCase().startsWith("DOMAIN_MIN")) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length === 3 && parts.every(Number.isFinite)) {
        domainMin = [parts[0], parts[1], parts[2]];
      }
      continue;
    }
    if (line.toUpperCase().startsWith("DOMAIN_MAX")) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length === 3 && parts.every(Number.isFinite)) {
        domainMax = [parts[0], parts[1], parts[2]];
      }
      continue;
    }
    if (/^[A-Z]/i.test(line)) continue;

    const nums = line.split(/\s+/).map(Number);
    if (nums.length >= 3 && nums.slice(0, 3).every(Number.isFinite)) {
      values.push(nums[0], nums[1], nums[2]);
    }
  }

  if (size3d > 1) {
    const expected = size3d * size3d * size3d * 3;
    if (values.length < expected) {
      throw new Error(`Invalid 3D .cube LUT: expected ${expected / 3} entries, got ${values.length / 3}`);
    }
    return {
      id,
      name: title,
      type: "3d",
      size: size3d,
      domainMin,
      domainMax,
      table: Float32Array.from(values.slice(0, expected)),
    };
  }

  if (size1d > 1) {
    const expected = size1d * 3;
    if (values.length < expected) {
      throw new Error(`Invalid 1D .cube LUT: expected ${expected / 3} entries, got ${values.length / 3}`);
    }
    return {
      id,
      name: title,
      type: "1d",
      size: size1d,
      domainMin,
      domainMax,
      table: Float32Array.from(values.slice(0, expected)),
    };
  }

  throw new Error("ไฟล์ .cube ไม่มี LUT_3D_SIZE หรือ LUT_1D_SIZE ที่ถูกต้อง");
}

const lutCache = new Map<string, ParsedLut>();

export function listLuts(): LutInfo[] {
  const dir = getLutsDir();
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith(".cube"))
    .sort();
  const out: LutInfo[] = [];
  for (const file of files) {
    const id = file.replace(/\.cube$/i, "");
    try {
      const parsed = loadLutById(id);
      if (parsed) {
        out.push({
          id: parsed.id,
          name: parsed.name,
          size: parsed.size,
          type: parsed.type,
          filename: file,
        });
      }
    } catch {
      // skip invalid file
    }
  }
  return out;
}

export function loadLutById(id: string): ParsedLut | null {
  if (!id) return null;
  const safeId = path.basename(id).replace(/\.cube$/i, "");
  if (lutCache.has(safeId)) return lutCache.get(safeId)!;
  const filePath = path.join(getLutsDir(), `${safeId}.cube`);
  if (!fs.existsSync(filePath)) return null;
  const content = fs.readFileSync(filePath, "utf-8");
  const parsed = parseCubeLut(content, safeId, safeId);
  lutCache.set(safeId, parsed);
  return parsed;
}

export function saveLutFile(filename: string, content: string): LutInfo {
  const cleanId = path
    .basename(filename)
    .replace(/\.cube$/i, "")
    .replace(/[^a-zA-Z0-9_\u0E00-\u0E7F-]/g, "_")
    .slice(0, 48);
  const id = cleanId || `lut_${Date.now()}`;
  const parsed = parseCubeLut(content, id, id);
  const filePath = path.join(getLutsDir(), `${id}.cube`);
  fs.writeFileSync(filePath, content, "utf-8");
  lutCache.set(id, parsed);
  return {
    id,
    name: parsed.name,
    size: parsed.size,
    type: parsed.type,
    filename: `${id}.cube`,
  };
}

export function deleteLutById(id: string): boolean {
  const safeId = path.basename(id).replace(/\.cube$/i, "");
  lutCache.delete(safeId);
  const filePath = path.join(getLutsDir(), `${safeId}.cube`);
  if (!fs.existsSync(filePath)) return false;
  fs.unlinkSync(filePath);
  return true;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export async function applyCubeLutToBuffer(buf: Buffer, lut: ParsedLut): Promise<Buffer> {
  const { data, info } = await sharp(buf)
    .toColorspace("srgb")
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const table = lut.table;
  const n = lut.size;
  const nMax = n - 1;
  const [minR, minG, minB] = lut.domainMin;
  const spanR = lut.domainMax[0] - minR || 1;
  const spanG = lut.domainMax[1] - minG || 1;
  const spanB = lut.domainMax[2] - minB || 1;

  const out = Buffer.allocUnsafe(data.length);

  if (lut.type === "1d") {
    for (let i = 0; i < data.length; i += 3) {
      const r = clamp01((data[i] / 255 - minR) / spanR) * nMax;
      const g = clamp01((data[i + 1] / 255 - minG) / spanG) * nMax;
      const b = clamp01((data[i + 2] / 255 - minB) / spanB) * nMax;

      const ri0 = Math.floor(r), ri1 = Math.min(nMax, ri0 + 1), rf = r - ri0;
      const gi0 = Math.floor(g), gi1 = Math.min(nMax, gi0 + 1), gf = g - gi0;
      const bi0 = Math.floor(b), bi1 = Math.min(nMax, bi0 + 1), bf = b - bi0;

      const or = table[ri0 * 3] * (1 - rf) + table[ri1 * 3] * rf;
      const og = table[gi0 * 3 + 1] * (1 - gf) + table[gi1 * 3 + 1] * gf;
      const ob = table[bi0 * 3 + 2] * (1 - bf) + table[bi1 * 3 + 2] * bf;

      out[i] = Math.round(clamp01(or) * 255);
      out[i + 1] = Math.round(clamp01(og) * 255);
      out[i + 2] = Math.round(clamp01(ob) * 255);
    }
  } else {
    // 3D trilinear interpolation (Red varies fastest per Adobe .cube spec)
    const n2 = n * n;
    for (let i = 0; i < data.length; i += 3) {
      const r = clamp01((data[i] / 255 - minR) / spanR) * nMax;
      const g = clamp01((data[i + 1] / 255 - minG) / spanG) * nMax;
      const b = clamp01((data[i + 2] / 255 - minB) / spanB) * nMax;

      const r0 = Math.floor(r), r1 = Math.min(nMax, r0 + 1), dr = r - r0;
      const g0 = Math.floor(g), g1 = Math.min(nMax, g0 + 1), dg = g - g0;
      const b0 = Math.floor(b), b1 = Math.min(nMax, b0 + 1), db = b - b0;

      const idx000 = (b0 * n2 + g0 * n + r0) * 3;
      const idx100 = (b0 * n2 + g0 * n + r1) * 3;
      const idx010 = (b0 * n2 + g1 * n + r0) * 3;
      const idx110 = (b0 * n2 + g1 * n + r1) * 3;
      const idx001 = (b1 * n2 + g0 * n + r0) * 3;
      const idx101 = (b1 * n2 + g0 * n + r1) * 3;
      const idx011 = (b1 * n2 + g1 * n + r0) * 3;
      const idx111 = (b1 * n2 + g1 * n + r1) * 3;

      for (let c = 0; c < 3; c++) {
        const c00 = table[idx000 + c] * (1 - dr) + table[idx100 + c] * dr;
        const c10 = table[idx010 + c] * (1 - dr) + table[idx110 + c] * dr;
        const c01 = table[idx001 + c] * (1 - dr) + table[idx101 + c] * dr;
        const c11 = table[idx011 + c] * (1 - dr) + table[idx111 + c] * dr;
        const c0 = c00 * (1 - dg) + c10 * dg;
        const c1 = c01 * (1 - dg) + c11 * dg;
        const val = c0 * (1 - db) + c1 * db;
        out[i + c] = Math.round(clamp01(val) * 255);
      }
    }
  }

  return sharp(out, {
    raw: { width: info.width, height: info.height, channels: 3 },
  })
    .png()
    .toBuffer();
}
