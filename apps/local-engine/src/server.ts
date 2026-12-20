import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import express from "express";
import cors from "cors";
import sharp from "sharp";
import { Server as SocketIOServer } from "socket.io";
import { v4 as uuidv4 } from "uuid";
import {
  buildGuestPhotoUrl,
  type EventProfile,
  type HealthStatus,
  type PhotoFilter,
  type PhotoLabSettings,
  type SlotAdjustment,
  type SlotRect,
  type StudioSettings,
  type TemplateConfig,
} from "@backdrop/shared";
import {
  cloudEnabled,
  config,
  ensureRuntimeDirs,
  getLanIp,
  listTemplates,
  loadTemplate,
} from "./config.js";
import {
  archivePrintJob,
  checkpointDb,
  createEvent,
  getActiveEvent,
  getAlbumAnalytics,
  getDbFilePath,
  getEventById,
  getPrintFilePath,
  getPrintJobById,
  getPrintJobByUuid,
  getQueueCounts,
  getRawPhotoFilePathById,
  getRawPhotosByIds,
  getStudioSettings,
  getTotalPrintedSheetsRaw,
  incrementJobMetric,
  initDb,
  insertPrintJob,
  listEvents,
  listPrintJobs,
  listRawPhotos,
  recoverPrintJobs,
  resetFailedUploads,
  resetSessionTables,
  setRawPhotoHidden,
  updateEvent,
  updatePrintStatus,
  updateStudioSettings,
} from "./db.js";
import { startWatchFolder } from "./watcher.js";
import { composeStripJob } from "./composer.js";
import {
  listSystemPrinters,
  PrintQueue,
  resolveEffectivePrinter,
  runCalibrationTestPrint,
} from "./printer.js";
import { startCloudSyncWorker, triggerImmediateSync } from "./uploader.js";
import { configureFtpServer, getFtpStatus } from "./ftp-server.js";
import { deleteLutById, listLuts, saveLutFile } from "./lut.js";
import { buildZipBuffer } from "./zip.js";

ensureRuntimeDirs();
initDb();

const app = express();
app.use(cors());
app.use(express.json({ limit: "30mb" }));

const server = http.createServer(app);
const io = new SocketIOServer(server, {
  cors: { origin: "*" },
});

const lanIp = getLanIp();

function escapeHtml(s: string): string {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getActiveTemplate() {
  const settings = getStudioSettings();
  return loadTemplate(settings.activeTemplateId);
}

function getPaperCounters() {
  const settings = getStudioSettings();
  const raw = getTotalPrintedSheetsRaw();
  const used = Math.max(0, raw - settings.sheetsBaseline);
  return { used, capacity: settings.paperCapacity };
}

function getFreeDiskGb(): number | null {
  try {
    const stat = fs.statfsSync(config.dataDir);
    return Number(((stat.bavail * stat.bsize) / (1024 ** 3)).toFixed(1));
  } catch {
    return null;
  }
}

function buildHealthPayload(): HealthStatus {
  const activeEvent = getActiveEvent();
  const counts = getQueueCounts(activeEvent.id);
  const paper = getPaperCounters();
  const settings = getStudioSettings();
  const printer = resolveEffectivePrinter();
  const ftp = getFtpStatus(settings.ftpEnabled);
  const analytics = getAlbumAnalytics(activeEvent.id);
  return {
    watchDir: config.watchDir,
    watcherReady: watcher.isReady(),
    printerName: printer.name,
    printerMode: printer.mode,
    cloudEnabled,
    pendingUploads: counts.pendingUploads,
    failedUploads: counts.failedUploads,
    pendingPrints: counts.pendingPrints,
    awaitingApprovalCount: counts.awaitingApproval,
    totalPrintedSheets: paper.used,
    paperCapacity: paper.capacity,
    activeTemplateId: settings.activeTemplateId,
    activeEventId: activeEvent.id,
    activeEventName: activeEvent.name,
    ftpRunning: ftp.running,
    ftpPort: ftp.port,
    ftpUploads: ftp.uploadsReceived,
    totalScans: analytics.totalScans,
    totalDownloads: analytics.totalDownloads,
    freeDiskGb: getFreeDiskGb(),
    lanIp,
    enginePort: config.port,
  };
}

// Static media routes
app.use("/media/thumbs", express.static(path.join(config.dataDir, "thumbs")));
app.use("/media/strips", express.static(path.join(config.dataDir, "strips")));
app.use("/media/prints", express.static(config.outputDir));

app.get("/media/frame", (_req, res) => {
  try {
    const { framePath } = getActiveTemplate();
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(framePath);
  } catch (err: any) {
    res.status(404).json({ error: err?.message || "Frame not found" });
  }
});

app.get("/media/templates/:id/frame", (req, res) => {
  try {
    const { framePath } = loadTemplate(req.params.id);
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(framePath);
  } catch {
    res.status(404).json({ error: "Template frame not found" });
  }
});

app.get("/media/raw/:id", (req, res) => {
  const filePath = getRawPhotoFilePathById(req.params.id);
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: "Raw photo not found" });
  }
  if (req.query.download === "1") {
    res.download(filePath, `photo_${req.params.id.slice(0, 8)}.jpg`);
    return;
  }
  res.sendFile(filePath);
});

const printQueue = new PrintQueue((jobId, _status) => {
  io.emit("job:updated", getPrintJobById(jobId));
});

const watcher = startWatchFolder((photo) => {
  io.emit("photo:new", photo);
});

startCloudSyncWorker((jobId, _status) => {
  io.emit("job:updated", getPrintJobById(jobId));
});

// Boot Camera FTP Hub if enabled
{
  const st = getStudioSettings();
  void configureFtpServer({
    enabled: st.ftpEnabled,
    port: st.ftpPort,
    username: st.ftpUser,
    password: st.ftpPass,
  });
}

// Recover pending print jobs safely on startup
const recoverable = recoverPrintJobs();
if (recoverable.length > 0) {
  console.log(`[Printer] Re-enqueuing ${recoverable.length} pending job(s) from DB.`);
  for (const job of recoverable) {
    const pdfPath = job.filePath.replace(/\.(jpe?g|png)$/i, ".pdf");
    printQueue.enqueue({
      jobId: job.id,
      filePath: fs.existsSync(pdfPath) ? pdfPath : job.filePath,
      copies: job.copies,
    });
  }
}

// ==================== REST API ====================
app.get("/api/health", (_req, res) => {
  res.json(buildHealthPayload());
});

app.get("/api/analytics", (req, res) => {
  const eventId =
    typeof req.query.eventId === "string" ? req.query.eventId : getActiveEvent().id;
  res.json(getAlbumAnalytics(eventId));
});

app.get("/api/ftp/status", (_req, res) => {
  const st = getStudioSettings();
  res.json(getFtpStatus(st.ftpEnabled));
});

// Multi-Event APIs
app.get("/api/events", (_req, res) => {
  res.json({
    activeEventId: getActiveEvent().id,
    events: listEvents(),
  });
});

app.post("/api/events", (req, res) => {
  try {
    const created = createEvent(req.body || {});
    if (req.body?.activate !== false) {
      const st = updateStudioSettings({
        activeEventId: created.id,
        branding: {
          title: created.name,
          subtitle: created.dateText,
          footerText: "SCAN QR TO SAVE",
          showCustomText: getStudioSettings().branding.showCustomText,
        },
      });
      io.emit("settings:updated", st);
      io.emit("event:changed", created);
    }
    res.status(201).json(created);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Create event failed" });
  }
});

app.put("/api/events/:id", (req, res) => {
  const updated = updateEvent(req.params.id, req.body as Partial<EventProfile>);
  if (!updated) return res.status(404).json({ error: "Event not found" });
  io.emit("event:changed", updated);
  res.json(updated);
});

app.post("/api/events/:id/activate", (req, res) => {
  const target = getEventById(req.params.id);
  if (!target) return res.status(404).json({ error: "Event not found" });
  const st = updateStudioSettings({ activeEventId: target.id });
  io.emit("settings:updated", st);
  io.emit("event:changed", target);
  res.json({ ok: true, activeEvent: target, settings: st });
});

app.get("/api/templates", (_req, res) => {
  res.json(listTemplates());
});

// ==================== VISUAL FRAME BUILDER API ====================
app.post("/api/templates", async (req, res) => {
  try {
    const {
      name,
      description,
      layoutMode = "postcard",
      frameDataUrl,
      photoSlots,
      qrSlot,
      textArea,
      activate = true,
    } = req.body as {
      name?: string;
      description?: string;
      layoutMode?: "dual-strip" | "postcard";
      frameDataUrl?: string;
      photoSlots?: SlotRect[];
      qrSlot?: SlotRect;
      textArea?: { x: number; y: number; width: number; height: number; align?: "left" | "center"; coverBg?: string };
      activate?: boolean;
    };

    if (!name?.trim() || !frameDataUrl || !Array.isArray(photoSlots) || photoSlots.length === 0 || !qrSlot) {
      return res.status(400).json({ error: "กรุณาระบุชื่อกรอบ อัปโหลด PNG และกำหนดช่องรูป + QR ให้ครบ" });
    }

    const match = frameDataUrl.match(/^data:image\/png;base64,(.+)$/i);
    if (!match) {
      return res.status(400).json({ error: "รองรับเฉพาะไฟล์กรอบ .png (พื้นหลังโปร่งใส)" });
    }

    const pngBuf = Buffer.from(match[1], "base64");
    const meta = await sharp(pngBuf).metadata();
    const canvasWidth = meta.width || 1200;
    const canvasHeight = meta.height || 1800;

    // Auto-sample background color near bottom-left if textArea exists and coverBg not provided
    let sampledBg = "#FAF7F2";
    if (textArea?.coverBg) {
      sampledBg = textArea.coverBg;
    } else {
      try {
        const sx = Math.min(canvasWidth - 1, Math.max(0, (textArea?.x ?? 20) + 8));
        const sy = Math.min(canvasHeight - 1, Math.max(0, (textArea?.y ?? canvasHeight - 40) + 8));
        const px = await sharp(pngBuf).extract({ left: sx, top: sy, width: 1, height: 1 }).raw().toBuffer();
        if (px.length >= 3) {
          sampledBg = "#" + [px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
        }
      } catch {
        // default ivory
      }
    }

    const safeSlug = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 28);
    const id = `custom-${safeSlug || "frame"}-${Date.now().toString(36).slice(-4)}`;
    const tplDir = path.join(config.templatesDir, id);
    fs.mkdirSync(tplDir, { recursive: true });
    await fs.promises.writeFile(path.join(tplDir, "frame.png"), pngBuf);

    const clampRect = (r: SlotRect): SlotRect => ({
      x: Math.max(0, Math.round(r.x)),
      y: Math.max(0, Math.round(r.y)),
      width: Math.max(20, Math.round(r.width)),
      height: Math.max(20, Math.round(r.height)),
    });

    const leftSlots = photoSlots.map(clampRect);
    const leftQr = clampRect(qrSlot);
    const leftText = textArea
      ? {
          ...clampRect(textArea),
          align: textArea.align || "left",
          coverBg: sampledBg,
        }
      : undefined;

    const strips: TemplateConfig["strips"] =
      layoutMode === "dual-strip"
        ? [
            { photoSlots: leftSlots, qrSlot: leftQr, textArea: leftText },
            {
              photoSlots: leftSlots.map((r) => ({ ...r, x: r.x + Math.round(canvasWidth / 2) })),
              qrSlot: { ...leftQr, x: leftQr.x + Math.round(canvasWidth / 2) },
              textArea: leftText
                ? { ...leftText, x: leftText.x + Math.round(canvasWidth / 2) }
                : undefined,
            },
          ]
        : [{ photoSlots: leftSlots, qrSlot: leftQr, textArea: leftText }];

    const tpl: TemplateConfig = {
      id,
      name: name.trim(),
      description:
        description?.trim() ||
        (layoutMode === "dual-strip"
          ? `กรอบคู่ 2×6 กำหนดเอง (${leftSlots.length} รูป)`
          : `กรอบเดี่ยว 4×6 กำหนดเอง (${leftSlots.length} รูป)`),
      layoutMode,
      canvasWidth,
      canvasHeight,
      dpi: 300,
      photosRequired: leftSlots.length,
      frameFile: "frame.png",
      strips,
    };

    await fs.promises.writeFile(
      path.join(tplDir, "template.json"),
      JSON.stringify(tpl, null, 2),
      "utf-8"
    );

    if (activate) {
      const updated = updateStudioSettings({ activeTemplateId: id });
      io.emit("settings:updated", updated);
    }
    io.emit("templates:updated", listTemplates());
    res.status(201).json({ ...tpl, frameUrl: `/media/templates/${id}/frame` });
  } catch (err: any) {
    console.error("[Templates] Create failed:", err);
    res.status(500).json({ error: err?.message || "Failed to save template" });
  }
});

app.delete("/api/templates/:id", (req, res) => {
  const safeId = path.basename(req.params.id);
  if (!safeId.startsWith("custom-")) {
    return res.status(400).json({ error: "ไม่สามารถลบเทมเพลตมาตรฐานของระบบได้" });
  }
  const tplDir = path.join(config.templatesDir, safeId);
  if (!fs.existsSync(tplDir)) {
    return res.status(404).json({ error: "ไม่พบเทมเพลตนี้" });
  }
  fs.rmSync(tplDir, { recursive: true, force: true });
  const settings = getStudioSettings();
  if (settings.activeTemplateId === safeId) {
    const updated = updateStudioSettings({ activeTemplateId: "wedding-classic" });
    io.emit("settings:updated", updated);
  }
  io.emit("templates:updated", listTemplates());
  res.json({ ok: true });
});

// ==================== .CUBE LUT PRESET API ====================
app.get("/api/luts", (_req, res) => {
  res.json(listLuts());
});

app.post("/api/luts", (req, res) => {
  try {
    const { filename, content } = req.body as { filename?: string; content?: string };
    if (!filename || !content) {
      return res.status(400).json({ error: "filename and content required" });
    }
    const saved = saveLutFile(filename, content);
    res.status(201).json(saved);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "ไม่สามารถอ่านไฟล์ .cube ได้" });
  }
});

app.delete("/api/luts/:id", (req, res) => {
  const ok = deleteLutById(req.params.id);
  if (!ok) return res.status(404).json({ error: "LUT not found" });
  const settings = getStudioSettings();
  if (settings.activeLutId === req.params.id) {
    const updated = updateStudioSettings({ activeLutId: "" });
    io.emit("settings:updated", updated);
  }
  res.json({ ok: true });
});

app.get("/api/template", (_req, res) => {
  try {
    res.json(getActiveTemplate().template);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Template load failed" });
  }
});

app.get("/api/settings", (_req, res) => {
  res.json(getStudioSettings());
});

app.put("/api/settings", async (req, res) => {
  try {
    const patch = req.body as Partial<StudioSettings>;
    if (patch.activeTemplateId) {
      loadTemplate(patch.activeTemplateId);
    }
    const prev = getStudioSettings();
    const updated = updateStudioSettings(patch);

    // Reconfigure FTP server live if FTP settings changed
    if (
      prev.ftpEnabled !== updated.ftpEnabled ||
      prev.ftpPort !== updated.ftpPort ||
      prev.ftpUser !== updated.ftpUser ||
      prev.ftpPass !== updated.ftpPass
    ) {
      await configureFtpServer({
        enabled: updated.ftpEnabled,
        port: updated.ftpPort,
        username: updated.ftpUser,
        password: updated.ftpPass,
      });
    }

    io.emit("settings:updated", updated);
    res.json(updated);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Invalid settings" });
  }
});

app.post("/api/settings/reset-paper", (_req, res) => {
  const baseline = getTotalPrintedSheetsRaw();
  const updated = updateStudioSettings({ sheetsBaseline: baseline });
  io.emit("settings:updated", updated);
  res.json(updated);
});

app.get("/api/printers", async (_req, res) => {
  const printers = await listSystemPrinters();
  const effective = resolveEffectivePrinter();
  res.json({
    activePrinter: effective.name,
    mode: effective.mode,
    envDefaultPrinter: config.printerName || "",
    printers,
  });
});

app.post("/api/printers/test", async (_req, res) => {
  try {
    const { template } = getActiveTemplate();
    const albumUrl = `http://${lanIp}:${config.port}/album`;
    const result = await runCalibrationTestPrint({
      widthPx: template.canvasWidth,
      heightPx: template.canvasHeight,
      dpi: template.dpi,
      albumUrl,
    });
    res.json({
      ok: true,
      printerName: result.printerName,
      mode: result.mode,
      jpgUrl: `/media/prints/calibration_test.jpg?t=${Date.now()}`,
      pdfUrl: `/media/prints/calibration_test.pdf?t=${Date.now()}`,
    });
  } catch (err: any) {
    console.error("[Printer] Calibration test print failed:", err);
    res.status(500).json({ error: err?.message || "Test print failed" });
  }
});

app.post("/api/photos/upload", async (req, res) => {
  try {
    const { filename, dataUrl } = req.body as { filename?: string; dataUrl?: string };
    if (!filename || !dataUrl) {
      return res.status(400).json({ error: "filename and dataUrl required" });
    }
    const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i);
    if (!match) {
      return res.status(400).json({ error: "รองรับเฉพาะไฟล์ JPG, PNG หรือ WEBP" });
    }
    const ext = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
    const baseClean = path
      .basename(filename)
      .replace(/\.[^.]+$/, "")
      .replace(/[^a-zA-Z0-9_\u0E00-\u0E7F-]/g, "_")
      .slice(0, 60);
    const outName = `${Date.now()}_${baseClean || "photo"}.${ext}`;
    const destPath = path.join(config.watchDir, outName);
    const buf = Buffer.from(match[2], "base64");
    await fs.promises.writeFile(destPath, buf);
    res.status(201).json({ ok: true, filename: outName });
  } catch (err: any) {
    console.error("[Upload] Error:", err);
    res.status(500).json({ error: err?.message || "Upload failed" });
  }
});

function createSessionBackup(): { backupDir: string; stripsCopied: number } {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const backupDir = path.join(config.dataDir, "..", "backups", stamp);
  const stripsBackupDir = path.join(backupDir, "strips");
  fs.mkdirSync(stripsBackupDir, { recursive: true });

  checkpointDb();
  const dbFile = getDbFilePath();
  if (fs.existsSync(dbFile)) {
    fs.copyFileSync(dbFile, path.join(backupDir, "backdrop.sqlite"));
  }

  const stripsSrc = path.join(config.dataDir, "strips");
  let stripsCopied = 0;
  if (fs.existsSync(stripsSrc)) {
    for (const file of fs.readdirSync(stripsSrc)) {
      if (/\.(jpe?g|png)$/i.test(file)) {
        fs.copyFileSync(path.join(stripsSrc, file), path.join(stripsBackupDir, file));
        stripsCopied++;
      }
    }
  }
  return { backupDir, stripsCopied };
}

app.post("/api/system/backup", (_req, res) => {
  try {
    const result = createSessionBackup();
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Backup failed" });
  }
});

app.post("/api/system/reset-session", (_req, res) => {
  try {
    const backup = createSessionBackup();
    const reset = resetSessionTables();
    io.emit("session:reset", reset);
    io.emit("settings:updated", getStudioSettings());
    res.json({ ok: true, backup, reset });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Reset session failed" });
  }
});

app.get("/api/photos", (req, res) => {
  const includeHidden = req.query.includeHidden === "true";
  const eventId =
    typeof req.query.eventId === "string" ? req.query.eventId : getActiveEvent().id;
  res.json(listRawPhotos(1000, includeHidden, eventId));
});

app.patch("/api/photos/:id/hidden", (req, res) => {
  const hidden = Boolean(req.body?.hidden);
  const updated = setRawPhotoHidden(req.params.id, hidden);
  if (!updated) return res.status(404).json({ error: "Photo not found" });
  io.emit("photo:updated", updated);
  res.json(updated);
});

app.get("/api/jobs", (req, res) => {
  const eventId =
    typeof req.query.eventId === "string" ? req.query.eventId : getActiveEvent().id;
  res.json(listPrintJobs(500, eventId));
});

const ALLOWED_FILTERS = new Set<PhotoFilter>(["original", "warm", "bw", "fade"]);

app.post("/api/jobs/compose", async (req, res) => {
  try {
    const {
      photoIds,
      copies = 1,
      shouldPrint = true,
      awaitApproval = false,
      createdBy = "operator",
      templateId,
      filter = "original",
      photoLab,
      lutId,
      adjustments = [],
    } = req.body as {
      photoIds: string[];
      copies?: number;
      shouldPrint?: boolean;
      awaitApproval?: boolean;
      createdBy?: string;
      templateId?: string;
      filter?: PhotoFilter;
      photoLab?: PhotoLabSettings;
      lutId?: string;
      adjustments?: SlotAdjustment[];
    };

    if (!Array.isArray(photoIds) || photoIds.length === 0) {
      return res.status(400).json({ error: "photoIds must be a non-empty array" });
    }

    const photos = getRawPhotosByIds(photoIds);
    if (photos.length === 0) {
      return res.status(404).json({ error: "Selected photos not found" });
    }

    const settings = getStudioSettings();
    const activeEvent = getActiveEvent();
    const { template, framePath } = loadTemplate(templateId || settings.activeTemplateId);
    const safeFilter: PhotoFilter = ALLOWED_FILTERS.has(filter) ? filter : "original";
    const effectiveLab: PhotoLabSettings = photoLab || settings.photoLab;

    const id = uuidv4();
    const uuid = uuidv4().slice(0, 12);
    const localBase = `http://${lanIp}:${config.port}`;
    const localGuestUrl = buildGuestPhotoUrl(localBase, uuid);
    const guestUrl = config.publicBaseUrl
      ? buildGuestPhotoUrl(config.publicBaseUrl, uuid)
      : localGuestUrl;

    const { printFilePath, printPdfPath, stripFilePath } = await composeStripJob({
      uuid,
      photoPaths: photos.map((p) => p.filePath),
      guestUrl,
      template,
      framePath,
      filter: safeFilter,
      photoLab: effectiveLab,
      lutId: lutId !== undefined ? lutId : settings.activeLutId,
      adjustments: Array.isArray(adjustments) ? adjustments : [],
      branding: settings.branding,
      digitalWatermarkText: activeEvent.watermarkEnabled ? activeEvent.studioCredit : undefined,
    });

    const safeCopies = Math.max(1, Math.min(10, Number(copies) || 1));
    const needsApproval = Boolean(awaitApproval && !settings.autoPrintCowork);

    const job = insertPrintJob({
      id,
      uuid,
      photoIds,
      copies: safeCopies,
      printFile: printFilePath,
      stripFile: stripFilePath,
      guestUrl,
      localGuestUrl,
      printStatus: needsApproval
        ? "awaiting_approval"
        : shouldPrint
        ? "pending"
        : "mock_printed",
      uploadStatus: cloudEnabled ? "pending" : "skipped",
      templateId: template.id,
      eventId: activeEvent.id,
      filter: safeFilter,
      createdBy: createdBy === "cowork" ? "cowork" : "operator",
      createdAt: new Date().toISOString(),
    });

    io.emit("job:created", job);

    if (shouldPrint && !needsApproval) {
      printQueue.enqueue({
        jobId: job.id,
        filePath: printPdfPath,
        copies: job.copies,
        widthPx: template.canvasWidth,
        heightPx: template.canvasHeight,
        dpi: template.dpi,
      });
    }

    if (cloudEnabled) {
      triggerImmediateSync();
    }

    res.status(201).json(job);
  } catch (err: any) {
    console.error("[API] Compose error:", err);
    res.status(500).json({ error: err?.message || "Compose failed" });
  }
});

app.post("/api/jobs/:id/approve", (req, res) => {
  const { id } = req.params;
  const job = getPrintJobById(id);
  if (!job) return res.status(404).json({ error: "Job not found" });
  const filePath = getPrintFilePath(id);
  if (!filePath) return res.status(404).json({ error: "Print file missing" });

  const { template } = loadTemplate(job.templateId || getStudioSettings().activeTemplateId);
  const pdfPath = filePath.replace(/\.(jpe?g|png)$/i, ".pdf");
  updatePrintStatus(id, "pending");
  const updated = getPrintJobById(id);
  io.emit("job:updated", updated);

  printQueue.enqueue({
    jobId: id,
    filePath: fs.existsSync(pdfPath) ? pdfPath : filePath,
    copies: job.copies,
    widthPx: template.canvasWidth,
    heightPx: template.canvasHeight,
    dpi: template.dpi,
  });
  res.json({ ok: true, job: updated });
});

app.post("/api/jobs/:id/reprint", (req, res) => {
  const { id } = req.params;
  const copies = Math.max(1, Math.min(10, Number(req.body?.copies) || 1));
  const filePath = getPrintFilePath(id);
  if (!filePath) return res.status(404).json({ error: "Job not found" });

  const job = getPrintJobById(id);
  const { template } = loadTemplate(job?.templateId || getStudioSettings().activeTemplateId);
  const pdfPath = filePath.replace(/\.(jpe?g|png)$/i, ".pdf");

  printQueue.enqueue({
    jobId: id,
    filePath: fs.existsSync(pdfPath) ? pdfPath : filePath,
    copies,
    widthPx: template.canvasWidth,
    heightPx: template.canvasHeight,
    dpi: template.dpi,
  });
  res.json({ ok: true, id, copies });
});

app.delete("/api/jobs/:id", (req, res) => {
  const ok = archivePrintJob(req.params.id);
  if (!ok) return res.status(404).json({ error: "Job not found" });
  io.emit("job:archived", req.params.id);
  res.json({ ok: true });
});

app.post("/api/sync/retry", (_req, res) => {
  const resetCount = resetFailedUploads();
  if (cloudEnabled) triggerImmediateSync();
  res.json({ ok: true, resetCount, cloudEnabled });
});

// Tracked strip download endpoint (increments download analytics!)
app.get("/api/jobs/:uuid/download", (req, res) => {
  const job = getPrintJobByUuid(req.params.uuid);
  if (!job || !fs.existsSync(job.stripFilePath)) {
    return res.status(404).send("File not found");
  }
  incrementJobMetric(req.params.uuid, "download");
  res.download(job.stripFilePath, `189_wedding_strip_${job.uuid}.jpg`);
});

// Download entire active Event Album as a single zero-loss ZIP archive
app.get("/api/album/download.zip", (req, res) => {
  const eventId =
    typeof req.query.eventId === "string" ? req.query.eventId : getActiveEvent().id;
  const event = getEventById(eventId) || getActiveEvent();
  const jobs = listPrintJobs(500, eventId);
  const entries: Array<{ name: string; data: Buffer }> = [];

  for (const job of jobs) {
    const filePath = path.join(config.dataDir, "strips", path.basename(job.stripFileUrl));
    if (fs.existsSync(filePath)) {
      entries.push({
        name: `${job.uuid}.jpg`,
        data: fs.readFileSync(filePath),
      });
    }
  }

  if (entries.length === 0) {
    return res.status(404).send("No photos in this album yet");
  }

  const safeName = event.name
    .replace(/[^a-zA-Z0-9_\u0E00-\u0E7F-]/g, "_")
    .slice(0, 40) || "event";
  const zipBuf = buildZipBuffer(entries);
  res.setHeader("Content-Type", "application/zip");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="album_${encodeURIComponent(safeName)}.zip"`
  );
  res.setHeader("Content-Length", String(zipBuf.length));
  res.send(zipBuf);
});

// ==================== BRANDED OFFLINE ALBUM (/album) ====================
app.get("/album", (_req, res) => {
  const activeEvent = getActiveEvent();
  const jobs = listPrintJobs(500, activeEvent.id);
  const settings = getStudioSettings();
  const title =
    settings.branding.showCustomText && settings.branding.title
      ? settings.branding.title
      : activeEvent.name;
  const accent = /^#[0-9a-fA-F]{6}$/.test(activeEvent.themeAccent)
    ? activeEvent.themeAccent
    : "#9E7C44";
  const expired =
    Boolean(activeEvent.expiresAt) &&
    new Date(activeEvent.expiresAt!).getTime() < Date.now();

  const cardsHtml = expired
    ? `<div class="empty">อัลบั้มนี้หมดอายุการเข้าถึงแล้ว กรุณาติดต่อทีมช่างภาพ</div>`
    : jobs.length === 0
    ? `<div class="empty">ยังไม่มีภาพในอัลบั้มคืนนี้ — กลับมาเช็กใหม่อีกครั้งหลังเริ่มถ่ายภาพ</div>`
    : jobs
        .map(
          (j) =>
            `<a class="card" href="/p/${j.uuid}">
              <img src="${j.stripFileUrl}" alt="#${j.uuid}" loading="lazy" />
              <span>#${j.uuid.slice(0, 8)}</span>
            </a>`
        )
        .join("");

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(`<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <title>${escapeHtml(title)} — 189 Wedding Studio</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@400;500;600&family=IBM+Plex+Sans+Thai:wght@300;400;500;600&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: "IBM Plex Sans Thai", system-ui, -apple-system, "Segoe UI", sans-serif;
      background:
        radial-gradient(ellipse 90% 42% at 50% -8%, rgba(158, 124, 68, 0.09), transparent 70%),
        #F9F7F3;
      color: #171512;
      padding: 36px 16px 56px;
      -webkit-font-smoothing: antialiased;
    }
    header { max-width: 1120px; margin: 0 auto 34px; text-align: center; }
    .seal {
      width: 40px; height: 40px; margin: 0 auto 12px; border-radius: 12px;
      border: 1px solid rgba(158,124,68,0.4); background: #FBF8F2;
      color: ${accent}; display: flex; align-items: center; justify-content: center;
      font-family: "Cormorant Garamond", Georgia, serif; font-size: 17px; font-weight: 600;
    }
    .brand { display: inline-flex; align-items: center; gap: 10px; font-size: 10px; letter-spacing: 0.28em; text-transform: uppercase; color: ${accent}; font-weight: 500; }
    .brand::before, .brand::after { content: ""; width: 20px; height: 1px; background: ${accent}; opacity: 0.45; }
    h1 { font-family: "Cormorant Garamond", Georgia, "Times New Roman", serif; font-weight: 400; font-size: 38px; margin: 10px 0 4px; letter-spacing: 0.01em; }
    p.sub { margin: 0; font-size: 13px; font-weight: 300; color: #6A645B; }
    .credit { margin-top: 10px; display: inline-block; font-size: 10.5px; letter-spacing: 0.08em; color: #6A645B; border: 1px solid #E8E2D7; background: #FFFFFF; padding: 5px 14px; border-radius: 999px; }
    .zip-btn { margin-top: 16px; display: inline-flex; align-items: center; gap: 6px; background: #171512; color: #FAF8F4; text-decoration: none; font-size: 12.5px; font-weight: 500; letter-spacing: 0.02em; padding: 11px 22px; border-radius: 12px; transition: background 0.2s ease, box-shadow 0.2s ease; }
    .zip-btn:hover { background: #2C2822; box-shadow: 0 10px 24px rgba(23,21,18,0.12); }
    .grid {
      max-width: 1120px;
      margin: 0 auto;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(158px, 1fr));
      gap: 16px;
      align-items: start;
    }
    .card {
      text-decoration: none;
      color: inherit;
      background: #FFFFFF;
      border: 1px solid #E8E2D7;
      border-radius: 14px;
      padding: 11px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      box-shadow: 0 8px 24px rgba(23,21,18,0.035);
      transition: transform 0.25s ease, box-shadow 0.25s ease, border-color 0.25s ease;
    }
    .card:hover { transform: translateY(-3px); box-shadow: 0 16px 32px rgba(23,21,18,0.08); border-color: ${accent}; }
    .card img { width: 100%; height: auto; border-radius: 3px; display: block; background: #FAF7F2; }
    .card span { font-size: 10.5px; font-family: ui-monospace, monospace; color: #8D8578; text-align: center; }
    .empty { max-width: 480px; margin: 60px auto; padding: 40px 24px; text-align: center; background: #FFFFFF; border: 1px dashed #D1C8B7; border-radius: 20px; color: #6A645B; font-size: 14px; font-weight: 300; }
    footer { text-align: center; margin-top: 48px; font-size: 10px; letter-spacing: 0.24em; text-transform: uppercase; color: #9A9286; }
  </style>
</head>
<body>
  <header>
    <div class="seal">189</div>
    <div class="brand">Event Photo Album</div>
    <h1>${escapeHtml(title)}</h1>
    <p class="sub">${activeEvent.dateText ? escapeHtml(activeEvent.dateText) + " • " : ""}ทั้งหมด ${jobs.length} ภาพ (แตะเพื่อดูขนาดเต็ม &amp; โหลดรูปเดี่ยว)</p>
    ${activeEvent.studioCredit ? `<div class="credit">Captured by ${escapeHtml(activeEvent.studioCredit)}</div>` : ""}
    ${jobs.length > 0 && !expired ? `<div><a class="zip-btn" href="/api/album/download.zip?eventId=${activeEvent.id}">ดาวน์โหลดทั้งหมด (.zip)</a></div>` : ""}
  </header>
  <main class="grid">${cardsHtml}</main>
  <footer>${activeEvent.expiresAt ? `Expires ${escapeHtml(activeEvent.expiresAt.slice(0, 10))} • ` : ""}189 Wedding Studio</footer>
</body>
</html>`);
});

// ==================== BRANDED GUEST DOWNLOAD PAGE (/p/:uuid) ====================
app.get("/p/:uuid", (req, res) => {
  const job = getPrintJobByUuid(req.params.uuid);
  if (!job) {
    return res.status(404).setHeader("Content-Type", "text/html; charset=utf-8").send(`<!doctype html>
<html lang="th"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" />
<title>ไม่พบรูปภาพ</title>
<style>body{margin:0;min-height:100vh;font-family:system-ui,sans-serif;background:#F6F4EF;color:#1A1917;display:flex;align-items:center;justify-content:center;padding:24px;}
.card{max-width:380px;width:100%;background:#FFF;border:1px solid #E4DFD5;border-radius:28px;padding:32px 24px;text-align:center;}</style>
</head><body><div class="card"><h2>ไม่พบรูปภาพนี้</h2><p style="color:#6E6A63;font-size:14px;">กรุณาสแกน QR Code จากแผ่นสติ๊กเกอร์หรือหน้าจอจุดแชร์ภาพอีกครั้ง</p></div></body></html>`);
  }

  incrementJobMetric(req.params.uuid, "scan");
  const event = getEventById(job.eventId || "default-event") || getActiveEvent();
  const settings = getStudioSettings();
  const accent = /^#[0-9a-fA-F]{6}$/.test(event.themeAccent) ? event.themeAccent : "#9E7C44";
  const displayTitle =
    settings.branding.showCustomText && settings.branding.title
      ? settings.branding.title
      : event.name;
  const lineShareUrl = `https://line.me/R/msg/text/?${encodeURIComponent(
    `${displayTitle} — ภาพที่ระลึกของคุณ: ${job.guestUrl}`
  )}`;

  const soloPhotos = getRawPhotosByIds(job.photoIds);
  const soloHtml =
    soloPhotos.length > 0
      ? `<section class="solo-section">
          <h3>รูปเดี่ยวความคมชัดสูงในชุดนี้ (${soloPhotos.length})</h3>
          <div class="solo-grid">
            ${soloPhotos
              .map(
                (p, idx) =>
                  `<a class="solo-card" href="/media/raw/${p.id}?download=1">
                    <img src="${p.thumbUrl}" alt="Shot ${idx + 1}" />
                    <span>โหลดรูปที่ ${idx + 1}</span>
                  </a>`
              )
              .join("")}
          </div>
        </section>`
      : "";

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(`<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <title>${escapeHtml(displayTitle)} — 189 Wedding Studio</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@400;500;600&family=IBM+Plex+Sans+Thai:wght@300;400;500;600&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: "IBM Plex Sans Thai", system-ui, -apple-system, "Segoe UI", sans-serif;
      background:
        radial-gradient(ellipse 90% 45% at 50% -8%, rgba(158, 124, 68, 0.09), transparent 70%),
        linear-gradient(180deg, #FCFAF6 0%, #F7F3EC 55%, #EFE9DE 100%);
      color: #171512;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 30px 16px 52px;
      -webkit-font-smoothing: antialiased;
    }
    .brand { display: inline-flex; align-items: center; gap: 10px; font-size: 10px; letter-spacing: 0.28em; text-transform: uppercase; color: ${accent}; margin-bottom: 6px; font-weight: 500; }
    .brand::before, .brand::after { content: ""; width: 20px; height: 1px; background: ${accent}; opacity: 0.5; }
    h1 { margin: 0 0 4px; font-family: "Cormorant Garamond", Georgia, "Times New Roman", serif; font-weight: 400; font-size: 32px; letter-spacing: 0.01em; text-align: center; }
    .subtitle { margin: 0 0 22px; font-size: 12.5px; font-weight: 300; color: #6A645B; text-align: center; }
    .sheet { max-width: 420px; width: 100%; background: #FFFFFF; border: 1px solid #E8E2D7; border-radius: 20px; padding: 20px 20px 22px; box-shadow: 0 28px 70px rgba(23,21,18,0.07); }
    .strip-wrap { background: #F7F4EE; border-radius: 14px; padding: 14px; margin-bottom: 18px; display: flex; justify-content: center; border: 1px solid #ECE6DC; }
    .strip-wrap img { width: 100%; max-width: 300px; height: auto; display: block; border-radius: 4px; box-shadow: 0 16px 36px rgba(23,21,18,0.14); cursor: zoom-in; }
    .line-note, .pdpa-box { background: #F8F3E8; border: 1px solid #E7D9BD; color: #6C5326; font-size: 12px; line-height: 1.5; padding: 10px 12px; border-radius: 12px; margin-bottom: 12px; text-align: center; }
    .line-note { display: none; }
    .btn { display: flex; align-items: center; justify-content: center; gap: 8px; background: #171512; color: #FAF8F4; font-weight: 500; letter-spacing: 0.02em; text-decoration: none; padding: 14px 18px; border-radius: 12px; font-size: 14.5px; border: none; width: 100%; cursor: pointer; }
    .btn-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
    .btn-sub { display: flex; align-items: center; justify-content: center; gap: 7px; text-decoration: none; padding: 11px 12px; border-radius: 12px; font-size: 13px; font-weight: 500; border: 1px solid #DFD7C8; background: #FAF8F4; color: #171512; }
    .dot-line { width: 8px; height: 8px; border-radius: 999px; background: #06C755; display: inline-block; }
    .solo-section { max-width: 420px; width: 100%; margin-top: 18px; background: #FFFFFF; border: 1px solid #E8E2D7; border-radius: 20px; padding: 18px; box-shadow: 0 18px 40px rgba(23,21,18,0.04); }
    .solo-section h3 { margin: 0 0 12px; font-size: 12.5px; font-weight: 500; color: #171512; text-align: center; }
    .solo-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 10px; }
    .solo-card { text-decoration: none; color: #171512; background: #F7F4EE; border: 1px solid #ECE6DC; border-radius: 10px; padding: 6px; text-align: center; }
    .solo-card img { width: 100%; aspect-ratio: 4/3; object-fit: cover; border-radius: 6px; display: block; margin-bottom: 5px; }
    .solo-card span { font-size: 11px; font-weight: 500; color: ${accent}; }
    .meta { display: flex; align-items: center; justify-content: space-between; margin-top: 14px; padding-top: 12px; border-top: 1px solid #ECE6DC; font-size: 11px; color: #8D8578; }
    .mono { font-family: ui-monospace, monospace; }
    .hint { font-size: 12px; font-weight: 300; color: #8D8578; margin: 14px 0 0; text-align: center; line-height: 1.55; }
    .zoom { display: none; position: fixed; inset: 0; background: rgba(15,13,10,0.92); backdrop-filter: blur(8px); align-items: center; justify-content: center; padding: 20px; z-index: 50; cursor: zoom-out; }
    .zoom.open { display: flex; }
    .zoom img { max-height: 92vh; max-width: 92vw; border-radius: 6px; }
    .pdpa-btn { margin-top: 8px; background: #171512; color: #FFF; border: none; border-radius: 999px; padding: 6px 14px; font-size: 11px; font-weight: 500; cursor: pointer; }
  </style>
</head>
<body>
  <div class="brand">${escapeHtml(event.studioCredit || "189 Wedding Studio")}</div>
  <h1>${escapeHtml(displayTitle)}</h1>
  <p class="subtitle">ภาพที่ระลึกของคุณพร้อมสำหรับบันทึกแล้ว</p>

  <main class="sheet">
    ${
      event.pdpaEnabled
        ? `<div id="pdpaBox" class="pdpa-box">ภาพนี้จัดเก็บเพื่อการดาวน์โหลดส่วนตัวในงานเท่านั้น ตามนโยบายคุ้มครองข้อมูลส่วนบุคคล (PDPA)<br/><button class="pdpa-btn" id="pdpaOk">รับทราบ</button></div>`
        : ""
    }
    <div id="lineNote" class="line-note">เปิดผ่าน LINE อยู่ — กดปุ่มด้านล่าง หรือแตะค้างที่รูปแล้วเลือก “บันทึกรูปภาพ”</div>
    <div class="strip-wrap">
      <img id="stripImg" src="${job.stripFileUrl}" alt="Photo Strip" />
    </div>
    <a class="btn" href="/api/jobs/${job.uuid}/download">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>
      บันทึกรูปสติ๊กเกอร์ลงเครื่อง
    </a>
    <div class="btn-row">
      <a class="btn-sub" href="${lineShareUrl}"><span class="dot-line"></span>แชร์เข้า LINE</a>
      <a class="btn-sub" href="/album">ดูอัลบั้มทั้งงาน</a>
    </div>
    <div class="meta">
      <span>${escapeHtml(event.dateText || "Local Wi-Fi")}</span>
      <span class="mono">#${job.uuid}</span>
    </div>
  </main>

  ${soloHtml}

  <p class="hint">แตะที่รูปสติ๊กเกอร์เพื่อขยายเต็มหน้าจอ<br/>หากกดปุ่มไม่บันทึก ให้แตะค้างที่รูปแล้วเลือก “บันทึกรูปภาพ”</p>

  <div id="zoomModal" class="zoom"><img src="${job.stripFileUrl}" alt="Fullscreen" /></div>
  <script>
    if (/Line\\//i.test(navigator.userAgent)) {
      document.getElementById("lineNote").style.display = "block";
    }
    const img = document.getElementById("stripImg");
    const modal = document.getElementById("zoomModal");
    img.addEventListener("click", () => modal.classList.add("open"));
    modal.addEventListener("click", () => modal.classList.remove("open"));
    const pdpaOk = document.getElementById("pdpaOk");
    const pdpaBox = document.getElementById("pdpaBox");
    if (pdpaBox && localStorage.getItem("pdpa_ok_${event.id}") === "1") pdpaBox.style.display = "none";
    if (pdpaOk) pdpaOk.addEventListener("click", () => {
      localStorage.setItem("pdpa_ok_${event.id}", "1");
      pdpaBox.style.display = "none";
    });
  </script>
</body>
</html>`);
});

server.listen(config.port, "0.0.0.0", () => {
  console.log(`\n====================================================`);
  console.log(` 189 Wedding Studio Local Engine running!`);
  console.log(` Local:   http://localhost:${config.port}`);
  console.log(` LAN IP:  http://${lanIp}:${config.port}`);
  console.log(` Album:   http://${lanIp}:${config.port}/album`);
  console.log(` Watch:   ${config.watchDir}`);
  console.log(` Printer: ${resolveEffectivePrinter().name} (${resolveEffectivePrinter().mode})`);
  console.log(`====================================================\n`);
});
