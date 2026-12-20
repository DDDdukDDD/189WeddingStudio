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
  getEventDhashes,
  getEventMediaFilename,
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
  listReferencedMediaSets,
  recoverPrintJobs,
  resetFailedUploads,
  resetSessionTables,
  setEventMediaFile,
  setRawPhotoFolder,
  setRawPhotoHidden,
  updateEvent,
  updatePrintStatus,
  updateRawPhotoQuality,
  updateStudioSettings,
} from "./db.js";
import { analyzePhotoQuality } from "./pic-guard.js";
import { startWatchFolder } from "./watcher.js";
import { composeStripJob } from "./composer.js";
import {
  listSystemPrinters,
  PrintQueue,
  resolveEffectivePrinter,
  runCalibrationTestPrint,
} from "./printer.js";
import { startCloudSyncWorker, syncCloudAlbumSnapshot, triggerImmediateSync } from "./uploader.js";
import { getCloudBridgeStatus, relayPhotoToCloudBridge, startCloudBridge } from "./cloud-bridge.js";
import { configureFtpServer, getFtpStatus } from "./ftp-server.js";
import { deleteLutById, listLuts, saveLutFile } from "./lut.js";
import { buildZipBuffer } from "./zip.js";
import {
  attemptLogin,
  buildAuthStatus,
  extractBearerToken,
  getAuthRoleFromReq,
  initAuth,
  requireRole,
  resolveAuthState,
  revokeAllSessions,
  revokeSession,
  updateAuthConfig,
} from "./auth.js";

ensureRuntimeDirs();
initDb();
initAuth();
sharp.concurrency(2);
sharp.cache({ memory: 64, files: 10, items: 50 });

const app = express();
app.use(
  cors({
    origin: true,
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);
app.use(express.json({ limit: "30mb" }));

const server = http.createServer(app);
const io = new SocketIOServer(server, {
  cors: { origin: "*" },
});

io.use((socket, next) => {
  const token =
    typeof socket.handshake.auth?.token === "string"
      ? socket.handshake.auth.token
      : "";
  const st = resolveAuthState(
    socket.handshake.headers,
    socket.handshake.address,
    token
  );
  if (!st.authenticated) {
    return next(new Error("Unauthorized"));
  }
  socket.data.role = st.role;
  next();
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
    ...getCloudBridgeStatus(),
  };
}

// Static media routes (UUID filenames are immutable -> aggressive browser caching)
app.use(
  "/media/thumbs",
  express.static(path.join(config.dataDir, "thumbs"), { maxAge: "7d", immutable: true })
);
app.use(
  "/media/strips",
  express.static(path.join(config.dataDir, "strips"), { maxAge: "7d", immutable: true })
);
app.use(
  "/media/prints",
  express.static(config.outputDir, { maxAge: "1d" })
);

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

app.get("/media/events/:id/:kind", (req, res) => {
  const kind = req.params.kind === "cover" ? "cover" : req.params.kind === "logo" ? "logo" : null;
  if (!kind) return res.status(404).end();
  const filename = getEventMediaFilename(req.params.id, kind);
  if (!filename) return res.status(404).end();
  const filePath = path.join(config.dataDir, "events", path.basename(filename));
  if (!fs.existsSync(filePath)) return res.status(404).end();
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.sendFile(filePath);
});

app.get("/media/raw/:id", async (req, res) => {
  const filePath = getRawPhotoFilePathById(req.params.id);
  if (!filePath || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: "Raw photo not found" });
  }
  if (req.query.download === "1") {
    res.download(filePath, `photo_${req.params.id.slice(0, 8)}.jpg`);
    return;
  }
  if (req.query.preview === "1") {
    try {
      const safeId = path.basename(req.params.id);
      const previewPath = path.join(config.dataDir, "previews", `${safeId}.jpg`);
      if (!fs.existsSync(previewPath)) {
        await sharp(filePath)
          .rotate()
          .toColorspace("srgb")
          .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 84, mozjpeg: true })
          .toFile(previewPath);
      }
      res.setHeader("Cache-Control", "public, max-age=604800, immutable");
      res.sendFile(previewPath);
      return;
    } catch (err) {
      console.warn("[Preview] Falling back to raw:", err);
    }
  }
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.sendFile(filePath);
});

const printQueue = new PrintQueue((jobId, _status) => {
  io.emit("job:updated", getPrintJobById(jobId));
});

const watcher = startWatchFolder((photo) => {
  io.emit("photo:new", photo);
  void relayPhotoToCloudBridge({
    filePath: photo.filePath,
    filename: photo.filename,
    folder: getActiveEvent().activeFolder || "",
  });
});

startCloudSyncWorker((jobId, _status) => {
  io.emit("job:updated", getPrintJobById(jobId));
});

startCloudBridge();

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

// ==================== AUTH API ====================
app.get("/api/auth/status", (req, res) => {
  res.json(buildAuthStatus(req.headers, req.socket.remoteAddress));
});

app.post("/api/auth/login", (req, res) => {
  const { role = "operator", passcode = "" } = (req.body || {}) as {
    role?: string;
    passcode?: string;
  };
  const result = attemptLogin(role, passcode, req.headers, req.socket.remoteAddress);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  res.json({
    ok: true,
    token: result.token,
    role: result.role,
    expiresAt: result.expiresAt,
  });
});

app.post("/api/auth/logout", (req, res) => {
  const token = extractBearerToken(req.headers);
  revokeSession(token);
  res.json({ ok: true });
});

app.put("/api/auth/config", requireRole(["operator"]), (req, res) => {
  try {
    const currentToken = (req as any).authToken || extractBearerToken(req.headers);
    const result = updateAuthConfig(req.body || {}, currentToken);
    res.json({
      ok: true,
      ...result.status,
      issuedToken: result.issuedToken,
      authStatus: buildAuthStatus(
        result.issuedToken
          ? { ...req.headers, authorization: `Bearer ${result.issuedToken}` }
          : req.headers,
        req.socket.remoteAddress
      ),
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Invalid auth settings" });
  }
});

app.post("/api/auth/revoke-all", requireRole(["operator"]), (req, res) => {
  const currentToken = (req as any).authToken || extractBearerToken(req.headers);
  revokeAllSessions(currentToken || undefined);
  res.json({ ok: true, authStatus: buildAuthStatus(req.headers, req.socket.remoteAddress) });
});

// ==================== REST API ====================
app.get("/api/health", (req, res) => {
  const st = resolveAuthState(req.headers, req.socket.remoteAddress);
  if (!st.authenticated) {
    return res.json({ ok: true, authRequired: true });
  }
  res.json(buildHealthPayload());
});

app.get("/api/analytics", requireRole(["operator"]), (req, res) => {
  const eventId =
    typeof req.query.eventId === "string" ? req.query.eventId : getActiveEvent().id;
  res.json(getAlbumAnalytics(eventId));
});

app.get("/api/ftp/status", requireRole(["operator"]), (_req, res) => {
  const st = getStudioSettings();
  res.json(getFtpStatus(st.ftpEnabled));
});

// Multi-Event APIs
app.get("/api/events", requireRole(["operator", "cowork", "sharing"]), (_req, res) => {
  res.json({
    activeEventId: getActiveEvent().id,
    events: listEvents(),
  });
});

app.post("/api/events", requireRole(["operator"]), (req, res) => {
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

app.put("/api/events/:id", requireRole(["operator"]), (req, res) => {
  const updated = updateEvent(req.params.id, req.body as Partial<EventProfile>);
  if (!updated) return res.status(404).json({ error: "Event not found" });
  io.emit("event:changed", updated);
  res.json(updated);
});

app.post("/api/events/:id/activate", requireRole(["operator"]), (req, res) => {
  const target = getEventById(req.params.id);
  if (!target) return res.status(404).json({ error: "Event not found" });
  const st = updateStudioSettings({ activeEventId: target.id });
  io.emit("settings:updated", st);
  io.emit("event:changed", target);
  res.json({ ok: true, activeEvent: target, settings: st });
});

app.post("/api/events/:id/cover", requireRole(["operator"]), async (req, res) => {
  try {
    const evt = getEventById(req.params.id);
    if (!evt) return res.status(404).json({ error: "Event not found" });
    const { dataUrl } = (req.body || {}) as { dataUrl?: string };
    const m = dataUrl?.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i);
    if (!m) return res.status(400).json({ error: "รองรับเฉพาะไฟล์ JPG, PNG หรือ WEBP" });
    const filename = `${evt.id}_cover_${Date.now().toString(36)}.jpg`;
    const dest = path.join(config.dataDir, "events", filename);
    const oldFile = getEventMediaFilename(evt.id, "cover");
    await sharp(Buffer.from(m[2], "base64"))
      .rotate()
      .resize({ width: 1800, height: 900, fit: "cover" })
      .jpeg({ quality: 86, mozjpeg: true })
      .toFile(dest);
    const updated = setEventMediaFile(evt.id, "cover", filename);
    if (oldFile) {
      const oldPath = path.join(config.dataDir, "events", path.basename(oldFile));
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }
    io.emit("event:changed", updated);
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Upload cover failed" });
  }
});

app.delete("/api/events/:id/cover", requireRole(["operator"]), (req, res) => {
  const oldFile = getEventMediaFilename(req.params.id, "cover");
  if (oldFile) {
    const oldPath = path.join(config.dataDir, "events", path.basename(oldFile));
    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
  }
  const updated = setEventMediaFile(req.params.id, "cover", null);
  if (!updated) return res.status(404).json({ error: "Event not found" });
  io.emit("event:changed", updated);
  res.json(updated);
});

app.post("/api/events/:id/logo", requireRole(["operator"]), async (req, res) => {
  try {
    const evt = getEventById(req.params.id);
    if (!evt) return res.status(404).json({ error: "Event not found" });
    const { dataUrl } = (req.body || {}) as { dataUrl?: string };
    const m = dataUrl?.match(/^data:image\/(png|webp|jpeg|jpg);base64,(.+)$/i);
    if (!m) return res.status(400).json({ error: "รองรับเฉพาะไฟล์ PNG, WEBP หรือ JPG" });
    const filename = `${evt.id}_logo_${Date.now().toString(36)}.png`;
    const dest = path.join(config.dataDir, "events", filename);
    const oldFile = getEventMediaFilename(evt.id, "logo");
    await sharp(Buffer.from(m[2], "base64"))
      .resize({ width: 600, height: 240, fit: "inside", withoutEnlargement: true })
      .png()
      .toFile(dest);
    const updated = setEventMediaFile(evt.id, "logo", filename);
    if (oldFile) {
      const oldPath = path.join(config.dataDir, "events", path.basename(oldFile));
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }
    io.emit("event:changed", updated);
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Upload logo failed" });
  }
});

app.delete("/api/events/:id/logo", requireRole(["operator"]), (req, res) => {
  const oldFile = getEventMediaFilename(req.params.id, "logo");
  if (oldFile) {
    const oldPath = path.join(config.dataDir, "events", path.basename(oldFile));
    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
  }
  const updated = setEventMediaFile(req.params.id, "logo", null);
  if (!updated) return res.status(404).json({ error: "Event not found" });
  io.emit("event:changed", updated);
  res.json(updated);
});

app.get("/api/templates", requireRole(["operator", "cowork", "sharing"]), (_req, res) => {
  res.json(listTemplates());
});

// ==================== VISUAL FRAME BUILDER API ====================
app.post("/api/templates", requireRole(["operator"]), async (req, res) => {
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

app.delete("/api/templates/:id", requireRole(["operator"]), (req, res) => {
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
app.get("/api/luts", requireRole(["operator", "cowork"]), (_req, res) => {
  res.json(listLuts());
});

app.post("/api/luts", requireRole(["operator"]), (req, res) => {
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

app.delete("/api/luts/:id", requireRole(["operator"]), (req, res) => {
  const ok = deleteLutById(req.params.id);
  if (!ok) return res.status(404).json({ error: "LUT not found" });
  const settings = getStudioSettings();
  if (settings.activeLutId === req.params.id) {
    const updated = updateStudioSettings({ activeLutId: "" });
    io.emit("settings:updated", updated);
  }
  res.json({ ok: true });
});

app.get("/api/template", requireRole(["operator", "cowork", "sharing"]), (_req, res) => {
  try {
    res.json(getActiveTemplate().template);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Template load failed" });
  }
});

app.get("/api/settings", requireRole(["operator", "cowork", "sharing"]), (req, res) => {
  const settings = getStudioSettings();
  if (getAuthRoleFromReq(req) !== "operator") {
    return res.json({
      ...settings,
      kioskPin: "",
      ftpUser: "",
      ftpPass: "",
    });
  }
  res.json(settings);
});

app.put("/api/settings", requireRole(["operator"]), async (req, res) => {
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

app.post("/api/settings/reset-paper", requireRole(["operator"]), (_req, res) => {
  const baseline = getTotalPrintedSheetsRaw();
  const updated = updateStudioSettings({ sheetsBaseline: baseline });
  io.emit("settings:updated", updated);
  res.json(updated);
});

app.get("/api/printers", requireRole(["operator"]), async (_req, res) => {
  const printers = await listSystemPrinters();
  const effective = resolveEffectivePrinter();
  res.json({
    activePrinter: effective.name,
    mode: effective.mode,
    envDefaultPrinter: config.printerName || "",
    printers,
  });
});

app.post("/api/printers/test", requireRole(["operator"]), async (_req, res) => {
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

app.post("/api/photos/upload", requireRole(["operator", "cowork"]), async (req, res) => {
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

app.post("/api/system/backup", requireRole(["operator"]), (_req, res) => {
  try {
    const result = createSessionBackup();
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Backup failed" });
  }
});

app.post("/api/system/cleanup", requireRole(["operator"]), (_req, res) => {
  try {
    const refs = listReferencedMediaSets();
    let freedBytes = 0;

    const cleanDir = (dir: string, keep: (name: string) => boolean): number => {
      if (!fs.existsSync(dir)) return 0;
      let removed = 0;
      for (const name of fs.readdirSync(dir)) {
        if (keep(name)) continue;
        const fp = path.join(dir, name);
        try {
          const st = fs.statSync(fp);
          if (!st.isFile()) continue;
          fs.unlinkSync(fp);
          freedBytes += st.size;
          removed++;
        } catch {
          // skip locked files
        }
      }
      return removed;
    };

    const removedThumbs = cleanDir(path.join(config.dataDir, "thumbs"), (n) =>
      refs.thumbFiles.has(n)
    );
    const removedPreviews = cleanDir(path.join(config.dataDir, "previews"), (n) =>
      refs.photoIds.has(n.replace(/\.jpg$/i, ""))
    );
    const removedStrips = cleanDir(path.join(config.dataDir, "strips"), (n) =>
      refs.stripFiles.has(n)
    );

    res.json({
      ok: true,
      removedThumbs,
      removedPreviews,
      removedStrips,
      freedMb: Number((freedBytes / (1024 * 1024)).toFixed(2)),
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Cleanup failed" });
  }
});

app.post("/api/system/reset-session", requireRole(["operator"]), (_req, res) => {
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

app.get("/api/photos", requireRole(["operator", "cowork"]), (req, res) => {
  const includeHidden = req.query.includeHidden === "true";
  const eventId =
    typeof req.query.eventId === "string" ? req.query.eventId : getActiveEvent().id;
  res.json(listRawPhotos(1000, includeHidden, eventId));
});

app.patch("/api/photos/:id/hidden", requireRole(["operator"]), (req, res) => {
  const hidden = Boolean(req.body?.hidden);
  const updated = setRawPhotoHidden(req.params.id, hidden);
  if (!updated) return res.status(404).json({ error: "Photo not found" });
  io.emit("photo:updated", updated);
  res.json(updated);
});

app.patch("/api/photos/:id/folder", requireRole(["operator", "cowork"]), (req, res) => {
  const folder = String(req.body?.folder || "").trim().slice(0, 40);
  const updated = setRawPhotoFolder(req.params.id, folder);
  if (!updated) return res.status(404).json({ error: "Photo not found" });
  io.emit("photo:updated", updated);
  res.json(updated);
});

app.post("/api/photos/audit", requireRole(["operator", "cowork"]), async (req, res) => {
  try {
    const eventId =
      typeof req.body?.eventId === "string" ? req.body.eventId : getActiveEvent().id;
    const allPhotos = listRawPhotos(1000, true, eventId).reverse(); // oldest first for duplicate detection
    const seenHashes: Array<{ id: string; dhash: string }> = [];
    let scanned = 0;
    let flagged = 0;

    for (const p of allPhotos) {
      if (!fs.existsSync(p.filePath)) continue;
      try {
        const result = await analyzePhotoQuality(p.filePath, seenHashes, p.id);
        updateRawPhotoQuality(p.id, result);
        seenHashes.push({ id: p.id, dhash: result.dhash });
        scanned++;
        if (result.qualityFlags.length > 0) flagged++;
      } catch (err) {
        console.warn(`[PicGuard] Failed on ${p.filename}:`, err);
      }
    }
    const updatedList = listRawPhotos(1000, true, eventId);
    io.emit("event:changed", getActiveEvent());
    res.json({ ok: true, scanned, flagged, photos: updatedList });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Pic Guard audit failed" });
  }
});

app.get("/api/jobs", requireRole(["operator", "cowork", "sharing"]), (req, res) => {
  const eventId =
    typeof req.query.eventId === "string" ? req.query.eventId : getActiveEvent().id;
  res.json(listPrintJobs(500, eventId));
});

const ALLOWED_FILTERS = new Set<PhotoFilter>(["original", "warm", "bw", "fade"]);

app.post("/api/jobs/compose", requireRole(["operator", "cowork"]), async (req, res) => {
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

    const logoFilename = activeEvent.watermarkEnabled
      ? getEventMediaFilename(activeEvent.id, "logo")
      : null;
    const digitalLogoPath = logoFilename
      ? path.join(config.dataDir, "events", path.basename(logoFilename))
      : null;
    const primaryFolder = photos[0]?.folder || activeEvent.activeFolder || "";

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
      digitalLogoPath,
    });

    const callerRole = getAuthRoleFromReq(req);
    const effectiveCreatedBy = callerRole === "cowork" ? "cowork" : createdBy === "cowork" ? "cowork" : "operator";
    const safeCopies = Math.max(1, Math.min(10, Number(copies) || 1));
    const needsApproval = Boolean(
      (awaitApproval || callerRole === "cowork") && !settings.autoPrintCowork
    );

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
      folder: primaryFolder,
      filter: safeFilter,
      createdBy: effectiveCreatedBy,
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

app.post("/api/jobs/:id/approve", requireRole(["operator"]), (req, res) => {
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

app.post("/api/jobs/:id/reprint", requireRole(["operator"]), (req, res) => {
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

app.delete("/api/jobs/:id", requireRole(["operator"]), (req, res) => {
  const ok = archivePrintJob(req.params.id);
  if (!ok) return res.status(404).json({ error: "Job not found" });
  io.emit("job:archived", req.params.id);
  res.json({ ok: true });
});

app.post("/api/sync/retry", requireRole(["operator"]), (_req, res) => {
  const resetCount = resetFailedUploads();
  if (cloudEnabled) triggerImmediateSync();
  res.json({ ok: true, resetCount, cloudEnabled });
});

app.post("/api/sync/album", requireRole(["operator"]), async (req, res) => {
  try {
    const eventId =
      typeof req.body?.eventId === "string" ? req.body.eventId : getActiveEvent().id;
    const result = await syncCloudAlbumSnapshot(eventId);
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || "Album sync failed" });
  }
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

  const usedFolders = Array.from(
    new Set([
      ...activeEvent.folders,
      ...jobs.map((j) => j.folder || "").filter(Boolean),
    ])
  );
  const folderBarHtml =
    usedFolders.length > 0 && !expired
      ? `<div class="zones">
          <button class="zone active" data-zone="">ทั้งหมด (${jobs.length})</button>
          ${usedFolders
            .map((f) => {
              const cnt = jobs.filter((j) => (j.folder || "") === f).length;
              return `<button class="zone" data-zone="${escapeHtml(f)}">${escapeHtml(f)} (${cnt})</button>`;
            })
            .join("")}
        </div>`
      : "";

  const cardsHtml = expired
    ? `<div class="empty">อัลบั้มนี้หมดอายุการเข้าถึงแล้ว กรุณาติดต่อทีมช่างภาพ</div>`
    : jobs.length === 0
    ? `<div class="empty">ยังไม่มีภาพในอัลบั้มคืนนี้ — กลับมาเช็กใหม่อีกครั้งหลังเริ่มถ่ายภาพ</div>`
    : jobs
        .map(
          (j) =>
            `<a class="card" href="/p/${j.uuid}" data-folder="${escapeHtml(j.folder || "")}">
              <img src="${j.stripFileUrl}" alt="#${j.uuid}" loading="lazy" />
              <span>#${j.uuid.slice(0, 8)}${j.folder ? " • " + escapeHtml(j.folder) : ""}</span>
            </a>`
        )
        .join("");

  const logoHtml = activeEvent.logoUrl
    ? `<img class="logo-img" src="${escapeHtml(activeEvent.logoUrl)}" alt="${escapeHtml(activeEvent.studioCredit || "Logo")}" />`
    : `<div class="seal">189</div>`;

  const hasCover = Boolean(activeEvent.coverUrl);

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
      padding: ${hasCover ? "0 0 56px" : "36px 16px 56px"};
      -webkit-font-smoothing: antialiased;
    }
    .hero {
      position: relative; max-width: 1120px; margin: 0 auto 30px; min-height: 290px;
      border-radius: 0 0 28px 28px; overflow: hidden; display: flex; align-items: center; justify-content: center;
      background: #1A1815; box-shadow: 0 20px 50px rgba(23,21,18,0.16);
    }
    .hero-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0.72; }
    .hero-scrim { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(16,14,11,0.45) 0%, rgba(16,14,11,0.72) 100%); }
    .hero header { position: relative; z-index: 2; padding: 48px 20px; color: #FAF8F4; margin: 0; }
    .hero .brand { color: #E5C98E; }
    .hero .brand::before, .hero .brand::after { background: #E5C98E; }
    .hero p.sub { color: rgba(250,248,244,0.82); }
    .hero .credit { background: rgba(23,21,18,0.55); color: #FAF8F4; border-color: rgba(255,255,255,0.22); }
    .hero .zip-btn { background: #FAF8F4; color: #171512; }
    .hero .zip-btn:hover { background: #FFFFFF; }
    .hero .seal { background: rgba(23,21,18,0.55); border-color: rgba(229,201,142,0.6); color: #E5C98E; }
    header { max-width: 1120px; margin: 0 auto 26px; text-align: center; padding: 0 16px; }
    .logo-img { max-height: 48px; max-width: 180px; margin: 0 auto 12px; display: block; object-fit: contain; }
    .seal {
      width: 42px; height: 42px; margin: 0 auto 12px; border-radius: 12px;
      border: 1px solid rgba(158,124,68,0.45); background: #FBF8F2;
      color: ${accent}; display: flex; align-items: center; justify-content: center;
      font-family: "Cormorant Garamond", Georgia, serif; font-size: 18px; font-weight: 600;
    }
    .brand { display: inline-flex; align-items: center; gap: 10px; font-size: 10px; letter-spacing: 0.28em; text-transform: uppercase; color: ${accent}; font-weight: 500; }
    .brand::before, .brand::after { content: ""; width: 20px; height: 1px; background: ${accent}; opacity: 0.45; }
    h1 { font-family: "Cormorant Garamond", Georgia, "Times New Roman", serif; font-weight: 400; font-size: 40px; margin: 10px 0 4px; letter-spacing: 0.01em; }
    p.sub { margin: 0; font-size: 13px; font-weight: 300; color: #6A645B; }
    .credit { margin-top: 10px; display: inline-block; font-size: 10.5px; letter-spacing: 0.08em; color: #6A645B; border: 1px solid #E8E2D7; background: #FFFFFF; padding: 5px 14px; border-radius: 999px; }
    .zip-btn { margin-top: 16px; display: inline-flex; align-items: center; gap: 6px; background: #171512; color: #FAF8F4; text-decoration: none; font-size: 12.5px; font-weight: 500; letter-spacing: 0.02em; padding: 11px 22px; border-radius: 12px; transition: background 0.2s ease, box-shadow 0.2s ease; }
    .zip-btn:hover { background: #2C2822; box-shadow: 0 10px 24px rgba(23,21,18,0.12); }
    .zones { max-width: 1120px; margin: 0 auto 22px; padding: 0 16px; display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
    .zone { border: 1px solid #E4DDD0; background: #FFFFFF; color: #6A645B; font-family: inherit; font-size: 12px; font-weight: 500; padding: 7px 14px; border-radius: 999px; cursor: pointer; transition: all 0.18s ease; }
    .zone.active { background: #171512; color: #FAF8F4; border-color: #171512; }
    .grid {
      max-width: 1120px;
      margin: 0 auto;
      padding: 0 16px;
      columns: 2;
      column-gap: 16px;
    }
    @media (min-width: 640px) { .grid { columns: 3; } }
    @media (min-width: 900px) { .grid { columns: 4; } }
    @media (min-width: 1100px) { .grid { columns: 5; } }
    .card {
      break-inside: avoid;
      page-break-inside: avoid;
      margin-bottom: 16px;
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
  ${hasCover ? `<div class="hero"><img class="hero-bg" src="${escapeHtml(activeEvent.coverUrl!)}" alt="" /><div class="hero-scrim"></div>` : ""}
  <header>
    ${logoHtml}
    <div class="brand">Event Photo Album</div>
    <h1>${escapeHtml(title)}</h1>
    <p class="sub">${activeEvent.dateText ? escapeHtml(activeEvent.dateText) + " • " : ""}ทั้งหมด ${jobs.length} ภาพ (แตะเพื่อดูขนาดเต็ม &amp; โหลดรูปเดี่ยว)</p>
    ${activeEvent.studioCredit ? `<div class="credit">Captured by ${escapeHtml(activeEvent.studioCredit)}</div>` : ""}
    ${jobs.length > 0 && !expired ? `<div><a class="zip-btn" href="/api/album/download.zip?eventId=${activeEvent.id}">ดาวน์โหลดทั้งหมด (.zip)</a></div>` : ""}
  </header>
  ${hasCover ? `</div>` : ""}
  ${folderBarHtml}
  <main class="grid">${cardsHtml}</main>
  <footer>${activeEvent.expiresAt ? `Expires ${escapeHtml(activeEvent.expiresAt.slice(0, 10))} • ` : ""}189 Wedding Studio</footer>
  <script>
    const buttons = document.querySelectorAll('.zone');
    const cards = document.querySelectorAll('.card[data-folder]');
    buttons.forEach(btn => {
      btn.addEventListener('click', () => {
        const z = btn.getAttribute('data-zone') || '';
        buttons.forEach(b => b.classList.toggle('active', b === btn));
        cards.forEach(c => {
          c.style.display = (!z || (c.getAttribute('data-folder') || '') === z) ? 'block' : 'none';
        });
      });
    });
  </script>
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
  ${event.logoUrl ? `<img src="${escapeHtml(event.logoUrl)}" alt="${escapeHtml(event.studioCredit || "Logo")}" style="max-height:42px;max-width:160px;object-fit:contain;margin-bottom:8px;" />` : ""}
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
