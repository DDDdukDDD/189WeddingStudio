import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import QRCode from "qrcode";
import {
  DEFAULT_PHOTO_LAB,
  DEFAULT_CROP,
  applyMatrix,
  smoothSkin,
  toneById,
  type EventBranding,
  type PhotoFilter,
  type PhotoLabSettings,
  type SlotAdjustment,
  type TemplateConfig,
} from "@backdrop/shared";
import { config } from "./config.js";
import { buildJpegPdfBuffer } from "./pdf.js";
import { applyCubeLutToBuffer, loadLutById } from "./lut.js";

export interface ComposeResult {
  printFilePath: string;
  printPdfPath: string;
  stripFilePath: string;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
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

function parseHexColor(hex: string): { r: number; g: number; b: number; alpha: number } {
  const clean = hex.replace("#", "").trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
      alpha: 1,
    };
  }
  return { r: 250, g: 247, b: 242, alpha: 1 };
}

async function applyPhotoFilter(pipeline: sharp.Sharp, filter: PhotoFilter): Promise<Buffer> {
  if (filter === "original") return pipeline.toBuffer();
  const { data, info } = await pipeline.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  // Clamped, so highlights stop at white instead of wrapping round to black.
  const px = new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);
  applyMatrix(px, [...toneById(filter).matrix], 3);
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
    .png({ compressionLevel: 1 })
    .toBuffer();
}

async function applyPhotoLab(buf: Buffer, lab: PhotoLabSettings, filter: PhotoFilter): Promise<Buffer> {
  let pipe = sharp(buf);

  const b = Math.max(-30, Math.min(30, lab.brightness || 0));
  const c = Math.max(-30, Math.min(30, lab.contrast || 0));
  const w = Math.max(-30, Math.min(30, lab.warmth || 0));
  const s = Math.max(-50, Math.min(50, lab.saturation || 0));
  const g = Math.max(0, Math.min(40, lab.softGlow || 0));

  if (b !== 0 || s !== 0) {
    pipe = pipe.modulate({
      brightness: 1 + b / 100,
      saturation: filter === "bw" ? 1 : Math.max(0.1, 1 + s / 100),
    });
  }
  if (c !== 0) {
    const slope = 1 + c / 100;
    const offset = Math.round(128 * (1 - slope));
    pipe = pipe.linear(slope, offset);
  }
  if (w !== 0 && filter !== "bw") {
    const rBoost = 1 + (w / 100) * 0.28;
    const bShift = 1 - (w / 100) * 0.28;
    pipe = pipe.recomb([
      [rBoost, 0, 0],
      [0, 1, 0],
      [0, 0, bShift],
    ]);
  }

  let out = await pipe.toBuffer();

  // Soft wedding skin glow: subtly composite a slightly blurred brighter layer
  if (g > 0) {
    const opacity = (g / 100) * 0.55;
    const glowLayer = await sharp(out)
      .blur(Math.max(1.5, g / 8))
      .modulate({ brightness: 1.06 })
      .ensureAlpha(opacity)
      .png()
      .toBuffer();
    out = await sharp(out)
      .composite([{ input: glowLayer, blend: "over" }])
      .toBuffer();
  }

  return out;
}

async function evenSkin(pipe: sharp.Sharp, amount: number): Promise<sharp.Sharp> {
  if (!(amount > 0)) return pipe;
  const { data, info } = await pipe.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  smoothSkin(data, info.width, info.height, amount, 3);
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).png({
    compressionLevel: 1,
  });
}

/** What the card will look like before tones: the live preview asks for this while the slider moves. */
export async function skinPreview(previewPath: string, amount: number, outPath: string): Promise<void> {
  await (await evenSkin(sharp(previewPath), amount)).jpeg({ quality: 84 }).toFile(outPath);
}

async function renderSlotPhoto(params: {
  srcPath: string;
  width: number;
  height: number;
  filter: PhotoFilter;
  photoLab: PhotoLabSettings;
  lutId?: string;
  adjustment?: SlotAdjustment;
  matteBg?: string;
}): Promise<Buffer> {
  const {
    srcPath,
    width,
    height,
    filter,
    photoLab,
    lutId,
    adjustment,
    matteBg = "#FAF7F2",
  } = params;
  const zoom = Math.max(1, Math.min(2.5, Number(adjustment?.zoom ?? 1)));
  const offsetX = Math.max(-1, Math.min(1, Number(adjustment?.offsetX ?? DEFAULT_CROP.offsetX)));
  const offsetY = Math.max(-1, Math.min(1, Number(adjustment?.offsetY ?? DEFAULT_CROP.offsetY)));
  const fitMode = adjustment?.fit === "contain" ? "contain" : "cover";

  let base = sharp(srcPath).rotate().toColorspace("srgb");

  if (fitMode === "contain") {
    base = base.resize(width, height, {
      fit: "contain",
      position: "centre",
      background: parseHexColor(matteBg),
    });
    base = await evenSkin(base, photoLab.skin);
    let filtered = await applyPhotoFilter(base, filter);
    if (lutId) {
      const lut = loadLutById(lutId);
      if (lut) filtered = await applyCubeLutToBuffer(filtered, lut);
    }
    return applyPhotoLab(filtered, photoLab, filter);
  }

  const isDefaultCrop = zoom <= 1.001 && Math.abs(offsetX) < 0.001 && Math.abs(offsetY) < 0.001;

  if (isDefaultCrop) {
    base = base.resize(width, height, { fit: "cover", position: "centre" });
  } else {
    const meta = await base.metadata();
    const srcW = meta.width || width;
    const srcH = meta.height || height;
    const coverScale = Math.max(width / srcW, height / srcH) * zoom;
    const scaledW = Math.max(width, Math.round(srcW * coverScale));
    const scaledH = Math.max(height, Math.round(srcH * coverScale));

    const maxX = Math.max(0, scaledW - width);
    const maxY = Math.max(0, scaledH - height);
    const left = Math.round(((offsetX + 1) / 2) * maxX);
    const top = Math.round(((offsetY + 1) / 2) * maxY);

    const resizedBuf = await base.resize(scaledW, scaledH).toBuffer();
    base = sharp(resizedBuf).extract({ left, top, width, height });
  }

  base = await evenSkin(base, photoLab.skin);
  let filtered = await applyPhotoFilter(base, filter);
  if (lutId) {
    const lut = loadLutById(lutId);
    if (lut) filtered = await applyCubeLutToBuffer(filtered, lut);
  }
  return applyPhotoLab(filtered, photoLab, filter);
}

function buildBrandingSvg(params: {
  width: number;
  height: number;
  branding: EventBranding;
  align?: "left" | "center";
  coverBg?: string;
}): Buffer {
  const { width, height, branding, align = "left", coverBg = "#FAF7F2" } = params;
  const isLandscapeBar = width >= 1000 && height <= 210;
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

  const titleY = isLandscapeBar ? Math.round(height * 0.36) : Math.round(height * 0.31);
  const subY = isLandscapeBar
    ? Math.round(height * 0.62)
    : Math.round(titleY + titleSize * 0.72 + 12);
  const footerY = isLandscapeBar ? Math.round(height * 0.89) : Math.round(height * 0.84);

  // START_STUDIO.bat points these names at apps/local-engine/fonts; without it Windows fonts are used.
  const serifStack = "'Cormorant Garamond', Georgia, 'Times New Roman', serif";
  const thaiSerifStack = "'Noto Serif Thai', 'Leelawadee UI', Tahoma, serif";
  const sansStack = "'IBM Plex Sans Thai Medium', 'IBM Plex Sans Thai', 'Leelawadee UI', 'Tahoma', Arial, sans-serif";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect x="0" y="0" width="${width}" height="${height}" fill="${escapeXml(coverBg)}"/>
    <text x="${x}" y="${titleY}" text-anchor="${anchor}" font-family="${titleThai ? thaiSerifStack : serifStack}" font-size="${titleSize}" font-weight="500" fill="#1A1917" letter-spacing="${titleThai ? 0 : 1.5}">${escapeXml(title)}</text>
    <text x="${x}" y="${subY}" text-anchor="${anchor}" font-family="${sansStack}" font-size="${subSize}" font-weight="500" fill="#4F4A42" letter-spacing="${subThai ? 0 : 2.5}">${escapeXml(subtitle)}</text>
    <text x="${x}" y="${footerY}" text-anchor="${anchor}" font-family="${sansStack}" font-size="${footerSize}" font-weight="500" fill="#3E3932" letter-spacing="${footerThai ? 0 : 2}">${escapeXml(footerText)}</text>
  </svg>`;

  return Buffer.from(svg);
}

function buildWatermarkBadgeSvg(width: number, text: string, height = 48): Buffer {
  const isThai = hasThai(text);
  const fontSize = width <= 700 ? 20 : 22;
  const textY = Math.round(height / 2 + fontSize * 0.34);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" fill="#171512" opacity="0.88"/>
    <text x="${width / 2}" y="${textY}" text-anchor="middle" font-family="'IBM Plex Sans Thai SemiBold','IBM Plex Sans Thai','Leelawadee UI',Arial,sans-serif" font-size="${fontSize}" font-weight="600" fill="#F6F2EA" letter-spacing="${isThai ? 0 : 2}">${escapeXml(text)}</text>
  </svg>`;
  return Buffer.from(svg);
}

export async function composeStripJob(params: {
  uuid: string;
  photoPaths: string[];
  guestUrl: string;
  template: TemplateConfig;
  framePath: string;
  filter?: PhotoFilter;
  photoLab?: PhotoLabSettings;
  lutId?: string;
  adjustments?: SlotAdjustment[];
  branding?: EventBranding;
  digitalWatermarkText?: string;
  digitalLogoPath?: string | null;
}): Promise<ComposeResult> {
  const {
    uuid,
    photoPaths,
    guestUrl,
    template,
    framePath,
    filter = "original",
    photoLab = DEFAULT_PHOTO_LAB,
    lutId,
    adjustments = [],
    branding,
    digitalWatermarkText,
    digitalLogoPath,
  } = params;

  const composites: sharp.OverlayOptions[] = [];

  for (const strip of template.strips) {
    const matteBg = strip.textArea?.coverBg || "#FAF7F2";
    for (let i = 0; i < strip.photoSlots.length; i++) {
      const slot = strip.photoSlots[i];
      const srcPath = photoPaths[i % photoPaths.length];
      const slotBuf = await renderSlotPhoto({
        srcPath,
        width: slot.width,
        height: slot.height,
        filter,
        photoLab,
        lutId,
        adjustment: adjustments[i],
        matteBg,
      });

      composites.push({
        input: slotBuf,
        left: slot.x,
        top: slot.y,
      });
    }
  }

  composites.push({
    input: framePath,
    left: 0,
    top: 0,
  });

  if (branding) {
    for (const strip of template.strips) {
      if (!strip.textArea || !(branding.showCustomText || strip.textArea.noSample)) continue;
      const svgBuf = buildBrandingSvg({
        width: strip.textArea.width,
        height: strip.textArea.height,
        branding,
        align: strip.textArea.align,
        coverBg: strip.textArea.coverBg,
      });
      composites.push({
        input: svgBuf,
        left: strip.textArea.x,
        top: strip.textArea.y,
      });
    }
  }

  for (const strip of template.strips) {
    const qrBuf = await QRCode.toBuffer(guestUrl, {
      type: "png",
      width: strip.qrSlot.width,
      margin: 1,
      color: { dark: "#1f2937", light: "#ffffff" },
    });

    composites.push({
      input: qrBuf,
      left: strip.qrSlot.x,
      top: strip.qrSlot.y,
    });
  }

  const printFilePath = path.join(config.outputDir, `print_${uuid}.jpg`);
  const printPdfPath = path.join(config.outputDir, `print_${uuid}.pdf`);
  const stripFilePath = path.join(config.dataDir, "strips", `strip_${uuid}.jpg`);

  // Physical print file remains clean (no digital watermark)
  const fullCanvasBuffer = await sharp({
    create: {
      width: template.canvasWidth,
      height: template.canvasHeight,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    },
  })
    .composite(composites)
    .toColorspace("srgb")
    .withMetadata({ density: template.dpi })
    .jpeg({ quality: 95, progressive: false })
    .toBuffer();

  await fs.promises.writeFile(printFilePath, fullCanvasBuffer);

  const pdfBuffer = buildJpegPdfBuffer({
    jpegBuffer: fullCanvasBuffer,
    widthPx: template.canvasWidth,
    heightPx: template.canvasHeight,
    dpi: template.dpi,
  });
  await fs.promises.writeFile(printPdfPath, pdfBuffer);

  const isPostcard =
    template.layoutMode === "postcard" || template.strips.length <= 1;

  let stripPipe = isPostcard
    ? sharp(fullCanvasBuffer)
    : sharp(fullCanvasBuffer).extract({
        left: 0,
        top: 0,
        width: Math.floor(template.canvasWidth / 2),
        height: template.canvasHeight,
      });

  // Optional digital studio credit bar + PNG logo ONLY on guest download strip
  const hasLogo = Boolean(digitalLogoPath && fs.existsSync(digitalLogoPath));
  if ((digitalWatermarkText && digitalWatermarkText.trim()) || hasLogo) {
    const stripW = isPostcard ? template.canvasWidth : Math.floor(template.canvasWidth / 2);
    const barH = hasLogo ? 60 : 48;
    const barComposites: sharp.OverlayOptions[] = [];
    if (digitalWatermarkText && digitalWatermarkText.trim()) {
      const barBuf = buildWatermarkBadgeSvg(stripW, digitalWatermarkText.trim(), barH);
      barComposites.push({
        input: barBuf,
        left: 0,
        top: template.canvasHeight - barH,
      });
    } else {
      barComposites.push({
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${stripW}" height="${barH}"><rect width="${stripW}" height="${barH}" fill="#171512" opacity="0.82"/></svg>`
        ),
        left: 0,
        top: template.canvasHeight - barH,
      });
    }
    if (hasLogo && digitalLogoPath) {
      try {
        const logoBuf = await sharp(digitalLogoPath)
          .resize({ height: 34, width: 120, fit: "inside", withoutEnlargement: true })
          .png()
          .toBuffer();
        const lm = await sharp(logoBuf).metadata();
        barComposites.push({
          input: logoBuf,
          left: 16,
          top: template.canvasHeight - barH + Math.round((barH - (lm.height || 34)) / 2),
        });
      } catch (err) {
        console.warn("[Composer] Could not overlay studio logo PNG:", err);
      }
    }
    stripPipe = stripPipe.composite(barComposites);
  }

  await stripPipe
    .withMetadata({ density: template.dpi })
    .jpeg({ quality: 92, mozjpeg: true })
    .toFile(stripFilePath);

  return { printFilePath, printPdfPath, stripFilePath };
}
