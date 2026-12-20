import { randomInt } from "node:crypto";
import path from "node:path";
import Database from "better-sqlite3";
import { v4 as uuidv4 } from "uuid";
import {
  DEFAULT_PHOTO_LAB,
  type AlbumAnalytics,
  type EventBranding,
  type EventProfile,
  type PhotoFilter,
  type PhotoLabSettings,
  type PrintJobRecord,
  type PrintStatus,
  type QualityFlag,
  type RawPhotoRecord,
  type StudioSettings,
  type UploadStatus,
} from "@backdrop/shared";
import { config } from "./config.js";

let db: Database.Database;

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function initDb(): Database.Database {
  const dbPath = path.join(config.dataDir, "backdrop.sqlite");
  db = new Database(dbPath);
  db.pragma("journal_mode = WAL");

  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      date_text TEXT NOT NULL DEFAULT '',
      studio_credit TEXT NOT NULL DEFAULT '',
      watermark_enabled INTEGER NOT NULL DEFAULT 0,
      theme_accent TEXT NOT NULL DEFAULT '#A68449',
      pdpa_enabled INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS raw_photos (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      file_path TEXT NOT NULL UNIQUE,
      thumb_file TEXT NOT NULL,
      captured_at TEXT NOT NULL,
      hidden INTEGER NOT NULL DEFAULT 0,
      event_id TEXT DEFAULT 'default-event'
    );

    CREATE TABLE IF NOT EXISTS print_jobs (
      id TEXT PRIMARY KEY,
      uuid TEXT NOT NULL UNIQUE,
      photo_ids TEXT NOT NULL,
      copies INTEGER NOT NULL DEFAULT 1,
      print_file TEXT NOT NULL,
      strip_file TEXT NOT NULL,
      guest_url TEXT NOT NULL,
      local_guest_url TEXT NOT NULL,
      print_status TEXT NOT NULL DEFAULT 'pending',
      upload_status TEXT NOT NULL DEFAULT 'pending',
      retry_count INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      created_at TEXT NOT NULL,
      template_id TEXT,
      filter TEXT DEFAULT 'original',
      archived INTEGER NOT NULL DEFAULT 0,
      event_id TEXT DEFAULT 'default-event',
      scan_count INTEGER NOT NULL DEFAULT 0,
      download_count INTEGER NOT NULL DEFAULT 0,
      created_by TEXT DEFAULT 'operator'
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Safe migrations for existing databases
  ensureColumn("raw_photos", "hidden", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("raw_photos", "event_id", "TEXT DEFAULT 'default-event'");
  ensureColumn("print_jobs", "template_id", "TEXT");
  ensureColumn("print_jobs", "filter", "TEXT DEFAULT 'original'");
  ensureColumn("print_jobs", "archived", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("print_jobs", "event_id", "TEXT DEFAULT 'default-event'");
  ensureColumn("print_jobs", "scan_count", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("print_jobs", "download_count", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn("print_jobs", "created_by", "TEXT DEFAULT 'operator'");
  ensureColumn("events", "folders_json", "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn("events", "active_folder", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("events", "cover_file", "TEXT");
  ensureColumn("events", "logo_file", "TEXT");
  ensureColumn("raw_photos", "folder", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("raw_photos", "quality_score", "INTEGER");
  ensureColumn("raw_photos", "quality_flags", "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn("raw_photos", "sharpness", "INTEGER");
  ensureColumn("raw_photos", "avg_luma", "INTEGER");
  ensureColumn("raw_photos", "dhash", "TEXT NOT NULL DEFAULT ''");
  // Where a camera photo must be sent on the website, fixed when it was taken: never the next couple's event.
  ensureColumn("raw_photos", "relay_to", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("raw_photos", "relay_status", "TEXT NOT NULL DEFAULT ''");
  ensureColumn("print_jobs", "folder", "TEXT NOT NULL DEFAULT ''");

  // Ensure default event always exists and backfill legacy rows
  const existing = db.prepare(`SELECT id FROM events LIMIT 1`).get();
  if (!existing) {
    db.prepare(`
      INSERT INTO events (id, name, date_text, studio_credit, watermark_enabled, theme_accent, pdpa_enabled, expires_at, created_at)
      VALUES (?, ?, ?, ?, 0, '#9E7C44', 0, NULL, ?)
    `).run(
      "default-event",
      config.eventName,
      new Date().toLocaleDateString("en-GB").replace(/\//g, " . "),
      "189 Wedding Studio",
      new Date().toISOString()
    );
  }
  db.prepare(`UPDATE raw_photos SET event_id = 'default-event' WHERE event_id IS NULL`).run();
  db.prepare(`UPDATE print_jobs SET event_id = 'default-event' WHERE event_id IS NULL`).run();

  countRealPrintsOnly();
  return db;
}

export function getSetting<T>(key: string, fallback: T): T {
  const row = db.prepare(`SELECT value FROM settings WHERE key = ?`).get(key) as
    | { value: string }
    | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function setSetting<T>(key: string, value: T): void {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, JSON.stringify(value));
}

export function getDefaultBranding(): EventBranding {
  return {
    title: "OUR WEDDING",
    subtitle: new Date().toLocaleDateString("en-GB").replace(/\//g, " . "),
    footerText: "SCAN QR TO SAVE",
    showCustomText: false,
  };
}

export function getStudioSettings(): StudioSettings {
  return {
    activeTemplateId: getSetting<string>("activeTemplateId", config.templateId),
    activeEventId: getSetting<string>("activeEventId", "default-event"),
    activeLutId: getSetting<string>("activeLutId", ""),
    branding: {
      ...getDefaultBranding(),
      ...getSetting<Partial<EventBranding>>("branding", {}),
    },
    photoLab: {
      ...DEFAULT_PHOTO_LAB,
      ...getSetting<Partial<PhotoLabSettings>>("photoLab", {}),
    },
    paperCapacity: getSetting<number>("paperCapacity", config.paperCapacity),
    sheetsBaseline: getSetting<number>("sheetsBaseline", 0),
    kioskPin: getSetting<string>("kioskPin", ""),
    printerOverride: getSetting<string>("printerOverride", ""),
    autoPrintCowork: getSetting<boolean>("autoPrintCowork", false),
    ftpEnabled: getSetting<boolean>("ftpEnabled", false),
    ftpPort: getSetting<number>("ftpPort", 2121),
    ftpUser: getSetting<string>("ftpUser", "camera"),
    ftpPass: getFtpPass(),
  };
}

// Cameras already set up with the old shared default keep working; new setups get their own password.
function getFtpPass(): string {
  const saved = getSetting<string>("ftpPass", "");
  if (saved) return saved;
  const pass = getSetting<boolean>("ftpEnabled", false) ? "1234" : String(randomInt(100000, 1000000));
  setSetting("ftpPass", pass);
  return pass;
}

export function updateStudioSettings(patch: Partial<StudioSettings>): StudioSettings {
  const current = getStudioSettings();
  if (typeof patch.activeTemplateId === "string" && patch.activeTemplateId.trim()) {
    setSetting("activeTemplateId", patch.activeTemplateId.trim());
  }
  if (typeof patch.activeEventId === "string" && patch.activeEventId.trim()) {
    setSetting("activeEventId", patch.activeEventId.trim());
  }
  if (typeof patch.activeLutId === "string") {
    setSetting("activeLutId", patch.activeLutId.trim());
  }
  if (patch.branding) {
    setSetting("branding", { ...current.branding, ...patch.branding });
  }
  if (patch.photoLab) {
    const clamp = (v: unknown, min: number, max: number, fb: number) =>
      typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fb;
    setSetting("photoLab", {
      brightness: clamp(patch.photoLab.brightness, -30, 30, current.photoLab.brightness),
      contrast: clamp(patch.photoLab.contrast, -30, 30, current.photoLab.contrast),
      warmth: clamp(patch.photoLab.warmth, -30, 30, current.photoLab.warmth),
      saturation: clamp(patch.photoLab.saturation, -50, 50, current.photoLab.saturation),
      softGlow: clamp(patch.photoLab.softGlow, 0, 40, current.photoLab.softGlow),
      skin: clamp(patch.photoLab.skin, 0, 100, current.photoLab.skin),
    });
  }
  if (typeof patch.paperCapacity === "number" && Number.isFinite(patch.paperCapacity)) {
    setSetting("paperCapacity", Math.max(10, Math.min(2000, Math.round(patch.paperCapacity))));
  }
  if (typeof patch.sheetsBaseline === "number" && Number.isFinite(patch.sheetsBaseline)) {
    setSetting("sheetsBaseline", Math.max(0, Math.round(patch.sheetsBaseline)));
  }
  if (typeof patch.kioskPin === "string") {
    setSetting("kioskPin", patch.kioskPin.replace(/\D/g, "").slice(0, 8));
  }
  if (typeof patch.printerOverride === "string") {
    setSetting("printerOverride", patch.printerOverride.trim());
  }
  if (typeof patch.autoPrintCowork === "boolean") {
    setSetting("autoPrintCowork", patch.autoPrintCowork);
  }
  if (typeof patch.ftpEnabled === "boolean") {
    setSetting("ftpEnabled", patch.ftpEnabled);
  }
  if (typeof patch.ftpPort === "number" && Number.isFinite(patch.ftpPort)) {
    setSetting("ftpPort", Math.max(1025, Math.min(65535, Math.round(patch.ftpPort))));
  }
  if (typeof patch.ftpUser === "string" && patch.ftpUser.trim()) {
    setSetting("ftpUser", patch.ftpUser.trim().slice(0, 32));
  }
  if (typeof patch.ftpPass === "string" && patch.ftpPass.trim()) {
    setSetting("ftpPass", patch.ftpPass.trim().slice(0, 32));
  }
  return getStudioSettings();
}

function safeParseStringArray(raw: any): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(String(raw));
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string" && x.trim()) : [];
  } catch {
    return [];
  }
}

// ==================== EVENTS ====================
function mapEventRow(r: any): EventProfile {
  return {
    id: r.id,
    name: r.name,
    dateText: r.date_text || "",
    studioCredit: r.studio_credit || "",
    watermarkEnabled: Boolean(r.watermark_enabled),
    themeAccent: r.theme_accent || "#A68449",
    pdpaEnabled: Boolean(r.pdpa_enabled),
    expiresAt: r.expires_at ?? null,
    folders: safeParseStringArray(r.folders_json),
    activeFolder: r.active_folder || "",
    coverUrl: r.cover_file
      ? `/media/events/${r.id}/cover?f=${encodeURIComponent(r.cover_file)}`
      : null,
    logoUrl: r.logo_file
      ? `/media/events/${r.id}/logo?f=${encodeURIComponent(r.logo_file)}`
      : null,
    createdAt: r.created_at,
  };
}

export function listEvents(): EventProfile[] {
  const rows = db.prepare(`SELECT * FROM events ORDER BY created_at DESC`).all();
  return rows.map(mapEventRow);
}

export function getEventById(id: string): EventProfile | null {
  const row = db.prepare(`SELECT * FROM events WHERE id = ?`).get(id);
  return row ? mapEventRow(row) : null;
}

export function getActiveEvent(): EventProfile {
  const id = getStudioSettings().activeEventId;
  return getEventById(id) || listEvents()[0];
}

export function createEvent(input: {
  name: string;
  dateText?: string;
  studioCredit?: string;
  watermarkEnabled?: boolean;
  themeAccent?: string;
  pdpaEnabled?: boolean;
  expiresAt?: string | null;
}): EventProfile {
  const id = `evt-${uuidv4().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO events (id, name, date_text, studio_credit, watermark_enabled, theme_accent, pdpa_enabled, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.name.trim() || "New Event",
    (input.dateText || new Date().toLocaleDateString("en-GB").replace(/\//g, " . ")).trim(),
    (input.studioCredit || "189 Wedding Studio").trim(),
    input.watermarkEnabled ? 1 : 0,
    input.themeAccent || "#9E7C44",
    input.pdpaEnabled ? 1 : 0,
    input.expiresAt || null,
    now
  );
  return getEventById(id)!;
}

export function updateEvent(id: string, patch: Partial<EventProfile>): EventProfile | null {
  const current = getEventById(id);
  if (!current) return null;
  const nextFolders =
    patch.folders !== undefined
      ? Array.from(
          new Set(
            patch.folders
              .map((f) => String(f || "").trim().slice(0, 40))
              .filter(Boolean)
          )
        )
      : current.folders;
  const nextActiveFolder =
    patch.activeFolder !== undefined
      ? nextFolders.includes(patch.activeFolder)
        ? patch.activeFolder
        : ""
      : current.activeFolder && nextFolders.includes(current.activeFolder)
      ? current.activeFolder
      : "";
  db.prepare(`
    UPDATE events
    SET name = ?, date_text = ?, studio_credit = ?, watermark_enabled = ?,
        theme_accent = ?, pdpa_enabled = ?, expires_at = ?, folders_json = ?, active_folder = ?
    WHERE id = ?
  `).run(
    patch.name?.trim() || current.name,
    patch.dateText !== undefined ? patch.dateText : current.dateText,
    patch.studioCredit !== undefined ? patch.studioCredit : current.studioCredit,
    patch.watermarkEnabled !== undefined ? (patch.watermarkEnabled ? 1 : 0) : current.watermarkEnabled ? 1 : 0,
    patch.themeAccent || current.themeAccent,
    patch.pdpaEnabled !== undefined ? (patch.pdpaEnabled ? 1 : 0) : current.pdpaEnabled ? 1 : 0,
    patch.expiresAt !== undefined ? patch.expiresAt : current.expiresAt,
    JSON.stringify(nextFolders),
    nextActiveFolder,
    id
  );
  return getEventById(id);
}

const MAX_FOLDERS = 16;

/** Parts of the day. Renaming or removing one takes its photos and cards along. Throws a message for the team. */
export function changeSections(
  id: string,
  input: { action?: string; name?: string; to?: string }
): EventProfile | null {
  const event = getEventById(id);
  if (!event) return null;
  const clean = (v: unknown) => String(v ?? "").trim().slice(0, 40);
  const name = clean(input.name);
  const to = clean(input.to);
  const { action } = input;
  let { folders, activeFolder } = event;

  if (action === "add" || action === "rename") {
    const fresh = action === "add" ? name : to;
    if (!fresh || fresh === "ทั้งหมด") throw new Error("ใส่ชื่อช่วงก่อน");
    const clash = folders.some(
      (x) => !(action === "rename" && x === name) && x.toLowerCase() === fresh.toLowerCase()
    );
    if (clash) throw new Error(`มีช่วง “${fresh}” แล้ว`);
  }
  if (action !== "add" && name && !folders.includes(name)) throw new Error("ไม่พบช่วงนี้");

  if (action === "add") {
    if (folders.length >= MAX_FOLDERS) throw new Error(`แยกได้ไม่เกิน ${MAX_FOLDERS} ช่วง`);
    folders = [...folders, name];
    activeFolder = name;
  } else if (action === "into") {
    activeFolder = name;
  } else if ((action === "rename" || action === "remove") && name) {
    const next = action === "rename" ? to : "";
    folders = next ? folders.map((x) => (x === name ? next : x)) : folders.filter((x) => x !== name);
    if (activeFolder === name) activeFolder = next;
    for (const table of ["raw_photos", "print_jobs"]) {
      db.prepare(`UPDATE ${table} SET folder = ? WHERE event_id = ? AND folder = ?`).run(next, id, name);
    }
  } else {
    throw new Error("คำสั่งไม่ถูกต้อง");
  }
  return updateEvent(id, { folders, activeFolder });
}

export function movePhotos(eventId: string, ids: string[], folder: string): number {
  const event = getEventById(eventId);
  if (!event || (folder && !event.folders.includes(folder))) throw new Error("ไม่พบช่วงนี้");
  return db
    .prepare(
      `UPDATE raw_photos SET folder = ? WHERE event_id = ? AND id IN (SELECT value FROM json_each(?))`
    )
    .run(folder, eventId, JSON.stringify(ids.map(String))).changes;
}

export function setEventMediaFile(
  id: string,
  kind: "cover" | "logo",
  filename: string | null
): EventProfile | null {
  const col = kind === "cover" ? "cover_file" : "logo_file";
  const res = db.prepare(`UPDATE events SET ${col} = ? WHERE id = ?`).run(filename, id);
  if (res.changes === 0) return null;
  return getEventById(id);
}

export function getEventMediaFilename(id: string, kind: "cover" | "logo"): string | null {
  const col = kind === "cover" ? "cover_file" : "logo_file";
  const row = db.prepare(`SELECT ${col} as f FROM events WHERE id = ?`).get(id) as
    | { f: string | null }
    | undefined;
  return row?.f || null;
}

// ==================== RAW PHOTOS ====================
export function insertRawPhoto(photo: {
  id: string;
  filename: string;
  filePath: string;
  thumbFile: string;
  capturedAt: string;
  folder?: string;
  qualityScore?: number | null;
  qualityFlags?: QualityFlag[];
  sharpness?: number | null;
  avgLuma?: number | null;
  dhash?: string;
}): RawPhotoRecord | null {
  const event = getActiveEvent();
  const folder = photo.folder !== undefined ? photo.folder : event.activeFolder || "";
  const qualityFlags = photo.qualityFlags ?? [];
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO raw_photos (
      id, filename, file_path, thumb_file, captured_at, hidden, event_id,
      folder, quality_score, quality_flags, sharpness, avg_luma, dhash
    )
    VALUES (
      @id, @filename, @filePath, @thumbFile, @capturedAt, 0, @eventId,
      @folder, @qualityScore, @qualityFlags, @sharpness, @avgLuma, @dhash
    )
  `);
  const res = stmt.run({
    id: photo.id,
    filename: photo.filename,
    filePath: photo.filePath,
    thumbFile: photo.thumbFile,
    capturedAt: photo.capturedAt,
    eventId: event.id,
    folder,
    qualityScore: photo.qualityScore ?? null,
    qualityFlags: JSON.stringify(qualityFlags),
    sharpness: photo.sharpness ?? null,
    avgLuma: photo.avgLuma ?? null,
    dhash: photo.dhash ?? "",
  });
  if (res.changes === 0) return null;
  return {
    id: photo.id,
    filename: photo.filename,
    filePath: photo.filePath,
    thumbUrl: `/media/thumbs/${photo.thumbFile}`,
    rawUrl: `/media/raw/${photo.id}`,
    capturedAt: photo.capturedAt,
    hidden: false,
    eventId: event.id,
    folder,
    qualityScore: photo.qualityScore ?? null,
    qualityFlags,
    sharpness: photo.sharpness ?? null,
    avgLuma: photo.avgLuma ?? null,
  };
}

function mapPhotoRow(r: any): RawPhotoRecord {
  return {
    id: r.id,
    filename: r.filename,
    filePath: r.file_path,
    thumbUrl: `/media/thumbs/${r.thumb_file}`,
    rawUrl: `/media/raw/${r.id}`,
    capturedAt: r.captured_at,
    hidden: Boolean(r.hidden),
    eventId: r.event_id || "default-event",
    folder: r.folder || "",
    qualityScore: r.quality_score ?? null,
    qualityFlags: safeParseStringArray(r.quality_flags) as QualityFlag[],
    sharpness: r.sharpness ?? null,
    avgLuma: r.avg_luma ?? null,
  };
}

const PHOTO_SELECT_COLS =
  "id, filename, file_path, thumb_file, captured_at, hidden, event_id, folder, quality_score, quality_flags, sharpness, avg_luma";

export function listRawPhotos(
  limit = 1000,
  includeHidden = false,
  eventId?: string
): RawPhotoRecord[] {
  const conditions: string[] = [];
  const params: any[] = [];
  if (!includeHidden) conditions.push("hidden = 0");
  if (eventId && eventId !== "all") {
    conditions.push("event_id = ?");
    params.push(eventId);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  params.push(limit);
  const rows = db
    .prepare(
      `SELECT ${PHOTO_SELECT_COLS}
       FROM raw_photos ${where} ORDER BY captured_at DESC LIMIT ?`
    )
    .all(...params) as any[];

  // Compute how many non-archived jobs used each photo (Printed vs Unprinted filter)
  const jobRows = db
    .prepare(
      `SELECT photo_ids FROM print_jobs WHERE archived = 0 ${
        eventId && eventId !== "all" ? "AND event_id = ?" : ""
      }`
    )
    .all(...(eventId && eventId !== "all" ? [eventId] : [])) as Array<{
    photo_ids: string;
  }>;
  const usageMap = new Map<string, number>();
  for (const jr of jobRows) {
    try {
      const ids = JSON.parse(jr.photo_ids) as string[];
      for (const id of ids) {
        usageMap.set(id, (usageMap.get(id) ?? 0) + 1);
      }
    } catch {
      // ignore invalid json
    }
  }

  return rows.map((r) => ({
    ...mapPhotoRow(r),
    usedCount: usageMap.get(r.id) ?? 0,
  }));
}

export function getRawPhotoFilePathById(id: string): string | null {
  const row = db.prepare(`SELECT file_path FROM raw_photos WHERE id = ?`).get(id) as
    | { file_path: string }
    | undefined;
  return row?.file_path ?? null;
}

export function setRawPhotoHidden(id: string, hidden: boolean): RawPhotoRecord | null {
  const res = db
    .prepare(`UPDATE raw_photos SET hidden = ? WHERE id = ?`)
    .run(hidden ? 1 : 0, id);
  if (res.changes === 0) return null;
  const row = db
    .prepare(`SELECT ${PHOTO_SELECT_COLS} FROM raw_photos WHERE id = ?`)
    .get(id) as any;
  return row ? mapPhotoRow(row) : null;
}

export function setRawPhotoFolder(id: string, folder: string): RawPhotoRecord | null {
  const res = db
    .prepare(`UPDATE raw_photos SET folder = ? WHERE id = ?`)
    .run(String(folder || "").trim().slice(0, 40), id);
  if (res.changes === 0) return null;
  const row = db
    .prepare(`SELECT ${PHOTO_SELECT_COLS} FROM raw_photos WHERE id = ?`)
    .get(id) as any;
  return row ? mapPhotoRow(row) : null;
}

export function queueRelay(photoId: string, cloudEventId: string): void {
  db.prepare(`UPDATE raw_photos SET relay_to = ?, relay_status = 'pending' WHERE id = ?`).run(
    cloudEventId,
    photoId
  );
}

export function nextRelay():
  | { id: string; filename: string; file_path: string; folder: string; relay_to: string }
  | undefined {
  return db
    .prepare(
      `SELECT id, filename, file_path, folder, relay_to FROM raw_photos
       WHERE relay_status = 'pending' ORDER BY captured_at ASC LIMIT 1`
    )
    .get() as any;
}

export function markRelay(photoId: string, status: "sent" | "failed"): void {
  db.prepare(`UPDATE raw_photos SET relay_status = ? WHERE id = ?`).run(status, photoId);
}

export function retryFailedRelays(): number {
  return db
    .prepare(`UPDATE raw_photos SET relay_status = 'pending' WHERE relay_status = 'failed'`)
    .run().changes;
}

/** How far this event has reached the internet: cards for guests, and camera photos for Cloud Studio. */
export function getSyncProgress(eventId: string) {
  return db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM print_jobs WHERE event_id = @e AND archived = 0 AND upload_status = 'uploaded') AS cardsUploaded,
         (SELECT COUNT(*) FROM print_jobs WHERE event_id = @e AND archived = 0 AND upload_status != 'skipped') AS cardsTotal,
         (SELECT COUNT(*) FROM raw_photos WHERE event_id = @e AND relay_status = 'sent') AS relayed,
         (SELECT COUNT(*) FROM raw_photos WHERE event_id = @e AND relay_status != '') AS relayTotal,
         (SELECT COUNT(*) FROM raw_photos WHERE event_id = @e AND relay_status = 'failed') AS relayFailed`
    )
    .get({ e: eventId }) as {
    cardsUploaded: number;
    cardsTotal: number;
    relayed: number;
    relayTotal: number;
    relayFailed: number;
  };
}

export function getEventDhashes(eventId: string): Array<{ id: string; dhash: string }> {
  return db
    .prepare(`SELECT id, dhash FROM raw_photos WHERE event_id = ? AND dhash != '' ORDER BY captured_at ASC`)
    .all(eventId) as Array<{ id: string; dhash: string }>;
}

export function updateRawPhotoQuality(
  id: string,
  q: { sharpness: number; avgLuma: number; dhash: string; qualityScore: number; qualityFlags: QualityFlag[] }
): RawPhotoRecord | null {
  const res = db
    .prepare(
      `UPDATE raw_photos SET sharpness = ?, avg_luma = ?, dhash = ?, quality_score = ?, quality_flags = ? WHERE id = ?`
    )
    .run(q.sharpness, q.avgLuma, q.dhash, q.qualityScore, JSON.stringify(q.qualityFlags), id);
  if (res.changes === 0) return null;
  const row = db
    .prepare(`SELECT ${PHOTO_SELECT_COLS} FROM raw_photos WHERE id = ?`)
    .get(id) as any;
  return row ? mapPhotoRow(row) : null;
}

export function getRawPhotosByIds(ids: string[]): RawPhotoRecord[] {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT ${PHOTO_SELECT_COLS}
       FROM raw_photos WHERE id IN (${placeholders})`
    )
    .all(...ids) as any[];

  const map = new Map(rows.map((r) => [r.id, mapPhotoRow(r)]));
  return ids.map((id) => map.get(id)).filter((x): x is RawPhotoRecord => Boolean(x));
}

// ==================== PRINT JOBS ====================
function mapJobRow(r: any): PrintJobRecord {
  const baseName = path.basename(r.print_file);
  const pdfName = baseName.replace(/\.(jpe?g|png)$/i, ".pdf");
  return {
    id: r.id,
    uuid: r.uuid,
    photoIds: JSON.parse(r.photo_ids),
    copies: r.copies,
    printFileUrl: `/media/prints/${baseName}`,
    printPdfUrl: `/media/prints/${pdfName}`,
    stripFileUrl: `/media/strips/${path.basename(r.strip_file)}`,
    guestUrl: r.guest_url,
    localGuestUrl: r.local_guest_url,
    printStatus: r.print_status as PrintStatus,
    uploadStatus: r.upload_status as UploadStatus,
    templateId: r.template_id ?? null,
    eventId: r.event_id ?? "default-event",
    folder: r.folder || "",
    filter: (r.filter || "original") as PhotoFilter,
    retryCount: Number(r.retry_count || 0),
    scanCount: Number(r.scan_count || 0),
    downloadCount: Number(r.download_count || 0),
    createdBy: r.created_by || "operator",
    createdAt: r.created_at,
    errorMessage: r.error_message,
  };
}

export function insertPrintJob(job: {
  id: string;
  uuid: string;
  photoIds: string[];
  copies: number;
  printFile: string;
  stripFile: string;
  guestUrl: string;
  localGuestUrl: string;
  printStatus: PrintStatus;
  uploadStatus: UploadStatus;
  templateId: string;
  eventId: string;
  folder?: string;
  filter: PhotoFilter;
  createdBy: string;
  createdAt: string;
}): PrintJobRecord {
  db.prepare(`
    INSERT INTO print_jobs (
      id, uuid, photo_ids, copies, print_file, strip_file,
      guest_url, local_guest_url, print_status, upload_status,
      template_id, event_id, folder, filter, created_by, archived, created_at
    ) VALUES (
      @id, @uuid, @photoIds, @copies, @printFile, @stripFile,
      @guestUrl, @localGuestUrl, @printStatus, @uploadStatus,
      @templateId, @eventId, @folder, @filter, @createdBy, 0, @createdAt
    )
  `).run({
    ...job,
    folder: job.folder || "",
    photoIds: JSON.stringify(job.photoIds),
  });

  return getPrintJobById(job.id)!;
}

export function getPrintJobById(id: string): PrintJobRecord | null {
  const row = db.prepare(`SELECT * FROM print_jobs WHERE id = ?`).get(id);
  return row ? mapJobRow(row) : null;
}

export function getPrintJobByUuid(
  uuid: string
): (PrintJobRecord & { stripFilePath: string; printFilePath: string }) | null {
  const row = db.prepare(`SELECT * FROM print_jobs WHERE uuid = ?`).get(uuid) as any;
  if (!row) return null;
  return {
    ...mapJobRow(row),
    stripFilePath: row.strip_file,
    printFilePath: row.print_file,
  };
}

export function getPrintFilePath(id: string): string | null {
  const row = db.prepare(`SELECT print_file FROM print_jobs WHERE id = ?`).get(id) as
    | { print_file: string }
    | undefined;
  return row?.print_file ?? null;
}

// The couple's custom title belongs to the event being shot now, not to earlier events.
export function getEventTitle(event: EventProfile): string {
  const { branding, activeEventId } = getStudioSettings();
  return event.id === activeEventId && branding.showCustomText && branding.title
    ? branding.title
    : event.name;
}

export function listPrintJobs(limit = 500, eventId?: string): PrintJobRecord[] {
  if (eventId && eventId !== "all") {
    const rows = db
      .prepare(
        `SELECT * FROM print_jobs WHERE archived = 0 AND event_id = ? ORDER BY created_at DESC LIMIT ?`
      )
      .all(eventId, limit);
    return rows.map(mapJobRow);
  }
  const rows = db
    .prepare(
      `SELECT * FROM print_jobs WHERE archived = 0 ORDER BY created_at DESC LIMIT ?`
    )
    .all(limit);
  return rows.map(mapJobRow);
}

export function archivePrintJob(id: string): boolean {
  const res = db.prepare(`UPDATE print_jobs SET archived = 1 WHERE id = ?`).run(id);
  return res.changes > 0;
}

export function updatePrintStatus(id: string, status: PrintStatus, errorMessage?: string): void {
  db.prepare(`UPDATE print_jobs SET print_status = ?, error_message = ? WHERE id = ?`).run(
    status,
    errorMessage ?? null,
    id
  );
}

export function updateUploadStatus(id: string, status: UploadStatus, incrementRetry = false): void {
  if (incrementRetry) {
    db.prepare(
      `UPDATE print_jobs SET upload_status = ?, retry_count = retry_count + 1 WHERE id = ?`
    ).run(status, id);
  } else {
    db.prepare(`UPDATE print_jobs SET upload_status = ? WHERE id = ?`).run(status, id);
  }
}

export function incrementJobMetric(uuid: string, metric: "scan" | "download"): void {
  const col = metric === "scan" ? "scan_count" : "download_count";
  db.prepare(`UPDATE print_jobs SET ${col} = ${col} + 1 WHERE uuid = ?`).run(uuid);
}

export function getAlbumAnalytics(eventId?: string): AlbumAnalytics {
  const filterSql = eventId && eventId !== "all" ? "AND event_id = ?" : "";
  const params = eventId && eventId !== "all" ? [eventId] : [];
  const summary = db
    .prepare(
      `SELECT
         COUNT(*) as totalStrips,
         COALESCE(SUM(scan_count), 0) as totalScans,
         COALESCE(SUM(download_count), 0) as totalDownloads,
         COALESCE(SUM(CASE WHEN print_status = 'printed' THEN copies ELSE 0 END), 0) as totalSheets,
         COALESCE(SUM(CASE WHEN print_status = 'awaiting_approval' THEN 1 ELSE 0 END), 0) as awaitingApproval
       FROM print_jobs
       WHERE archived = 0 ${filterSql}`
    )
    .get(...params) as any;

  const topRows = db
    .prepare(
      `SELECT uuid, scan_count, download_count, strip_file
       FROM print_jobs
       WHERE archived = 0 ${filterSql}
       ORDER BY (scan_count + download_count) DESC, created_at DESC
       LIMIT 6`
    )
    .all(...params) as any[];

  return {
    totalStrips: Number(summary.totalStrips || 0),
    totalScans: Number(summary.totalScans || 0),
    totalDownloads: Number(summary.totalDownloads || 0),
    totalSheets: Number(summary.totalSheets || 0),
    awaitingApproval: Number(summary.awaitingApproval || 0),
    topJobs: topRows.map((r) => ({
      uuid: r.uuid,
      scans: Number(r.scan_count || 0),
      downloads: Number(r.download_count || 0),
      stripFileUrl: `/media/strips/${path.basename(r.strip_file)}`,
    })),
  };
}

export function recoverStuckUploads(): number {
  const res = db
    .prepare(`UPDATE print_jobs SET upload_status = 'pending' WHERE upload_status = 'uploading'`)
    .run();
  return res.changes;
}

export function recoverPrintJobs(): Array<{ id: string; filePath: string; copies: number }> {
  db.prepare(
    `UPDATE print_jobs SET print_status = 'failed', error_message = 'เซิร์ฟเวอร์รีสตาร์ตระหว่างพิมพ์ กรุณาเช็กกระดาษก่อนกดพิมพ์ซ้ำ'
     WHERE print_status = 'printing'`
  ).run();

  const pending = db
    .prepare(
      `SELECT id, print_file, copies FROM print_jobs WHERE print_status = 'pending' AND archived = 0 ORDER BY created_at ASC`
    )
    .all() as Array<{ id: string; print_file: string; copies: number }>;

  return pending.map((r) => ({ id: r.id, filePath: r.print_file, copies: r.copies }));
}

export function resetFailedUploads(): number {
  const res = db
    .prepare(
      `UPDATE print_jobs SET upload_status = 'pending', retry_count = 0
       WHERE upload_status = 'failed' AND archived = 0`
    )
    .run();
  return res.changes;
}

export function getPendingUploadJobs(limit = 5): Array<{
  id: string;
  uuid: string;
  strip_file: string;
  retry_count: number;
}> {
  return db
    .prepare(
      `SELECT id, uuid, strip_file, retry_count
       FROM print_jobs
       WHERE upload_status IN ('pending', 'failed') AND retry_count < 20 AND archived = 0
       ORDER BY created_at ASC LIMIT ?`
    )
    .all(limit) as any[];
}

/**
 * Cards made for QR only used to count as paper. Runs once, and moves the starting
 * point so the paper figure the team already sees does not jump.
 */
function countRealPrintsOnly(): void {
  if (getSetting("paperCountsRealPrints", false)) return;
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(copies), 0) as total FROM print_jobs
       WHERE print_status IN ('printed', 'mock_printed')`
    )
    .get() as { total: number };
  const used = Math.max(0, row.total - getSetting("sheetsBaseline", 0));
  // May be negative: that is the paper already counted as used before this change.
  setSetting("sheetsBaseline", getTotalPrintedSheetsRaw() - used);
  setSetting("paperCountsRealPrints", true);
}

export function getTotalPrintedSheetsRaw(): number {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(copies), 0) as total
       FROM print_jobs
       WHERE print_status = 'printed'`
    )
    .get() as { total: number };
  return Number(row.total || 0);
}

export function resetSessionTables(): { archivedJobs: number; hiddenPhotos: number } {
  const eventId = getActiveEvent().id;
  const j = db
    .prepare(`UPDATE print_jobs SET archived = 1 WHERE archived = 0 AND event_id = ?`)
    .run(eventId);
  const p = db
    .prepare(`UPDATE raw_photos SET hidden = 1 WHERE hidden = 0 AND event_id = ?`)
    .run(eventId);
  const totalRaw = getTotalPrintedSheetsRaw();
  setSetting("sheetsBaseline", totalRaw);
  return { archivedJobs: j.changes, hiddenPhotos: p.changes };
}

export function getDb(): Database.Database {
  return db;
}

export function getDbFilePath(): string {
  return path.join(config.dataDir, "backdrop.sqlite");
}

export function listReferencedMediaSets(): {
  thumbFiles: Set<string>;
  photoIds: Set<string>;
  stripFiles: Set<string>;
} {
  const photos = db.prepare(`SELECT id, thumb_file FROM raw_photos`).all() as Array<{
    id: string;
    thumb_file: string;
  }>;
  const jobs = db.prepare(`SELECT strip_file FROM print_jobs`).all() as Array<{
    strip_file: string;
  }>;
  return {
    thumbFiles: new Set(photos.map((p) => path.basename(p.thumb_file))),
    photoIds: new Set(photos.map((p) => p.id)),
    stripFiles: new Set(jobs.map((j) => path.basename(j.strip_file))),
  };
}

export function checkpointDb(): void {
  db.pragma("wal_checkpoint(TRUNCATE)");
}

export function getQueueCounts(eventId?: string): {
  pendingUploads: number;
  failedUploads: number;
  pendingPrints: number;
  awaitingApproval: number;
} {
  const u = db
    .prepare(
      `SELECT COUNT(*) as c FROM print_jobs
       WHERE upload_status IN ('pending', 'uploading') AND archived = 0`
    )
    .get() as { c: number };
  const f = db
    .prepare(
      `SELECT COUNT(*) as c FROM print_jobs
       WHERE upload_status = 'failed' AND archived = 0`
    )
    .get() as { c: number };
  const p = db
    .prepare(
      `SELECT COUNT(*) as c FROM print_jobs
       WHERE print_status IN ('pending', 'printing') AND archived = 0`
    )
    .get() as { c: number };
  const a = eventId
    ? (db
        .prepare(
          `SELECT COUNT(*) as c FROM print_jobs
           WHERE print_status = 'awaiting_approval' AND archived = 0 AND event_id = ?`
        )
        .get(eventId) as { c: number })
    : (db
        .prepare(
          `SELECT COUNT(*) as c FROM print_jobs
           WHERE print_status = 'awaiting_approval' AND archived = 0`
        )
        .get() as { c: number });
  return {
    pendingUploads: u.c,
    failedUploads: f.c,
    pendingPrints: p.c,
    awaitingApproval: a.c,
  };
}
