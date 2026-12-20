import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import QRCode from "qrcode";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { PrinterDeviceInfo, PrintStatus } from "@backdrop/shared";
import { config } from "./config.js";
import { getStudioSettings, updatePrintStatus } from "./db.js";
import { buildJpegPdfBuffer, writePrintPdfFromJpegFile } from "./pdf.js";

const execFileAsync = promisify(execFile);

interface PrintTask {
  jobId: string;
  filePath: string;
  copies: number;
  widthPx?: number;
  heightPx?: number;
  dpi?: number;
}

export function resolveEffectivePrinter(): { name: string; mode: "hardware" | "mock" } {
  const override = getStudioSettings().printerOverride;
  if (override === "mock") {
    return { name: "MOCK_PRINTER", mode: "mock" };
  }
  const effective = override || config.printerName;
  if (!effective) {
    return { name: "MOCK_PRINTER", mode: "mock" };
  }
  return { name: effective, mode: "hardware" };
}

export async function listSystemPrinters(): Promise<PrinterDeviceInfo[]> {
  if (process.platform !== "win32") return [];
  try {
    const mod: any = await import("pdf-to-printer");
    const getPrinters = mod.getPrinters ?? mod.default?.getPrinters;
    if (typeof getPrinters !== "function") return [];
    const printers = (await getPrinters()) as Array<{
      name: string;
      deviceId: string;
      paperSizes?: string[];
    }>;
    return printers.map((p) => ({
      name: p.name,
      deviceId: p.deviceId,
      paperSizes: p.paperSizes || [],
    }));
  } catch (err) {
    console.warn("[Printer] Unable to enumerate system printers:", err);
    return [];
  }
}

export async function sendFileToPrinter(params: {
  filePath: string;
  copies: number;
  widthPx: number;
  heightPx: number;
  dpi: number;
}): Promise<{ printerName: string; mode: "hardware" | "mock" }> {
  const { name, mode } = resolveEffectivePrinter();
  if (mode === "mock") {
    await new Promise((r) => setTimeout(r, 450));
    console.log(`[Printer:MOCK] Printed ${params.copies}x -> ${path.basename(params.filePath)}`);
    return { printerName: name, mode };
  }

  if (process.platform === "win32") {
    let target = params.filePath;
    if (!target.toLowerCase().endsWith(".pdf")) {
      const pdfPath = target.replace(/\.(jpe?g|png)$/i, ".pdf");
      if (!fs.existsSync(pdfPath) && fs.existsSync(target)) {
        await writePrintPdfFromJpegFile(
          target,
          pdfPath,
          params.widthPx,
          params.heightPx,
          params.dpi
        );
      }
      target = fs.existsSync(pdfPath) ? pdfPath : target;
    }

    const isLandscape = params.widthPx > params.heightPx;
    const mod: any = await import("pdf-to-printer");
    const print = mod.print ?? mod.default?.print;
    if (typeof print !== "function") {
      throw new Error("pdf-to-printer export missing in Node runtime");
    }
    await print(target, {
      printer: name,
      copies: params.copies,
      orientation: isLandscape ? "landscape" : "portrait",
      scale: "noscale",
      monochrome: false,
      silent: true,
      ...(config.paperSize ? { paperSize: config.paperSize } : {}),
    });
    console.log(`[Printer:WIN:${name}] Printed ${params.copies}x -> ${path.basename(target)}`);
  } else {
    await execFileAsync("lp", [
      "-d",
      name,
      "-n",
      String(params.copies),
      "-o",
      "media=4x6",
      "-o",
      "fit-to-page",
      params.filePath,
    ]);
  }
  return { printerName: name, mode };
}

export async function runCalibrationTestPrint(params: {
  widthPx: number;
  heightPx: number;
  dpi: number;
  albumUrl: string;
}): Promise<{ printerName: string; mode: "hardware" | "mock"; pdfPath: string; jpgPath: string }> {
  const { widthPx, heightPx, dpi, albumUrl } = params;
  const isLandscape = widthPx > heightPx;
  const effective = resolveEffectivePrinter();
  const safePrinter = effective.name
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  const graySteps = [15, 55, 95, 135, 175, 215, 245];
  const colorSwatches = [
    { hex: "#F2D7C2", label: "Skin Light" },
    { hex: "#D9A98A", label: "Skin Warm" },
    { hex: "#A68449", label: "Champagne" },
    { hex: "#1F2937", label: "Deep Ink" },
    { hex: "#10B981", label: "OK Green" },
  ];

  const pad = 48;
  const innerW = widthPx - pad * 2;
  const swW = Math.floor(innerW / colorSwatches.length);
  const grW = Math.floor(innerW / graySteps.length);
  const qrSize = 210;
  const qrBuf = await QRCode.toBuffer(albumUrl, {
    type: "png",
    width: qrSize,
    margin: 1,
    color: { dark: "#1A1917", light: "#FFFFFF" },
  });

  const graySvg = graySteps
    .map(
      (v, i) =>
        `<rect x="${pad + i * grW}" y="${isLandscape ? 540 : 880}" width="${grW - 6}" height="90" fill="rgb(${v},${v},${v})" stroke="#E4DFD5" stroke-width="1"/>`
    )
    .join("");
  const swatchSvg = colorSwatches
    .map(
      (s, i) =>
        `<rect x="${pad + i * swW}" y="${isLandscape ? 410 : 720}" width="${swW - 8}" height="100" fill="${s.hex}" rx="6"/>
         <text x="${pad + i * swW + (swW - 8) / 2}" y="${isLandscape ? 526 : 842}" text-anchor="middle" font-family="Arial, sans-serif" font-size="18" fill="#4F4A42">${s.label}</text>`
    )
    .join("");

  const cutGuide = isLandscape
    ? ""
    : `<line x1="${widthPx / 2}" y1="0" x2="${widthPx / 2}" y2="${heightPx}" stroke="#EF4444" stroke-width="2.5" stroke-dasharray="16,12" opacity="0.65"/>
       <text x="${widthPx / 2 + 12}" y="78" font-family="Arial, sans-serif" font-size="22" font-weight="700" fill="#DC2626">2x6 CUT LINE</text>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}">
    <rect width="${widthPx}" height="${heightPx}" fill="#FAF7F2"/>
    ${cutGuide}
    <rect x="4" y="4" width="${widthPx - 8}" height="${heightPx - 8}" fill="none" stroke="#1A1917" stroke-width="4"/>
    <rect x="${pad}" y="${pad}" width="${widthPx - pad * 2}" height="${heightPx - pad * 2}" fill="none" stroke="#A68449" stroke-width="2" stroke-dasharray="10,8"/>
    <text x="${pad + 12}" y="${isLandscape ? 130 : 190}" font-family="Georgia, serif" font-size="56" font-weight="700" fill="#1A1917">CALIBRATION TEST</text>
    <text x="${pad + 12}" y="${isLandscape ? 190 : 255}" font-family="'IBM Plex Sans Thai','Leelawadee UI','Tahoma',Arial,sans-serif" font-size="30" fill="#3E3932">ทดสอบความคมชัดภาษาไทย • ระยะตัดขอบ • สีผิว</text>
    <text x="${pad + 12}" y="${isLandscape ? 245 : 320}" font-family="Arial, sans-serif" font-size="24" fill="#6E6A63">Printer: ${safePrinter}</text>
    <text x="${pad + 12}" y="${isLandscape ? 285 : 362}" font-family="Arial, sans-serif" font-size="24" fill="#6E6A63">Canvas: ${widthPx}×${heightPx} px @ ${dpi} DPI (${(widthPx / dpi).toFixed(1)}×${(heightPx / dpi).toFixed(1)} in)</text>
    <text x="${pad + 12}" y="${isLandscape ? 325 : 404}" font-family="Arial, sans-serif" font-size="22" fill="#6E6A63">Time: ${new Date().toLocaleString("en-GB")}</text>
    <text x="${pad + 12}" y="${isLandscape ? 385 : 685}" font-family="Arial, sans-serif" font-size="22" font-weight="700" fill="#1A1917">COLOR &amp; SKIN-TONE CHECK</text>
    ${swatchSvg}
    ${graySvg}
    <text x="${pad + 12}" y="${isLandscape ? heightPx - 125 : heightPx - 210}" font-family="'IBM Plex Sans Thai','Leelawadee UI','Tahoma',Arial,sans-serif" font-size="28" font-weight="600" fill="#1A1917">สแกน QR เพื่อทดสอบ Wi-Fi หน้างาน</text>
    <text x="${pad + 12}" y="${isLandscape ? heightPx - 80 : heightPx - 160}" font-family="Arial, sans-serif" font-size="20" fill="#6E6A63">${albumUrl}</text>
    <text x="${pad + 12}" y="${isLandscape ? heightPx - 45 : heightPx - 115}" font-family="Arial, sans-serif" font-size="18" fill="#8B8275">Edge black line must be near paper edge. Dashed gold box = safe area.</text>
  </svg>`;

  const jpgPath = path.join(config.outputDir, "calibration_test.jpg");
  const pdfPath = path.join(config.outputDir, "calibration_test.pdf");

  const jpegBuffer = await sharp(Buffer.from(svg))
    .composite([
      {
        input: qrBuf,
        left: widthPx - pad - qrSize - 10,
        top: heightPx - pad - qrSize - 10,
      },
    ])
    .toColorspace("srgb")
    .withMetadata({ density: dpi })
    .jpeg({ quality: 95, progressive: false })
    .toBuffer();

  await fs.promises.writeFile(jpgPath, jpegBuffer);
  await fs.promises.writeFile(
    pdfPath,
    buildJpegPdfBuffer({ jpegBuffer, widthPx, heightPx, dpi })
  );

  const sent = await sendFileToPrinter({
    filePath: pdfPath,
    copies: 1,
    widthPx,
    heightPx,
    dpi,
  });

  return { ...sent, pdfPath, jpgPath };
}

export class PrintQueue {
  private queue: PrintTask[] = [];
  private processing = false;
  private onStatusChange: (jobId: string, status: PrintStatus) => void;

  constructor(onStatusChange: (jobId: string, status: PrintStatus) => void) {
    this.onStatusChange = onStatusChange;
  }

  enqueue(task: PrintTask): void {
    this.queue.push(task);
    this.processNext();
  }

  private async processNext(): Promise<void> {
    if (this.processing) return;
    const task = this.queue.shift();
    if (!task) return;

    this.processing = true;
    updatePrintStatus(task.jobId, "printing");
    this.onStatusChange(task.jobId, "printing");

    try {
      const sent = await sendFileToPrinter({
        filePath: task.filePath,
        copies: task.copies,
        widthPx: task.widthPx || 1200,
        heightPx: task.heightPx || 1800,
        dpi: task.dpi || 300,
      });
      const finalStatus: PrintStatus = sent.mode === "mock" ? "mock_printed" : "printed";
      updatePrintStatus(task.jobId, finalStatus);
      this.onStatusChange(task.jobId, finalStatus);
    } catch (err: any) {
      console.error(`[Printer] Error printing job ${task.jobId}:`, err);
      updatePrintStatus(task.jobId, "failed", err?.message || "Print failed");
      this.onStatusChange(task.jobId, "failed");
    } finally {
      this.processing = false;
      this.processNext();
    }
  }
}
