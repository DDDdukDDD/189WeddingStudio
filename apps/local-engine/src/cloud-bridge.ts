import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { bridgeEnabled, config } from "./config.js";
import { getActiveEvent, getStudioSettings, getTotalPrintedSheetsRaw } from "./db.js";
import { getFtpStatus } from "./ftp-server.js";
import { writePrintPdfFromJpegFile } from "./pdf.js";
import { resolveEffectivePrinter, sendFileToPrinter } from "./printer.js";

let bridgeOnline = false;
let bridgePrintedCount = 0;
let bridgeLastError: string | null = null;
let polling = false;

// Results the cloud has not confirmed yet. A lost connection must not turn a printed job into "failed".
const pendingReports = new Map<string, { status: "printed" | "failed"; errorMsg?: string }>();

async function flushReports(): Promise<void> {
  for (const [jobId, report] of pendingReports) {
    const res = await fetch(`${config.bridge.url}/api/bridge/queue/${jobId}/complete`, {
      method: "POST",
      headers: bridgeHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(report),
    });
    if (!res.ok) throw new Error(`Print report HTTP ${res.status}`);
    pendingReports.delete(jobId);
  }
}

export function getCloudBridgeStatus() {
  return {
    bridgeEnabled,
    bridgeOnline,
    bridgePrintedCount,
    bridgeLastError,
  };
}

function bridgeHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    "x-bridge-key": config.bridge.key,
    ...extra,
  };
}

async function sendHeartbeat(): Promise<void> {
  const printer = resolveEffectivePrinter();
  const settings = getStudioSettings();
  const used = Math.max(0, getTotalPrintedSheetsRaw() - settings.sheetsBaseline);
  const paper = { used, capacity: settings.paperCapacity };
  const ftp = getFtpStatus(settings.ftpEnabled);
  const res = await fetch(`${config.bridge.url}/api/bridge/heartbeat`, {
    method: "POST",
    headers: bridgeHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      printerName: printer.name,
      printerMode: printer.mode,
      paperRemaining: Math.max(0, paper.capacity - paper.used),
      paperCapacity: paper.capacity,
      ftpRunning: ftp.running,
      ftpPort: ftp.port,
      activeEventId: config.bridge.eventId || getActiveEvent().id,
    }),
  });
  if (!res.ok) throw new Error(`Heartbeat HTTP ${res.status}`);
  bridgeOnline = true;
  bridgeLastError = null;
}

async function pollPrintQueue(): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    await flushReports();
    const res = await fetch(`${config.bridge.url}/api/bridge/queue`, {
      headers: bridgeHeaders(),
    });
    if (!res.ok) throw new Error(`Queue poll HTTP ${res.status}`);
    const data = (await res.json()) as { jobs?: Array<any> };
    const jobs = data.jobs || [];

    for (const job of jobs) {
      const claimRes = await fetch(`${config.bridge.url}/api/bridge/queue/${job.id}/claim`, {
        method: "POST",
        headers: bridgeHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ claimedBy: resolveEffectivePrinter().name }),
      });
      if (!claimRes.ok) continue;

      try {
        const fileRes = await fetch(
          `${config.bridge.url}/api/bridge/print-file/${encodeURIComponent(job.strip_uuid)}`,
          { headers: bridgeHeaders() }
        );
        if (!fileRes.ok) throw new Error(`Download print file HTTP ${fileRes.status}`);
        const buf = Buffer.from(await fileRes.arrayBuffer());
        const jpgPath = path.join(config.outputDir, `bridge_${job.strip_uuid}.jpg`);
        const pdfPath = path.join(config.outputDir, `bridge_${job.strip_uuid}.pdf`);
        await fs.promises.writeFile(jpgPath, buf);
        const w = Number(job.width_px || 1200);
        const h = Number(job.height_px || 1800);
        const dpi = Number(job.dpi || 300);
        await writePrintPdfFromJpegFile(jpgPath, pdfPath, w, h, dpi);

        await sendFileToPrinter({
          filePath: pdfPath,
          copies: Math.max(1, Number(job.copies || 1)),
          widthPx: w,
          heightPx: h,
          dpi,
        });

        pendingReports.set(job.id, { status: "printed" });
        bridgePrintedCount++;
        console.log(`[CloudBridge] Printed remote job #${job.strip_uuid} (${job.copies}x)`);
      } catch (err: any) {
        const msg = err?.message || "Bridge print failed";
        bridgeLastError = msg;
        pendingReports.set(job.id, { status: "failed", errorMsg: msg });
        console.warn(`[CloudBridge] Failed job #${job.strip_uuid}:`, msg);
      }
      await flushReports();
    }
  } catch (err: any) {
    bridgeOnline = false;
    bridgeLastError = err?.message || "Bridge connection failed";
  } finally {
    polling = false;
  }
}

export async function relayPhotoToCloudBridge(params: {
  filePath: string;
  filename: string;
  folder?: string;
}): Promise<void> {
  if (!bridgeEnabled || !config.bridge.eventId) return;
  try {
    if (!fs.existsSync(params.filePath)) return;
    const resized = await sharp(params.filePath)
      .rotate()
      .resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();
    const thumb = await sharp(resized)
      .resize({ width: 480, height: 480, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();

    const fd = new FormData();
    fd.append("eventId", config.bridge.eventId);
    fd.append("folder", params.folder || "");
    fd.append("filename", params.filename);
    fd.append("file", new Blob([new Uint8Array(resized)], { type: "image/jpeg" }), params.filename);
    fd.append("thumb", new Blob([new Uint8Array(thumb)], { type: "image/jpeg" }), "thumb.jpg");

    const res = await fetch(`${config.bridge.url}/api/bridge/photos`, {
      method: "POST",
      headers: bridgeHeaders(),
      body: fd,
    });
    if (!res.ok) throw new Error(`Photo relay HTTP ${res.status}`);
    console.log(`[CloudBridge] Relayed camera photo -> ${params.filename}`);
  } catch (err: any) {
    bridgeLastError = err?.message || "Photo relay failed";
    console.warn(`[CloudBridge] Photo relay skipped for ${params.filename}:`, bridgeLastError);
  }
}

export function startCloudBridge(): void {
  if (!bridgeEnabled) {
    console.log("[CloudBridge] Not configured (CLOUD_BRIDGE_URL / CLOUD_BRIDGE_KEY) — Local-First only.");
    return;
  }
  console.log(`[CloudBridge] Enabled -> ${config.bridge.url}`);
  const beat = () =>
    void sendHeartbeat().catch((err: any) => {
      bridgeOnline = false;
      bridgeLastError = err?.message || "Heartbeat failed";
    });
  beat();
  setInterval(beat, 15_000);
  setInterval(() => void pollPrintQueue(), 4_000);
}
