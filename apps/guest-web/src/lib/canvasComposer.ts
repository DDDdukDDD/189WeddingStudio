import QRCode from "qrcode";
import type { CloudTemplate } from "./templates";

export type CloudPhotoFilter = "original" | "warm" | "bw" | "fade";

export interface CloudPhotoLab {
  brightness: number; // -30..30
  contrast: number; // -30..30
  warmth: number; // -30..30
  saturation: number; // -50..50
  softGlow: number; // 0..40
}

export const DEFAULT_CLOUD_LAB: CloudPhotoLab = {
  brightness: 0,
  contrast: 0,
  warmth: 0,
  saturation: 0,
  softGlow: 0,
};

export const LAB_PRESETS: Array<{ id: string; label: string; lab: CloudPhotoLab }> = [
  { id: "natural", label: "Natural", lab: { brightness: 0, contrast: 0, warmth: 0, saturation: 0, softGlow: 0 } },
  { id: "korean", label: "Korean Glow", lab: { brightness: 8, contrast: -6, warmth: 4, saturation: -8, softGlow: 20 } },
  { id: "bright", label: "Soft Bright", lab: { brightness: 12, contrast: 4, warmth: 2, saturation: 6, softGlow: 10 } },
  { id: "film", label: "Film Warm", lab: { brightness: 4, contrast: -8, warmth: 16, saturation: -10, softGlow: 6 } },
];

export interface CloudBranding {
  showCustomText: boolean;
  title: string;
  subtitle: string;
  footerText: string;
  watermarkText?: string;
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

async function loadImageUrl(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error(`โหลดรูปไม่สำเร็จ: ${url}`));
    img.src = url;
  });
  return img;
}

function buildCssFilter(filter: CloudPhotoFilter, lab: CloudPhotoLab): string {
  const parts: string[] = [];
  const b = 1 + (lab.brightness || 0) / 100;
  const c = 1 + (lab.contrast || 0) / 100;
  const s = filter === "bw" ? 0 : Math.max(0, 1 + (lab.saturation || 0) / 100);

  if (filter === "bw") {
    parts.push("grayscale(1)", `contrast(${(1.08 * c).toFixed(3)})`, `brightness(${(0.97 * b).toFixed(3)})`);
  } else if (filter === "warm") {
    parts.push("sepia(0.18)", `saturate(${(1.08 * s).toFixed(3)})`, `brightness(${(1.03 * b).toFixed(3)})`, `contrast(${c.toFixed(3)})`);
  } else if (filter === "fade") {
    parts.push(`saturate(${(0.84 * s).toFixed(3)})`, `contrast(${(0.92 * c).toFixed(3)})`, `brightness(${(1.06 * b).toFixed(3)})`);
  } else {
    if (b !== 1) parts.push(`brightness(${b.toFixed(3)})`);
    if (c !== 1) parts.push(`contrast(${c.toFixed(3)})`);
    if (s !== 1) parts.push(`saturate(${s.toFixed(3)})`);
  }

  if (lab.warmth && filter !== "bw") {
    if (lab.warmth > 0) parts.push(`sepia(${(lab.warmth / 100).toFixed(3)})`);
    else parts.push(`hue-rotate(${Math.round(lab.warmth * 0.4)}deg)`);
  }
  return parts.join(" ") || "none";
}

function drawSlotPhoto(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  rect: { x: number; y: number; width: number; height: number },
  fit: "cover" | "contain",
  matteBg: string,
  filter: CloudPhotoFilter,
  lab: CloudPhotoLab
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.width, rect.height);
  ctx.clip();

  ctx.fillStyle = matteBg;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);

  const srcW = img.naturalWidth || rect.width;
  const srcH = img.naturalHeight || rect.height;
  const scale =
    fit === "contain"
      ? Math.min(rect.width / srcW, rect.height / srcH)
      : Math.max(rect.width / srcW, rect.height / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const dx = rect.x + (rect.width - drawW) / 2;
  const dy = rect.y + (rect.height - drawH) / 2;

  ctx.filter = buildCssFilter(filter, lab);
  ctx.drawImage(img, dx, dy, drawW, drawH);

  // Subtle soft wedding glow pass (matches local sharp Photo Lab)
  if ((lab.softGlow || 0) > 0) {
    ctx.globalAlpha = Math.min(0.45, (lab.softGlow / 100) * 0.55);
    ctx.filter = `blur(${Math.max(2, lab.softGlow / 5).toFixed(1)}px) brightness(1.08)`;
    ctx.drawImage(img, dx, dy, drawW, drawH);
  }
  ctx.restore();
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
  const sansStack = '"IBM Plex Sans Thai", "Leelawadee UI", Tahoma, sans-serif';

  ctx.fillStyle = "#1A1917";
  ctx.font = `700 ${titleSize}px ${titleThai ? sansStack : serifStack}`;
  ctx.fillText(title, x, titleY, maxTextW);

  ctx.fillStyle = "#4F4A42";
  ctx.font = `500 ${subSize}px ${sansStack}`;
  ctx.fillText(subtitle, x, subY, maxTextW);

  ctx.fillStyle = "#3E3932";
  ctx.font = `500 ${footerSize}px ${sansStack}`;
  ctx.fillText(footer, x, footerY, maxTextW);

  ctx.restore();
}

export async function composeStripInBrowser(params: {
  template: CloudTemplate;
  photoUrls: string[];
  guestUrl: string;
  fit: "cover" | "contain";
  filter: CloudPhotoFilter;
  photoLab: CloudPhotoLab;
  branding: CloudBranding;
}): Promise<{ printBlob: Blob; stripBlob: Blob; printDataUrl: string; stripDataUrl: string }> {
  const { template, photoUrls, guestUrl, fit, filter, photoLab, branding } = params;
  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {}
  }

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
  const frameImg = await loadImageUrl(template.frameUrl);

  // Draw photos into each strip's slots
  for (const strip of template.strips) {
    const matteBg = strip.textArea?.coverBg || "#FAF7F2";
    for (let i = 0; i < strip.photoSlots.length; i++) {
      const slot = strip.photoSlots[i];
      const url = photoUrls[i % photoUrls.length];
      const img = imgMap.get(url);
      if (img) drawSlotPhoto(ctx, img, slot, fit, matteBg, filter, photoLab);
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

  const printBlob = await canvasToJpegBlob(canvas, 0.94);
  const printDataUrl = canvas.toDataURL("image/jpeg", 0.72);

  // Build guest digital strip (single 2x6 cut for dual-strip, or full postcard + optional watermark bar)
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

  const stripBlob = await canvasToJpegBlob(stripCanvas, 0.92);
  const stripDataUrl = stripCanvas.toDataURL("image/jpeg", 0.78);
  return { printBlob, stripBlob, printDataUrl, stripDataUrl };
}

export function generateShortUuid(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}`;
}
