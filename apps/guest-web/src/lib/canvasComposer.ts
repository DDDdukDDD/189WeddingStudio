import QRCode from "qrcode";
import type { CloudTemplate } from "./templates";

// From source, because the website is built without building the shared package first.
import { DEFAULT_CROP, placePhoto, type SlotAdjustment } from "../../../../packages/shared/src/crop";
import { smoothSkin } from "../../../../packages/shared/src/skin";
import { applyMatrix, toneMatrix, type CloudPhotoFilter, type CloudPhotoLab } from "./tone";

export type { CloudPhotoFilter, CloudPhotoLab };

export const DEFAULT_CLOUD_LAB: CloudPhotoLab = {
  brightness: 0,
  contrast: 0,
  warmth: 0,
  saturation: 0,
  softGlow: 0,
  skin: 0,
};

export interface CloudBranding {
  showCustomText: boolean;
  title: string;
  subtitle: string;
  footerText: string;
  watermarkText?: string;
  /** The event's colour, for brand cards. */
  accent?: string;
  /** The event's logo, from this site, for brand cards. */
  logoUrl?: string | null;
}

/** Dark words on a light colour, white words on a dark one. */
export function inkOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return "#1A1917";
  const n = parseInt(m[1], 16);
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return lum > 0.4 ? "#1A1917" : "#FFFFFF";
}

export interface ResizedUpload {
  fullBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
  filename: string;
}

function hasThai(str: string): boolean {
  return /[\u0E00-\u0E7F]/.test(str);
}

function fitFontSize(text: string, baseSize: number, maxWidth: number, isThai: boolean): number {
  if (!text) return baseSize;
  const visibleLen = isThai ? text.replace(/[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E]/g, "").length : text.length;
  const factor = isThai ? 0.56 : 0.62;
  const est = visibleLen * baseSize * factor;
  if (est <= maxWidth) return baseSize;
  return Math.max(16, Math.floor((baseSize * maxWidth) / est));
}

async function decodeToCanvasBitmap(file: Blob): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if ("createImageBitmap" in window) {
    try {
      const bm = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bm, width: bm.width, height: bm.height, cleanup: () => bm.close() };
    } catch {}
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = "async";
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error("โหลดรูปไม่สำเร็จ"));
    img.src = url;
  });
  return {
    source: img,
    width: img.naturalWidth,
    height: img.naturalHeight,
    cleanup: () => URL.revokeObjectURL(url),
  };
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("สร้างไฟล์ JPEG ไม่สำเร็จ"))),
      "image/jpeg",
      quality
    );
  });
}

// Client-side resize: 2400px q88 (~400 KB) + 480px q80 thumb (~25 KB)
export async function resizeImageForCloud(file: File, maxEdge = 2400, quality = 0.88): Promise<ResizedUpload> {
  const decoded = await decodeToCanvasBitmap(file);
  try {
    const scale = Math.min(1, maxEdge / Math.max(decoded.width, decoded.height));
    const fw = Math.max(1, Math.round(decoded.width * scale));
    const fh = Math.max(1, Math.round(decoded.height * scale));
    const fullCanvas = document.createElement("canvas");
    fullCanvas.width = fw;
    fullCanvas.height = fh;
    const fctx = fullCanvas.getContext("2d")!;
    fctx.fillStyle = "#FFFFFF";
    fctx.fillRect(0, 0, fw, fh);
    fctx.drawImage(decoded.source, 0, 0, fw, fh);
    const fullBlob = await canvasToJpegBlob(fullCanvas, quality);

    const tScale = Math.min(1, 480 / Math.max(fw, fh));
    const tw = Math.max(1, Math.round(fw * tScale));
    const th = Math.max(1, Math.round(fh * tScale));
    const thumbCanvas = document.createElement("canvas");
    thumbCanvas.width = tw;
    thumbCanvas.height = th;
    const tctx = thumbCanvas.getContext("2d")!;
    tctx.drawImage(fullCanvas, 0, 0, tw, th);
    const thumbBlob = await canvasToJpegBlob(thumbCanvas, 0.8);

    return {
      fullBlob,
      thumbBlob,
      width: fw,
      height: fh,
      filename: file.name.replace(/\.[^.]+$/, "") + ".jpg",
    };
  } finally {
    decoded.cleanup();
  }
}

/** The last few pictures stay decoded, so a slider redraws the card without fetching them again. */
const recent = new Map<string, Promise<HTMLImageElement>>();
function loadImageUrl(url: string): Promise<HTMLImageElement> {
  const known = recent.get(url) ?? fetchImage(url);
  recent.delete(url);
  recent.set(url, known);
  known.catch(() => recent.delete(url));
  if (recent.size > 8) recent.delete(recent.keys().next().value!);
  return known;
}

async function fetchImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error(`โหลดรูปไม่สำเร็จ: ${url}`));
    img.src = url;
  });
  return img;
}

function newCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return { canvas, ctx: canvas.getContext("2d", { willReadFrequently: true })! };
}

function drawSlotPhoto(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  rect: { x: number; y: number; width: number; height: number },
  at: SlotAdjustment,
  matteBg: string,
  filter: CloudPhotoFilter,
  lab: CloudPhotoLab,
  glowScale = 1
) {
  ctx.fillStyle = matteBg;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  const srcW = img.naturalWidth || rect.width;
  const srcH = img.naturalHeight || rect.height;
  const place = placePhoto(srcW, srcH, rect.width, rect.height, at);

  // Only the visible part of the photo goes through colour work, never the paper around it.
  const photo = newCanvas(Math.min(rect.width, place.width), Math.min(rect.height, place.height));
  const { width, height } = photo.canvas;
  photo.ctx.drawImage(img, Math.min(0, place.x), Math.min(0, place.y), place.width, place.height);

  const matrix = toneMatrix(filter, lab);
  if (matrix || lab.skin > 0) {
    const data = photo.ctx.getImageData(0, 0, width, height);
    smoothSkin(data.data, width, height, lab.skin);
    if (matrix) applyMatrix(data.data, matrix);
    photo.ctx.putImageData(data, 0, 0);
  }

  if (lab.softGlow > 0) {
    // Shrinking and enlarging is a blur that every browser supports.
    const radius = Math.max(2, lab.softGlow / 5) * 1.6 * glowScale;
    const small = newCanvas(width / radius, height / radius);
    small.ctx.imageSmoothingQuality = "high";
    small.ctx.drawImage(photo.canvas, 0, 0, small.canvas.width, small.canvas.height);
    photo.ctx.globalAlpha = Math.min(0.45, (lab.softGlow / 100) * 0.55);
    photo.ctx.globalCompositeOperation = "screen";
    photo.ctx.imageSmoothingQuality = "high";
    photo.ctx.drawImage(small.canvas, 0, 0, width, height);
  }

  ctx.drawImage(photo.canvas, rect.x + (rect.width - width) / 2, rect.y + (rect.height - height) / 2);
}

function drawBrandingText(
  ctx: CanvasRenderingContext2D,
  area: { x: number; y: number; width: number; height: number; align: "left" | "center"; coverBg: string },
  branding: CloudBranding
) {
  if (!branding.showCustomText) return;
  const { width, height, align, coverBg } = area;
  const isLandscapeBar = width >= 1000 && height <= 210;
  const isWide = width >= 600;

  ctx.save();
  ctx.fillStyle = coverBg || "#FAF7F2";
  ctx.fillRect(area.x, area.y, width, height);

  const maxTextW = width - 16;
  const titleBase = isLandscapeBar ? 54 : isWide ? 68 : 44;
  const subBase = isLandscapeBar ? 28 : isWide ? 36 : 25;
  const footerBase = isLandscapeBar ? 26 : isWide ? 34 : 23;

  const title = branding.title || "";
  const subtitle = branding.subtitle || "";
  const footer = branding.footerText || "";

  const titleThai = hasThai(title);
  const subThai = hasThai(subtitle);
  const footerThai = hasThai(footer);

  const titleSize = fitFontSize(title, titleBase, maxTextW, titleThai);
  const subSize = fitFontSize(subtitle, subBase, maxTextW, subThai);
  const footerSize = fitFontSize(footer, footerBase, maxTextW, footerThai);

  const x = align === "center" ? area.x + width / 2 : area.x + 6;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";

  const titleY = area.y + (isLandscapeBar ? Math.round(height * 0.36) : Math.round(height * 0.31));
  const subY = area.y + (isLandscapeBar ? Math.round(height * 0.62) : Math.round(titleY - area.y + titleSize * 0.72 + 12));
  const footerY = area.y + (isLandscapeBar ? Math.round(height * 0.89) : Math.round(height * 0.84));

  const serifStack = '"Cormorant Garamond", Georgia, "Times New Roman", serif';
  const thaiSerifStack = '"Noto Serif Thai", "Leelawadee UI", Tahoma, serif';
  const sansStack = '"IBM Plex Sans Thai", "Leelawadee UI", Tahoma, sans-serif';

  ctx.fillStyle = "#1A1917";
  ctx.font = `500 ${titleSize}px ${titleThai ? thaiSerifStack : serifStack}`;
  ctx.fillText(title, x, titleY, maxTextW);

  ctx.fillStyle = "#4F4A42";
  ctx.font = `500 ${subSize}px ${sansStack}`;
  ctx.fillText(subtitle, x, subY, maxTextW);

  ctx.fillStyle = "#3E3932";
  ctx.font = `500 ${footerSize}px ${sansStack}`;
  ctx.fillText(footer, x, footerY, maxTextW);

  ctx.restore();
}

export interface CardInput {
  template: CloudTemplate;
  photoUrls: string[];
  guestUrl: string;
  fit: "cover" | "contain";
  /** One for each photo; without it the default crop is used. */
  crops?: Array<SlotAdjustment | undefined>;
  filter: CloudPhotoFilter;
  photoLab: CloudPhotoLab;
  branding: CloudBranding;
}

export async function composeStripInBrowser(params: CardInput): Promise<{ printBlob: Blob; stripBlob: Blob; stripDataUrl: string; printWidth: number; printHeight: number }> {
  const { print, strip } = params.template.plain ? await drawPlain(params) : await drawCard(params);
  const [printBlob, stripBlob] = await Promise.all([canvasToJpegBlob(print, 0.94), canvasToJpegBlob(strip, 0.92)]);
  return { printBlob, stripBlob, stripDataUrl: strip.toDataURL("image/jpeg", 0.78), printWidth: print.width, printHeight: print.height };
}

/** The same card for the screen only, without making the files to send. */
export async function previewCard(params: CardInput): Promise<string> {
  const { strip } = params.template.plain ? await drawPlain(params, 1400) : await drawCard(params);
  return strip.toDataURL("image/jpeg", 0.78);
}

/** The whole photo in its own shape. Colour and zoom still apply; nothing is written on it. */
async function drawPlain(params: CardInput, maxEdge = Infinity): Promise<{ print: HTMLCanvasElement; strip: HTMLCanvasElement }> {
  const { template, photoUrls, crops = [], filter, photoLab } = params;
  const img = await loadImageUrl(photoUrls[0]);
  const at = { ...(crops[0] || DEFAULT_CROP), fit: "cover" as const };
  const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
  const strip = newCanvas(img.naturalWidth * scale, img.naturalHeight * scale);
  const { width, height } = strip.canvas;
  drawSlotPhoto(strip.ctx, img, { x: 0, y: 0, width, height }, at, "#FFFFFF", filter, photoLab, Math.min(width, height) / 1000);
  if (maxEdge < Infinity) return { print: strip.canvas, strip: strip.canvas };

  // Borderless paper is 6×4, so other shapes lose a little at the edges in print only.
  const wide = width >= height;
  const print = newCanvas(wide ? template.canvasWidth : template.canvasHeight, wide ? template.canvasHeight : template.canvasWidth);
  const place = placePhoto(width, height, print.canvas.width, print.canvas.height, DEFAULT_CROP);
  print.ctx.imageSmoothingQuality = "high";
  print.ctx.drawImage(strip.canvas, place.x, place.y, place.width, place.height);
  return { print: print.canvas, strip: strip.canvas };
}

async function drawCard(params: CardInput): Promise<{ print: HTMLCanvasElement; strip: HTMLCanvasElement }> {
  const { template, photoUrls, guestUrl, fit, crops = [], filter, photoLab, branding } = params;
  // Canvas does not trigger font loading, so ask for the exact faces the card uses.
  const words = `${branding.title} ${branding.subtitle} ${branding.footerText} ${branding.watermarkText || ""}`;
  await Promise.all(
    ['500 40px "Cormorant Garamond"', '500 40px "Noto Serif Thai"', '500 24px "IBM Plex Sans Thai"', '600 24px "IBM Plex Sans Thai"'].map(
      (font) => document.fonts?.load(font, words).catch(() => [])
    )
  );

  const canvas = document.createElement("canvas");
  canvas.width = template.canvasWidth;
  canvas.height = template.canvasHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Preload unique photo URLs + frame PNG
  const uniqueUrls = Array.from(new Set(photoUrls));
  const loadedEntries = await Promise.all(uniqueUrls.map(async (u) => [u, await loadImageUrl(u)] as const));
  const imgMap = new Map<string, HTMLImageElement>(loadedEntries);
  if (template.brand) {
    await drawBrand(ctx, params, imgMap);
    return cutStrip(canvas, template, branding);
  }
  const frameImg = await loadImageUrl(template.frameUrl);

  // Draw photos into each strip's slots
  for (const strip of template.strips) {
    const matteBg = strip.textArea?.coverBg || "#FAF7F2";
    for (let i = 0; i < strip.photoSlots.length; i++) {
      const slot = strip.photoSlots[i];
      const url = photoUrls[i % photoUrls.length];
      const img = imgMap.get(url);
      const at = { ...(crops[i % photoUrls.length] || DEFAULT_CROP), fit };
      if (img) drawSlotPhoto(ctx, img, slot, at, matteBg, filter, photoLab);
    }
  }

  // Draw PNG frame overlay
  ctx.drawImage(frameImg, 0, 0, template.canvasWidth, template.canvasHeight);

  // Draw custom branding text + scannable QR code
  for (const strip of template.strips) {
    drawBrandingText(ctx, strip.textArea, branding);

    const qrCanvas = document.createElement("canvas");
    await QRCode.toCanvas(qrCanvas, guestUrl || "https://189weddingstudio.pages.dev", {
      width: strip.qrSlot.width,
      margin: 1,
      color: { dark: "#1F2937", light: "#FFFFFF" },
    });
    ctx.drawImage(qrCanvas, strip.qrSlot.x, strip.qrSlot.y, strip.qrSlot.width, strip.qrSlot.height);
  }

  return cutStrip(canvas, template, branding);
}

/** The event's colour behind everything, its logo under the photos, words in a colour that reads on it. */
async function drawBrand(ctx: CanvasRenderingContext2D, params: CardInput, imgMap: Map<string, HTMLImageElement>) {
  const { template, photoUrls, guestUrl, fit, crops = [], filter, photoLab, branding } = params;
  const paper = /^#[0-9a-f]{6}$/i.test(branding.accent || "") ? branding.accent! : "#9E7C44";
  const ink = inkOn(paper);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, template.canvasWidth, template.canvasHeight);
  // A logo that cannot be opened leaves the words to carry the card.
  const logo = branding.logoUrl ? await loadImageUrl(branding.logoUrl).catch(() => null) : null;
  const sans = '"IBM Plex Sans Thai", "Leelawadee UI", Tahoma, sans-serif';

  for (const strip of template.strips) {
    for (let i = 0; i < strip.photoSlots.length; i++) {
      const slot = strip.photoSlots[i];
      const img = imgMap.get(photoUrls[i % photoUrls.length]);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(slot.x - 6, slot.y - 6, slot.width + 12, slot.height + 12);
      const at = { ...(crops[i % photoUrls.length] || DEFAULT_CROP), fit };
      if (img) drawSlotPhoto(ctx, img, slot, at, "#FFFFFF", filter, photoLab);
    }

    // Without a logo, the title takes its place, larger.
    const words = strip.logoSlot && !logo
      ? { ...strip.textArea, y: strip.logoSlot.y, height: strip.textArea.y + strip.textArea.height - strip.logoSlot.y }
      : strip.textArea;
    if (logo && strip.logoSlot) {
      const box = strip.logoSlot;
      const s = Math.min(box.width / logo.naturalWidth, box.height / logo.naturalHeight);
      const w = logo.naturalWidth * s;
      const h = logo.naturalHeight * s;
      ctx.drawImage(logo, box.x + (box.width - w) / 2, box.y + (box.height - h) / 2, w, h);
    }

    if (branding.showCustomText) {
      const cx = words.x + words.width / 2;
      const maxW = words.width - 16;
      const lines = [
        { text: branding.title || "", base: logo ? 52 : 68, weight: 600, alpha: 1 },
        { text: branding.subtitle || "", base: 32, weight: 500, alpha: 0.92 },
        { text: branding.footerText || "", base: 28, weight: 500, alpha: 0.85 },
      ].filter((l) => l.text.trim());
      const sizes = lines.map((l) => fitFontSize(l.text, l.base, maxW, hasThai(l.text)));
      const gap = 14;
      const total = sizes.reduce((a, s) => a + s, 0) + gap * Math.max(0, lines.length - 1);
      let y = words.y + Math.max(0, (words.height - total) / 2);
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = ink;
      lines.forEach((l, i) => {
        ctx.globalAlpha = l.alpha;
        ctx.font = `${l.weight} ${sizes[i]}px ${sans}`;
        ctx.fillText(l.text, cx, y, maxW);
        y += sizes[i] + gap;
      });
      ctx.restore();
    }

    // The code sits on a white square so every phone can read it, with a short line beside it.
    const q = strip.qrSlot;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(q.x - 6, q.y - 6, q.width + 12, q.height + 12);
    const qrCanvas = document.createElement("canvas");
    await QRCode.toCanvas(qrCanvas, guestUrl || "https://189weddingstudio.pages.dev", {
      width: q.width,
      margin: 0,
      color: { dark: "#1F2937", light: "#FFFFFF" },
    });
    ctx.drawImage(qrCanvas, q.x, q.y, q.width, q.height);
    ctx.save();
    ctx.fillStyle = ink;
    ctx.globalAlpha = 0.85;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `500 24px ${sans}`;
    const left = strip.photoSlots[0].x;
    ctx.fillText("สแกนเพื่อรับรูป", left, q.y + q.height / 2, q.x - left - 24);
    ctx.restore();
  }
}

/** Build guest digital strip (single 2x6 cut for dual-strip, or full postcard + optional watermark bar) */
function cutStrip(canvas: HTMLCanvasElement, template: CloudTemplate, branding: CloudBranding) {
  const isPostcard = template.layoutMode === "postcard" || template.strips.length <= 1;
  const stripW = isPostcard ? template.canvasWidth : Math.floor(template.canvasWidth / 2);
  const stripCanvas = document.createElement("canvas");
  stripCanvas.width = stripW;
  stripCanvas.height = template.canvasHeight;
  const sctx = stripCanvas.getContext("2d")!;
  sctx.drawImage(canvas, 0, 0, stripW, template.canvasHeight, 0, 0, stripW, template.canvasHeight);

  const wm = (branding.watermarkText || "").trim();
  if (wm) {
    const barH = 48;
    sctx.fillStyle = "rgba(23, 21, 18, 0.88)";
    sctx.fillRect(0, template.canvasHeight - barH, stripW, barH);
    const fontSize = stripW <= 700 ? 20 : 22;
    sctx.fillStyle = "#F6F2EA";
    sctx.textAlign = "center";
    sctx.textBaseline = "middle";
    sctx.font = `600 ${fontSize}px "IBM Plex Sans Thai", Arial, sans-serif`;
    sctx.fillText(wm, stripW / 2, template.canvasHeight - barH / 2 + 1, stripW - 24);
  }

  return { print: canvas, strip: stripCanvas };
}

export function generateShortUuid(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}`;
}
