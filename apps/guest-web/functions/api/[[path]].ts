// Cloudflare Pages Functions API — 189 Wedding Studio
// Supports:
//   Phase 1: Cloud Web Studio (Auth PINs Owner/Staff, Events, Private Photos, 300 DPI Strips + R2 Album Sync)
//   Phase 2: Hybrid Cloud Print & FTP Bridge (Heartbeat, Atomic Print Queue, Camera Photo Relay)
//   Phase 3: Commercial Admin (Multi-Studio Profiles, R2 Quota Estimator, Retention Policy & Cleanup)

import { expiryFor } from "../../src/lib/event-date";

interface D1Result<T = any> {
  results?: T[];
  success?: boolean;
  meta?: { changes?: number };
}
interface D1Statement {
  bind(...args: any[]): D1Statement;
  first<T = any>(): Promise<T | null>;
  all<T = any>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}
interface D1Database {
  prepare(sql: string): D1Statement;
}
interface R2ObjectBody {
  body: ReadableStream | null;
  httpMetadata?: { contentType?: string; cacheControl?: string };
  size?: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}
interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
  head(key: string): Promise<unknown | null>;
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string | ReadableStream,
    opts?: { httpMetadata?: { contentType?: string; cacheControl?: string } },
  ): Promise<any>;
  delete(key: string | string[]): Promise<void>;
}

interface Env {
  DB?: D1Database;
  R2?: R2Bucket;
  /** Optional bucket with no public URL. Originals and print files live here when bound. */
  R2_PRIVATE?: R2Bucket;
  OWNER_PIN?: string;
  STAFF_PIN?: string;
  BRIDGE_KEY?: string;
  R2_PUBLIC_URL?: string;
  /** Files shipped with the site, bound by Cloudflare Pages itself. */
  ASSETS?: { fetch: (req: Request) => Promise<Response> };
  VITE_R2_PUBLIC_URL?: string;
}

interface SessionInfo {
  role: "owner" | "staff";
  studioId: string;
}

const COOKIE_NAME = "studio189_sess";
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const SESSION_TTL_SEC = 60 * 60 * 24;
const RATE_WINDOW_SEC = 15 * 60;
const RATE_MAX_FAILS = 5;
const PRINT_LEASE_MS = 5 * 60 * 1000;
const PAGE_SIZE = 120;
const MAX_ALBUM_ITEMS = 5000;
const FREE_R2_QUOTA_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB

const encoder = new TextEncoder();

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function nowIso(): string {
  return new Date().toISOString();
}

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

function randomHex(bytesLen: number): string {
  const bytes = new Uint8Array(bytesLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function timingSafeEq(a: string, b: string): Promise<boolean> {
  if (!a || !b) return false;
  const ah = await sha256Hex(`189cmp:${a}`);
  const bh = await sha256Hex(`189cmp:${b}`);
  let diff = 0;
  for (let i = 0; i < ah.length; i++) diff |= ah.charCodeAt(i) ^ bh.charCodeAt(i);
  return diff === 0;
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
}

function isValidImageMagic(bytes: Uint8Array, mime: string): boolean {
  if (bytes.length < 12) return false;
  if (mime === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png")
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (mime === "image/webp")
    return String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  return false;
}

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.get("cookie") || "";
  const out: Record<string, string> = {};
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function r2Base(env: Env): string {
  return (env.R2_PUBLIC_URL || env.VITE_R2_PUBLIC_URL || "").replace(/\/+$/, "");
}

const MAX_FOLDERS = 16;

// folders_json is a plain list, or { list, into, all } once new photos have been pointed at one part of the
// day (into) or every photo taken goes to the guest album (all).
function readFolders(jsonStr: string | null | undefined): { list: string[]; into: string; all: boolean } {
  try {
    const raw = JSON.parse(jsonStr || "[]");
    const list = (Array.isArray(raw) ? raw : raw?.list || [])
      .map((x: unknown) => String(x).trim())
      .filter(Boolean)
      .slice(0, 20) as string[];
    const into = Array.isArray(raw) ? "" : String(raw?.into || "");
    return { list, into: list.includes(into) ? into : "", all: raw?.all === true };
  } catch {}
  return { list: [], into: "", all: false };
}

const writeFolders = (list: string[], into: string, all: boolean) =>
  JSON.stringify(into || all ? { list, into, all } : list);

const folderName = (value: unknown) => String(value ?? "").trim().slice(0, 40);

// "static:/..." keys point at files shipped with the site; everything else is in the public bucket.
function publicKeyUrl(key: string | null | undefined, pub: string): string | null {
  if (!key) return null;
  if (key.startsWith("static:")) return key.slice("static:".length);
  return pub ? `${pub}/${key}` : null;
}

/** Private files open through the API, for signed-in staff only. */
function privateKeyUrl(key: string | null | undefined): string | null {
  if (!key) return null;
  return key.startsWith("static:") ? key.slice("static:".length) : `/api/media/${key}`;
}

function mapEvent(row: any, env: Env) {
  const pub = r2Base(env);
  return {
    id: row.id,
    studioId: row.studio_id || "studio-default",
    name: row.name,
    dateText: row.date_text || "",
    studioCredit: row.studio_credit || "189 Wedding Studio",
    themeAccent: /^#[0-9a-fA-F]{6}$/.test(row.theme_accent || "") ? row.theme_accent : "#9E7C44",
    templateId: row.template_id || "postcard-signature",
    folders: readFolders(row.folders_json).list,
    activeFolder: readFolders(row.folders_json).into,
    shareAll: readFolders(row.folders_json).all,
    showCustomText: Boolean(row.show_custom_text),
    title: row.title || row.name,
    subtitle: row.subtitle || row.date_text || "",
    footerText: row.footer_text || "",
    watermarkEnabled: Boolean(row.watermark_enabled),
    pdpaEnabled: Boolean(row.pdpa_enabled),
    coverUrl: publicKeyUrl(row.cover_key, pub),
    logoUrl: row.logo_key && pub ? `${pub}/${row.logo_key}` : null,
    // The card is drawn in the browser, which may only read pictures from this site.
    logoCardUrl: row.logo_key ? `/api/events/${row.id}/logo?v=${encodeURIComponent(String(row.logo_key).split("/").pop() || "")}` : null,
    retentionDays: Number(row.retention_days ?? 30),
    expiresAt: row.expires_at || null,
    createdAt: row.created_at,
    archivedAt: row.archived_at || null,
  };
}

async function getSession(req: Request, env: Env): Promise<SessionInfo | null> {
  if (!env.DB) return null;
  const authHeader = req.headers.get("authorization") || "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
  const token = bearer || parseCookies(req)[COOKIE_NAME] || "";
  if (!token || token.length < 20) return null;
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT role, studio_id, expires_at FROM sessions WHERE token_hash = ?`,
  )
    .bind(hash)
    .first<{ role: string; studio_id: string; expires_at: number }>();
  if (!row || row.expires_at < nowSec()) return null;
  return {
    role: row.role === "owner" ? "owner" : "staff",
    studioId: row.studio_id || "studio-default",
  };
}

async function isBridgeAuthorized(req: Request, env: Env): Promise<boolean> {
  const key = (req.headers.get("x-bridge-key") || "").trim();
  if (!env.BRIDGE_KEY || !key) return false;
  return timingSafeEq(key, env.BRIDGE_KEY.trim());
}

async function syncAlbumToR2(env: Env, eventId: string): Promise<void> {
  if (!env.DB || !env.R2) return;
  const evtRow = await env.DB.prepare(`SELECT * FROM events WHERE id = ?`).bind(eventId).first();
  if (!evtRow || evtRow.archived_at) return;
  const evt = mapEvent(evtRow, env);
  const pub = r2Base(env);

  const stripsRes = await env.DB.prepare(
    `SELECT id, uuid, folder, created_at FROM strips WHERE event_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT ${MAX_ALBUM_ITEMS}`,
  )
    .bind(eventId)
    .all<{ id: string; uuid: string; folder: string; created_at: string }>();
  const rows = stripsRes.results || [];

  const folders = Array.from(
    new Set([...evt.folders, ...rows.map((r) => r.folder || "").filter(Boolean)]),
  );

  const payload = JSON.stringify({
    id: evt.id,
    title: evt.showCustomText && evt.title ? evt.title : evt.name,
    dateText: evt.dateText,
    studioCredit: evt.studioCredit,
    themeAccent: evt.themeAccent,
    pdpaEnabled: evt.pdpaEnabled,
    expiresAt: evt.expiresAt,
    coverUrl: evt.coverUrl,
    logoUrl: evt.logoUrl,
    folders,
    updatedAt: nowIso(),
    items: rows.map((r) => ({
      uuid: r.uuid,
      stripUrl: pub ? `${pub}/strips/${r.uuid}.jpg` : `/strips/${r.uuid}.jpg`,
      // Straight from the camera: the album shows the small copy next to it.
      ...(isSharedPhoto(r.id) && { thumb: true }),
      folder: r.folder || "",
      createdAt: r.created_at,
    })),
  });

  await env.R2.put(`albums/${evt.id}.json`, payload, {
    httpMetadata: {
      contentType: "application/json; charset=utf-8",
      cacheControl: "public, max-age=30",
    },
  });
  // "latest" used to expose whichever couple synced last to every guest. Remove any old copy.
  await env.R2.delete("albums/latest.json");
}

// ---- Private files: new writes go to the private bucket; reads fall back to files saved before it existed.
function privateBucket(env: Env): R2Bucket {
  return env.R2_PRIVATE || env.R2!;
}

async function getPrivate(env: Env, key: string): Promise<R2ObjectBody | null> {
  const hit = await privateBucket(env).get(key);
  if (hit || !env.R2_PRIVATE) return hit;
  return env.R2!.get(key);
}

async function deleteKeys(env: Env, keys: string[]): Promise<void> {
  for (let i = 0; i < keys.length; i += 100) {
    const batch = keys.slice(i, i + 100);
    await env.R2!.delete(batch);
    const secret = batch.filter((k) => k.startsWith("private/") || k.startsWith("prints/"));
    if (env.R2_PRIVATE && secret.length > 0) await env.R2_PRIVATE.delete(secret);
  }
}

/** What the guest page shows around one picture. */
async function writeMeta(env: Env, evt: ReturnType<typeof mapEvent>, uuid: string, folder: string): Promise<void> {
  const metaJson = JSON.stringify({
    uuid,
    eventId: evt.id,
    title: evt.showCustomText && evt.title ? evt.title : evt.name,
    dateText: evt.dateText,
    studioCredit: evt.studioCredit,
    themeAccent: evt.themeAccent,
    logoUrl: evt.logoUrl,
    pdpaEnabled: evt.pdpaEnabled,
    expiresAt: evt.expiresAt,
    folder,
  });
  await env.R2!.put(`meta/${uuid}.json`, metaJson, {
    httpMetadata: {
      contentType: "application/json; charset=utf-8",
      cacheControl: "public, max-age=3600",
    },
  });
}

// ---- Photos the guests see as taken. Each has one strips row, "str-<photo id>":
// deleted_at NULL = in the album, "pending" = on its way, a time = hidden by the team, no row = never shared.
const sharedId = (photoId: string) => `str-${photoId}`;
const isSharedPhoto = (stripId: string) => stripId.startsWith("str-ph-");
const sharedKeys = (uuid: string) => [`strips/${uuid}.jpg`, `strips/${uuid}_t.jpg`, `meta/${uuid}.json`];
const SHARE_BATCH = 12;

async function readPhoto(env: Env, key: string, origin: string) {
  if (key.startsWith("static:")) {
    const req = new Request(origin + key.slice("static:".length));
    const res = await (env.ASSETS ? env.ASSETS.fetch(req) : fetch(req));
    return res.ok ? { bytes: await res.arrayBuffer(), type: "image/jpeg" } : null;
  }
  const obj = await getPrivate(env, key);
  return obj && { bytes: await obj.arrayBuffer(), type: obj.httpMetadata?.contentType || "image/jpeg" };
}

/** Puts one photo in front of the guests. Safe to repeat; leaves a photo alone once the team has hidden it. */
async function sharePhoto(env: Env, evt: ReturnType<typeof mapEvent>, photo: any, origin: string): Promise<boolean> {
  const db = env.DB!;
  const id = sharedId(photo.id);
  const [full, small] = await Promise.all([
    readPhoto(env, photo.r2_key, origin),
    readPhoto(env, photo.thumb_key, origin),
  ]);
  if (!full) return false;
  // The row comes first, so a half-finished copy is found again and never left behind.
  const fresh = crypto.randomUUID();
  await db
    .prepare(
      `INSERT OR IGNORE INTO strips (id, uuid, event_id, template_id, folder, strip_r2_key, meta_r2_key, strip_bytes, filter, created_at, deleted_at)
       VALUES (?, ?, ?, 'plain', ?, ?, ?, ?, 'original', ?, 'pending')`,
    )
    .bind(
      id,
      fresh,
      evt.id,
      photo.folder || "",
      `strips/${fresh}.jpg`,
      `meta/${fresh}.json`,
      full.bytes.byteLength + (small?.bytes.byteLength || 0),
      photo.created_at,
    )
    .run();
  const row = await db
    .prepare(`SELECT uuid FROM strips WHERE id = ? AND deleted_at = 'pending'`)
    .bind(id)
    .first<{ uuid: string }>();
  if (!row) return true;
  const put = (key: string, file: { bytes: ArrayBuffer; type: string }) =>
    env.R2!.put(key, file.bytes, {
      httpMetadata: { contentType: file.type, cacheControl: "public, max-age=86400" },
    });
  await Promise.all([
    put(`strips/${row.uuid}.jpg`, full),
    put(`strips/${row.uuid}_t.jpg`, small || full),
    writeMeta(env, evt, row.uuid, photo.folder || ""),
  ]);
  await db.prepare(`UPDATE strips SET deleted_at = NULL WHERE id = ? AND deleted_at = 'pending'`).bind(id).run();
  // Hidden or deleted while the copy was being made: take it back.
  const kept = await db
    .prepare(`SELECT id FROM strips WHERE id = ? AND deleted_at IS NULL`)
    .bind(id)
    .first();
  if (!kept) await deleteKeys(env, sharedKeys(row.uuid));
  return true;
}

/** For a photo that has just arrived. A failure here must not fail the upload: Studio sends the rest again. */
async function shareNewPhoto(env: Env, eventId: string, photoId: string, origin: string): Promise<void> {
  try {
    const evt = await env.DB!.prepare(`SELECT * FROM events WHERE id = ?`).bind(eventId).first<any>();
    if (!evt || evt.archived_at || !readFolders(evt.folders_json).all) return;
    const photo = await env.DB!.prepare(`SELECT * FROM source_photos WHERE id = ?`).bind(photoId).first<any>();
    if (!photo) return;
    await sharePhoto(env, mapEvent(evt, env), photo, origin);
    await syncAlbumToR2(env, eventId);
  } catch (err) {
    console.error("[PagesAPI] share", err);
  }
}

interface PurgeCounts {
  photos: number;
  strips: number;
  bytes: number;
}

// Remove every stored file of an event, including the public album page data.
async function purgeEventFiles(env: Env, eventId: string, dryRun = false): Promise<PurgeCounts> {
  const db = env.DB!;
  const evt = await db
    .prepare(`SELECT cover_key, logo_key FROM events WHERE id = ?`)
    .bind(eventId)
    .first<any>();
  const photos =
    (
      await db
        .prepare(`SELECT r2_key, thumb_key, size_bytes FROM source_photos WHERE event_id = ?`)
        .bind(eventId)
        .all<any>()
    ).results || [];
  const strips =
    (
      await db
        .prepare(
          `SELECT id, uuid, strip_r2_key, print_r2_key, meta_r2_key, strip_bytes, print_bytes FROM strips WHERE event_id = ? AND (deleted_at IS NULL OR deleted_at = 'pending')`,
        )
        .bind(eventId)
        .all<any>()
    ).results || [];
  const counts: PurgeCounts = { photos: photos.length, strips: strips.length, bytes: 0 };
  for (const p of photos) counts.bytes += Number(p.size_bytes || 0);
  for (const s of strips) counts.bytes += Number(s.strip_bytes || 0) + Number(s.print_bytes || 0);
  if (dryRun) return counts;

  const keys: string[] = [`albums/${eventId}.json`];
  const add = (k?: string | null) => {
    if (k && !k.startsWith("static:")) keys.push(k);
  };
  for (const p of photos) {
    add(p.r2_key);
    add(p.thumb_key);
  }
  for (const s of strips) {
    // Old demo rows borrowed another event's files; never delete those.
    if (String(s.id).startsWith("str-demo-")) continue;
    if (isSharedPhoto(String(s.id))) keys.push(...sharedKeys(s.uuid));
    add(s.strip_r2_key);
    add(s.print_r2_key);
    add(s.meta_r2_key);
  }
  for (const k of [evt?.cover_key, evt?.logo_key]) {
    if (String(k || "").startsWith(`events/${eventId}/`)) add(k);
  }
  await deleteKeys(env, keys);
  return counts;
}

async function expireEvent(env: Env, eventId: string): Promise<PurgeCounts> {
  const counts = await purgeEventFiles(env, eventId);
  const t = nowIso();
  await env.DB!.prepare(`DELETE FROM source_photos WHERE event_id = ?`).bind(eventId).run();
  await env
    .DB!.prepare(`UPDATE strips SET deleted_at = ? WHERE event_id = ? AND (deleted_at IS NULL OR deleted_at = 'pending')`)
    .bind(t, eventId)
    .run();
  await env.DB!.prepare(`DELETE FROM print_queue WHERE event_id = ?`).bind(eventId).run();
  await env
    .DB!.prepare(
      `UPDATE events SET archived_at = ?, cover_key = NULL, logo_key = NULL WHERE id = ?`,
    )
    .bind(t, eventId)
    .run();
  return counts;
}

// Pages has no cron, so expiry runs whenever staff, the print laptop or a guest touches the API.
async function expireDueEvents(env: Env): Promise<void> {
  const due = await env
    .DB!.prepare(
      `SELECT id FROM events WHERE archived_at IS NULL AND expires_at IS NOT NULL AND expires_at < ? ORDER BY expires_at LIMIT 3`,
    )
    .bind(nowIso())
    .all<{ id: string }>();
  for (const ev of due.results || []) await expireEvent(env, ev.id);
}

// A claimed job with no answer may or may not have printed, so a person must check before reprinting.
async function flagStalePrints(env: Env): Promise<void> {
  await env
    .DB!.prepare(
      `UPDATE print_queue SET status = 'check', error_msg = 'ขาดการติดต่อระหว่างพิมพ์ กรุณาดูที่เครื่องพิมพ์ก่อนสั่งซ้ำ', updated_at = ? WHERE status = 'printing' AND updated_at < ?`,
    )
    .bind(nowIso(), new Date(Date.now() - PRINT_LEASE_MS).toISOString())
    .run();
}

function parseBefore(raw: string | null): [string, string] | null {
  const i = (raw || "").indexOf("|");
  return i > 0 ? [raw!.slice(0, i), raw!.slice(i + 1)] : null;
}

function getClientIp(req: Request): string {
  return (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "local")
    .split(",")[0]
    .trim()
    .slice(0, 64);
}

export async function onRequest(context: {
  request: Request;
  env: Env;
  params: { path?: string[] };
  waitUntil?: (p: Promise<unknown>) => void;
}): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);
  const subPath = "/" + (context.params.path || []).join("/");
  const method = request.method.toUpperCase();
  const background = async (job: Promise<unknown>) => {
    const safe = job.catch((err) => console.error("[PagesAPI] background", err));
    if (context.waitUntil) context.waitUntil(safe);
    else await safe;
  };

  try {
    // -------- Health & Setup Status --------
    if (method === "GET" && subPath === "/health") {
      return json({
        ok: true,
        dbBound: Boolean(env.DB),
        r2Bound: Boolean(env.R2),
        authConfigured: Boolean(env.OWNER_PIN && env.OWNER_PIN.trim().length >= 4),
        staffPinConfigured: Boolean(env.STAFF_PIN && env.STAFF_PIN.trim().length >= 4),
        bridgeConfigured: Boolean(env.BRIDGE_KEY && env.BRIDGE_KEY.trim().length >= 12),
        r2PublicUrl: r2Base(env),
        privateBucketBound: Boolean(env.R2_PRIVATE),
      });
    }

    if (!env.DB || !env.R2) {
      return json(
        {
          error:
            "Cloud Studio ยังไม่ได้ผูก Cloudflare D1 (DB) หรือ R2 Bucket (R2) — ดูขั้นตอนตั้งค่าใน CLOUD_STUDIO_SETUP.md",
          code: "BINDINGS_MISSING",
          dbBound: Boolean(env.DB),
          r2Bound: Boolean(env.R2),
        },
        503,
      );
    }

    // -------- Public: which event a guest photo belongs to, and whether it is still open --------
    const publicPhotoMatch = subPath.match(/^\/public\/photo\/([^/]+)$/);
    if (method === "GET" && publicPhotoMatch) {
      const row = await env.DB.prepare(
        `SELECT s.folder, s.deleted_at, s.strip_r2_key, e.* , s.deleted_at AS strip_deleted
         FROM strips s LEFT JOIN events e ON e.id = s.event_id WHERE s.uuid = ?`,
      )
        .bind(sanitizeId(publicPhotoMatch[1]))
        .first<any>();
      // Unknown here usually means the on-site laptop uploaded it; the page then reads its own metadata.
      if (!row) return json({ known: false });
      const closed =
        row.strip_deleted ||
        !row.id ||
        row.archived_at ||
        (row.expires_at && row.expires_at < nowIso());
      if (closed) {
        await background(expireDueEvents(env));
        return json({ known: true, expired: true }, 410);
      }
      const evt = mapEvent(row, env);
      return json({
        known: true,
        eventId: evt.id,
        title: evt.showCustomText && evt.title ? evt.title : evt.name,
        dateText: evt.dateText,
        studioCredit: evt.studioCredit,
        themeAccent: evt.themeAccent,
        logoUrl: evt.logoUrl,
        pdpaEnabled: evt.pdpaEnabled,
        expiresAt: evt.expiresAt,
      });
    }

    // -------- Auth --------
    if (method === "GET" && subPath === "/auth/me") {
      const sess = await getSession(request, env);
      if (!sess) return json({ authenticated: false }, 200);
      return json({ authenticated: true, role: sess.role, studioId: sess.studioId });
    }

    if (method === "POST" && subPath === "/auth/login") {
      const ownerPin = (env.OWNER_PIN || "").trim();
      const staffPin = (env.STAFF_PIN || "").trim();
      if (ownerPin.length < 4) {
        return json(
          {
            error: "ยังไม่ได้ตั้งค่า Secret OWNER_PIN บน Cloudflare Pages (ขั้นต่ำ 4 หลัก)",
            code: "AUTH_NOT_CONFIGURED",
          },
          503,
        );
      }

      const ip = getClientIp(request);
      const t = nowSec();
      const att = await env.DB.prepare(
        `SELECT fail_count, window_start FROM auth_attempts WHERE ip = ?`,
      )
        .bind(ip)
        .first<{ fail_count: number; window_start: number }>();

      if (att && t - att.window_start < RATE_WINDOW_SEC && att.fail_count >= RATE_MAX_FAILS) {
        const waitMin = Math.ceil((RATE_WINDOW_SEC - (t - att.window_start)) / 60);
        return json({ error: `ใส่รหัสผิดเกินกำหนด กรุณารอ ${waitMin} นาทีแล้วลองใหม่` }, 429);
      }

      let body: { pin?: string } = {};
      try {
        body = (await request.json()) as { pin?: string };
      } catch {}
      const pin = String(body.pin || "").trim();

      let role: "owner" | "staff" | null = null;
      if (await timingSafeEq(pin, ownerPin)) role = "owner";
      else if (staffPin.length >= 4 && (await timingSafeEq(pin, staffPin))) role = "staff";

      if (!role) {
        const nextCount = att && t - att.window_start < RATE_WINDOW_SEC ? att.fail_count + 1 : 1;
        const winStart = att && t - att.window_start < RATE_WINDOW_SEC ? att.window_start : t;
        await env.DB.prepare(
          `INSERT INTO auth_attempts (ip, fail_count, window_start) VALUES (?, ?, ?)
           ON CONFLICT(ip) DO UPDATE SET fail_count=excluded.fail_count, window_start=excluded.window_start`,
        )
          .bind(ip, nextCount, winStart)
          .run();
        return json({ error: "รหัส PIN ไม่ถูกต้อง" }, 401);
      }

      await env.DB.prepare(`DELETE FROM auth_attempts WHERE ip = ?`).bind(ip).run();
      const rawToken = randomHex(32);
      const hash = await sha256Hex(rawToken);
      const expiresAt = t + SESSION_TTL_SEC;
      await env.DB.prepare(
        `INSERT INTO sessions (token_hash, role, studio_id, expires_at, created_at) VALUES (?, ?, 'studio-default', ?, ?)`,
      )
        .bind(hash, role, expiresAt, nowIso())
        .run();

      const secureFlag = url.protocol === "https:" ? "; Secure" : "";
      const cookie = `${COOKIE_NAME}=${rawToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SEC}${secureFlag}`;
      return json({ ok: true, role, studioId: "studio-default" }, 200, { "Set-Cookie": cookie });
    }

    if (method === "POST" && subPath === "/auth/logout") {
      const token = parseCookies(request)[COOKIE_NAME] || "";
      if (token) {
        const hash = await sha256Hex(token);
        await env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(hash).run();
      }
      const secureFlag = url.protocol === "https:" ? "; Secure" : "";
      return json({ ok: true }, 200, {
        "Set-Cookie": `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}`,
      });
    }

    // -------- Phase 2: Hybrid Bridge Endpoints (x-bridge-key OR owner session) --------
    if (subPath.startsWith("/bridge/")) {
      const bridgeOk = await isBridgeAuthorized(request, env);
      const sess = bridgeOk ? null : await getSession(request, env);
      if (!bridgeOk && !sess) {
        return json({ error: "Unauthorized" }, 401);
      }

      if (method === "GET" && subPath === "/bridge/status") {
        const row = await env.DB.prepare(
          `SELECT * FROM bridge_state WHERE id = 'primary'`,
        ).first<any>();
        if (!row) return json({ online: false, state: null });
        const ageSec = Math.max(0, Math.round((Date.now() - Date.parse(row.last_seen_at)) / 1000));
        return json({
          online: ageSec <= 45,
          ageSec,
          state: {
            printerName: row.printer_name,
            printerMode: row.printer_mode,
            paperRemaining: Number(row.paper_remaining),
            paperCapacity: Number(row.paper_capacity),
            ftpRunning: Boolean(row.ftp_running),
            ftpPort: Number(row.ftp_port),
            activeEventId: row.active_event_id || null,
            lastSeenAt: row.last_seen_at,
          },
        });
      }

      // Mutations below require actual bridge key OR owner role
      if (!bridgeOk && sess?.role !== "owner") {
        return json({ error: "Bridge key or Owner role required" }, 403);
      }

      if (method === "POST" && subPath === "/bridge/heartbeat") {
        const body = (await request.json().catch(() => ({}))) as Record<string, any>;
        await env.DB.prepare(
          `INSERT INTO bridge_state (id, studio_id, printer_name, printer_mode, paper_remaining, paper_capacity, ftp_running, ftp_port, active_event_id, last_seen_at)
           VALUES ('primary', 'studio-default', ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             printer_name=excluded.printer_name,
             printer_mode=excluded.printer_mode,
             paper_remaining=excluded.paper_remaining,
             paper_capacity=excluded.paper_capacity,
             ftp_running=excluded.ftp_running,
             ftp_port=excluded.ftp_port,
             active_event_id=excluded.active_event_id,
             last_seen_at=excluded.last_seen_at`,
        )
          .bind(
            String(body.printerName || "MOCK_PRINTER").slice(0, 120),
            body.printerMode === "hardware" ? "hardware" : "mock",
            Math.max(0, Number(body.paperRemaining ?? 0)),
            Math.max(10, Number(body.paperCapacity ?? 700)),
            body.ftpRunning ? 1 : 0,
            Number(body.ftpPort ?? 2121),
            body.activeEventId ? sanitizeId(String(body.activeEventId)) : null,
            nowIso(),
          )
          .run();
        await background(expireDueEvents(env));
        return json({ ok: true });
      }

      if (method === "GET" && subPath === "/bridge/queue") {
        await flagStalePrints(env);
        const res = await env.DB.prepare(
          `SELECT * FROM print_queue WHERE status = 'queued' ORDER BY created_at ASC LIMIT 10`,
        ).all<any>();
        return json({ jobs: res.results || [] });
      }

      const claimMatch = subPath.match(/^\/bridge\/queue\/([^/]+)\/claim$/);
      if (method === "POST" && claimMatch) {
        const jobId = sanitizeId(claimMatch[1]);
        const body = (await request.json().catch(() => ({}))) as { claimedBy?: string };
        const res = await env.DB.prepare(
          `UPDATE print_queue SET status = 'printing', claimed_by = ?, updated_at = ? WHERE id = ? AND status = 'queued'`,
        )
          .bind(String(body.claimedBy || "local-bridge").slice(0, 64), nowIso(), jobId)
          .run();
        if ((res.meta?.changes ?? 0) === 0) {
          return json({ error: "Job already claimed or missing" }, 409);
        }
        return json({ ok: true });
      }

      const completeMatch = subPath.match(/^\/bridge\/queue\/([^/]+)\/complete$/);
      if (method === "POST" && completeMatch) {
        const jobId = sanitizeId(completeMatch[1]);
        const body = (await request.json().catch(() => ({}))) as {
          status?: string;
          errorMsg?: string;
        };
        const st = body.status === "failed" ? "failed" : "printed";
        await env.DB.prepare(
          `UPDATE print_queue SET status = ?, error_msg = ?, updated_at = ? WHERE id = ?`,
        )
          .bind(st, body.errorMsg ? String(body.errorMsg).slice(0, 300) : null, nowIso(), jobId)
          .run();
        return json({ ok: true });
      }

      const printFileMatch = subPath.match(/^\/bridge\/print-file\/([^/]+)$/);
      if (method === "GET" && printFileMatch) {
        const uuid = sanitizeId(printFileMatch[1]);
        const obj = await getPrivate(env, `prints/${uuid}.jpg`);
        if (!obj || !obj.body) return json({ error: "Print file not found" }, 404);
        return new Response(obj.body, {
          headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" },
        });
      }

      if (method === "POST" && subPath === "/bridge/photos") {
        const form = await request.formData();
        const eventId = sanitizeId(String(form.get("eventId") || ""));
        const fromLaptop = folderName(form.get("folder"));
        const source = String(form.get("sourceId") || "").toLowerCase().replace(/[^a-f0-9]/g, "").slice(0, 12);
        const filename = String(form.get("filename") || "camera.jpg").slice(0, 120);
        const full = form.get("file");
        const thumb = form.get("thumb");
        if (!eventId || !(full instanceof File)) {
          return json({ error: "eventId and file required" }, 400);
        }
        const evt = await env.DB.prepare(`SELECT folders_json FROM events WHERE id = ?`)
          .bind(eventId)
          .first<{ folders_json: string }>();
        if (!evt) return json({ error: "Event not found" }, 404);
        if (full.size > MAX_UPLOAD_BYTES) return json({ error: "File too large" }, 413);
        const fullBytes = new Uint8Array(await full.arrayBuffer());
        if (!isValidImageMagic(fullBytes, "image/jpeg")) {
          return json({ error: "Invalid JPEG" }, 400);
        }
        const id = `ph-${source.length === 12 ? source : randomHex(6)}`;
        const known = await env.DB.prepare(`SELECT event_id FROM source_photos WHERE id = ?`)
          .bind(id)
          .first<{ event_id: string }>();
        if (known) return known.event_id === eventId ? json({ ok: true, id }) : json({ error: "Photo id in use" }, 400);
        const fullKey = `private/events/${eventId}/${id}.jpg`;
        const thumbKey = `private/events/${eventId}/${id}_t.jpg`;
        await privateBucket(env).put(fullKey, fullBytes, {
          httpMetadata: { contentType: "image/jpeg", cacheControl: "private, max-age=86400" },
        });
        if (thumb instanceof File && thumb.size <= 2 * 1024 * 1024) {
          await privateBucket(env).put(thumbKey, new Uint8Array(await thumb.arrayBuffer()), {
            httpMetadata: { contentType: "image/jpeg", cacheControl: "private, max-age=86400" },
          });
        } else {
          await privateBucket(env).put(thumbKey, fullBytes, {
            httpMetadata: { contentType: "image/jpeg", cacheControl: "private, max-age=86400" },
          });
        }
        // The laptop's choice wins; without one, the part of the day chosen on the website applies.
        const parts = readFolders(evt.folders_json);
        let folder = fromLaptop || parts.into;
        if (folder && !parts.list.includes(folder)) {
          if (parts.list.length < MAX_FOLDERS) {
            await env.DB.prepare(`UPDATE events SET folders_json = ? WHERE id = ?`)
              .bind(writeFolders([...parts.list, folder], parts.into, parts.all), eventId)
              .run();
          } else folder = "";
        }
        await env.DB.prepare(
          `INSERT INTO source_photos (id, event_id, folder, r2_key, thumb_key, filename, size_bytes, origin, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'bridge', ?)`,
        )
          .bind(id, eventId, folder, fullKey, thumbKey, filename, fullBytes.length, nowIso())
          .run();
        await shareNewPhoto(env, eventId, id, url.origin);
        return json({ ok: true, id });
      }

      return json({ error: "Unknown bridge endpoint" }, 404);
    }

    // -------- All remaining routes require authenticated session --------
    const session = await getSession(request, env);
    if (!session) {
      return json({ error: "กรุณาเข้าสู่ระบบด้วยรหัส PIN ก่อนใช้งาน" }, 401);
    }

    const ownsEvent = async (eventId: string) =>
      Boolean(
        await env
          .DB!.prepare(`SELECT id FROM events WHERE id = ? AND studio_id = ?`)
          .bind(eventId, session.studioId)
          .first(),
      );

    // -------- Authenticated Private Media Proxy --------
    if (method === "GET" && subPath.startsWith("/media/")) {
      const key = decodeURIComponent(subPath.slice("/media/".length));
      if (!key.startsWith("private/") || key.includes("..")) {
        return json({ error: "Forbidden key" }, 403);
      }
      const obj = await getPrivate(env, key);
      if (!obj || !obj.body) return json({ error: "Not found" }, 404);
      return new Response(obj.body, {
        headers: {
          "Content-Type": obj.httpMetadata?.contentType || "image/jpeg",
          "Cache-Control": "private, max-age=604800, immutable",
        },
      });
    }

    // -------- Events --------
    if (method === "GET" && subPath === "/events") {
      await background(expireDueEvents(env));
      const res = await env.DB.prepare(
        `SELECT e.*,
           (SELECT COUNT(*) FROM source_photos p WHERE p.event_id = e.id) AS photo_count,
           (SELECT COUNT(*) FROM strips s WHERE s.event_id = e.id AND s.deleted_at IS NULL) AS strip_count,
           (SELECT p.thumb_key FROM source_photos p WHERE p.event_id = e.id ORDER BY p.created_at DESC, p.id DESC LIMIT 1) AS last_thumb,
           (SELECT s.strip_r2_key FROM strips s WHERE s.event_id = e.id AND s.deleted_at IS NULL ORDER BY s.created_at DESC, s.id DESC LIMIT 1) AS last_strip
         FROM events e
         WHERE e.studio_id = ?
         ORDER BY e.archived_at IS NOT NULL ASC, e.created_at DESC`,
      )
        .bind(session.studioId)
        .all<any>();
      const events = (res.results || []).map((r) => ({
        ...mapEvent(r, env),
        photoCount: Number(r.photo_count || 0),
        stripCount: Number(r.strip_count || 0),
        photoUrl: privateKeyUrl(r.last_thumb),
        cardUrl: publicKeyUrl(r.last_strip, r2Base(env)),
      }));
      return json({ events });
    }

    if (method === "POST" && subPath === "/events") {
      if (session.role !== "owner") {
        return json({ error: "เฉพาะ Owner เท่านั้นที่สร้างงานใหม่ได้" }, 403);
      }
      const body = (await request.json().catch(() => ({}))) as Record<string, any>;
      const name = String(body.name || "")
        .trim()
        .slice(0, 100);
      if (!name) return json({ error: "กรุณาระบุชื่องาน" }, 400);
      const id = `evt-${randomHex(4)}`;
      const dateText = String(body.dateText || "")
        .trim()
        .slice(0, 40);
      const studioCredit = String(body.studioCredit || "189 Wedding Studio")
        .trim()
        .slice(0, 80);
      const themeAccent = /^#[0-9a-fA-F]{6}$/.test(String(body.themeAccent || ""))
        ? String(body.themeAccent)
        : "#9E7C44";
      const templateId = sanitizeId(String(body.templateId || "postcard-signature"));
      const folders = Array.isArray(body.folders)
        ? body.folders
            .map(folderName)
            .filter(Boolean)
            .slice(0, MAX_FOLDERS)
        : [];
      const retentionDays = Math.max(0, Math.min(3650, Number(body.retentionDays ?? 30)));
      const expiresAt = expiryFor(dateText, retentionDays);
      await env.DB.prepare(
        `INSERT INTO events (id, studio_id, name, date_text, studio_credit, theme_accent, template_id, folders_json, show_custom_text, title, subtitle, footer_text, watermark_enabled, pdpa_enabled, retention_days, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          id,
          session.studioId,
          name,
          dateText,
          studioCredit,
          themeAccent,
          templateId,
          writeFolders(folders, "", body.shareAll === true),
          body.showCustomText === false ? 0 : 1,
          String(body.title || name)
            .trim()
            .slice(0, 80),
          String(body.subtitle || dateText)
            .trim()
            .slice(0, 80),
          String(body.footerText ?? "ขอบคุณที่มาร่วมงานของเราสองคน")
            .trim()
            .slice(0, 100),
          body.watermarkEnabled === false ? 0 : 1,
          body.pdpaEnabled === false ? 0 : 1,
          retentionDays,
          expiresAt,
          nowIso(),
        )
        .run();

      await syncAlbumToR2(env, id);
      const created = await env.DB.prepare(`SELECT * FROM events WHERE id = ?`).bind(id).first();
      return json({ event: mapEvent(created, env) }, 201);
    }

    const eventPatchMatch = subPath.match(/^\/events\/([^/]+)$/);
    if (method === "PATCH" && eventPatchMatch) {
      if (session.role !== "owner") {
        return json({ error: "เฉพาะ Owner เท่านั้นที่แก้ไขการตั้งค่างานได้" }, 403);
      }
      const id = sanitizeId(eventPatchMatch[1]);
      const existing = await env.DB.prepare(`SELECT * FROM events WHERE id = ? AND studio_id = ?`)
        .bind(id, session.studioId)
        .first<any>();
      if (!existing) return json({ error: "ไม่พบงานนี้" }, 404);
      const body = (await request.json().catch(() => ({}))) as Record<string, any>;
      const retentionDays =
        body.retentionDays !== undefined
          ? Math.max(0, Math.min(3650, Number(body.retentionDays)))
          : Number(existing.retention_days ?? 30);
      const dateText =
        body.dateText !== undefined
          ? String(body.dateText).trim().slice(0, 40)
          : String(existing.date_text || "");
      const parts = readFolders(existing.folders_json);
      // Moving the wedding moves the deletion day with it.
      const moved = dateText !== (existing.date_text || "") && !existing.archived_at;
      const expiresAt =
        body.retentionDays !== undefined || (moved && existing.expires_at)
          ? expiryFor(dateText, retentionDays)
          : existing.expires_at;
      await env.DB.prepare(
        `UPDATE events SET
           name = ?, date_text = ?, studio_credit = ?, theme_accent = ?,
           template_id = ?, title = ?, subtitle = ?, footer_text = ?,
           watermark_enabled = ?, pdpa_enabled = ?, retention_days = ?, expires_at = ?, folders_json = ?,
           archived_at = CASE WHEN ? THEN NULL ELSE archived_at END
         WHERE id = ? AND studio_id = ?`,
      )
        .bind(
          body.name !== undefined ? String(body.name).trim().slice(0, 100) : existing.name,
          dateText,
          body.studioCredit !== undefined
            ? String(body.studioCredit).trim().slice(0, 80)
            : existing.studio_credit,
          body.themeAccent && /^#[0-9a-fA-F]{6}$/.test(String(body.themeAccent))
            ? String(body.themeAccent)
            : existing.theme_accent,
          body.templateId ? sanitizeId(String(body.templateId)) : existing.template_id,
          body.title !== undefined ? String(body.title).trim().slice(0, 80) : existing.title,
          body.subtitle !== undefined
            ? String(body.subtitle).trim().slice(0, 80)
            : existing.subtitle,
          body.footerText !== undefined
            ? String(body.footerText).trim().slice(0, 100)
            : existing.footer_text,
          body.watermarkEnabled !== undefined
            ? body.watermarkEnabled
              ? 1
              : 0
            : existing.watermark_enabled,
          body.pdpaEnabled !== undefined ? (body.pdpaEnabled ? 1 : 0) : existing.pdpa_enabled,
          retentionDays,
          expiresAt,
          typeof body.shareAll === "boolean" ? writeFolders(parts.list, parts.into, body.shareAll) : existing.folders_json,
          body.retentionDays !== undefined ? 1 : 0,
          id,
          session.studioId,
        )
        .run();
      await syncAlbumToR2(env, id);
      const updated = await env.DB.prepare(`SELECT * FROM events WHERE id = ?`).bind(id).first();
      return json({ event: mapEvent(updated, env) });
    }

    if (method === "DELETE" && eventPatchMatch) {
      if (session.role !== "owner") {
        return json({ error: "เฉพาะ Owner เท่านั้นที่ลบงานได้" }, 403);
      }
      const id = sanitizeId(eventPatchMatch[1]);
      const existing = await env.DB.prepare(`SELECT id FROM events WHERE id = ? AND studio_id = ?`)
        .bind(id, session.studioId)
        .first<{ id: string }>();
      if (!existing) return json({ error: "ไม่พบงานนี้" }, 404);
      await purgeEventFiles(env, id);
      await env.DB.prepare(`DELETE FROM source_photos WHERE event_id = ?`).bind(id).run();
      await env.DB.prepare(`DELETE FROM strips WHERE event_id = ?`).bind(id).run();
      await env.DB.prepare(`DELETE FROM print_queue WHERE event_id = ?`).bind(id).run();
      await env.DB.prepare(`DELETE FROM events WHERE id = ? AND studio_id = ?`)
        .bind(id, session.studioId)
        .run();
      return json({ ok: true, deletedId: id });
    }

    // -------- Album cover: publish one chosen photo --------
    // -------- The company or studio logo printed on brand cards and shown to guests --------
    const logoMatch = subPath.match(/^\/events\/([^/]+)\/logo$/);
    if (logoMatch) {
      const eventId = sanitizeId(logoMatch[1]);
      const evt = await env.DB.prepare(`SELECT logo_key FROM events WHERE id = ? AND studio_id = ?`)
        .bind(eventId, session.studioId)
        .first<{ logo_key: string | null }>();
      if (!evt) return json({ error: "ไม่พบงานนี้" }, 404);
      if (method === "GET") {
        const obj = evt.logo_key ? await env.R2.get(evt.logo_key) : null;
        if (!obj || !obj.body) return json({ error: "ยังไม่มีโลโก้" }, 404);
        return new Response(obj.body, {
          headers: {
            "Content-Type": obj.httpMetadata?.contentType || "image/png",
            "Cache-Control": "private, max-age=604800, immutable",
          },
        });
      }
      if (session.role !== "owner") return json({ error: "เฉพาะ Owner เท่านั้นที่เปลี่ยนโลโก้ได้" }, 403);
      let logoKey: string | null = null;
      if (method === "POST") {
        const form = await request.formData().catch(() => null);
        const file = form?.get("file");
        if (!(file instanceof File)) return json({ error: "เลือกไฟล์โลโก้ก่อน" }, 400);
        const types: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
        const ext = types[file.type];
        if (!ext) return json({ error: "ใช้ไฟล์ PNG, JPG หรือ WEBP" }, 415);
        if (file.size > 4 * 1024 * 1024) return json({ error: "ไฟล์โลโก้ใหญ่เกิน 4 MB" }, 413);
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!isValidImageMagic(bytes, file.type)) return json({ error: "ไฟล์นี้ไม่ใช่รูปภาพ" }, 415);
        logoKey = `events/${eventId}/logo_${randomHex(6)}.${ext}`;
        await env.R2.put(logoKey, bytes, {
          httpMetadata: { contentType: file.type, cacheControl: "public, max-age=86400" },
        });
      } else if (method !== "DELETE") {
        return json({ error: "Method not allowed" }, 405);
      }
      await env.DB.prepare(`UPDATE events SET logo_key = ? WHERE id = ?`).bind(logoKey, eventId).run();
      if (evt.logo_key && evt.logo_key !== logoKey && evt.logo_key.startsWith(`events/${eventId}/`)) {
        await env.R2.delete(evt.logo_key);
      }
      await syncAlbumToR2(env, eventId);
      const row = await env.DB.prepare(`SELECT * FROM events WHERE id = ?`).bind(eventId).first<any>();
      return json({ ok: true, event: mapEvent(row, env) });
    }

    const coverMatch = subPath.match(/^\/events\/([^/]+)\/cover$/);
    if (method === "POST" && coverMatch) {
      if (session.role !== "owner") return json({ error: "เฉพาะ Owner เท่านั้นที่ตั้งภาพปกได้" }, 403);
      const eventId = sanitizeId(coverMatch[1]);
      const body = (await request.json().catch(() => ({}))) as { photoId?: string };
      const row = await env.DB.prepare(
        `SELECT p.r2_key, e.cover_key FROM source_photos p JOIN events e ON e.id = p.event_id
         WHERE p.id = ? AND p.event_id = ? AND e.studio_id = ?`,
      )
        .bind(sanitizeId(String(body.photoId || "")), eventId, session.studioId)
        .first<{ r2_key: string; cover_key: string | null }>();
      if (!row) return json({ error: "ไม่พบรูปนี้ในงาน" }, 404);
      let coverKey = row.r2_key;
      if (!coverKey.startsWith("static:")) {
        const src = await getPrivate(env, row.r2_key);
        if (!src) return json({ error: "ไม่พบไฟล์รูป" }, 404);
        const ext = row.r2_key.endsWith(".png") ? "png" : "jpg";
        coverKey = `events/${eventId}/cover_${randomHex(6)}.${ext}`;
        await env.R2.put(coverKey, await src.arrayBuffer(), {
          httpMetadata: {
            contentType: ext === "png" ? "image/png" : "image/jpeg",
            cacheControl: "public, max-age=86400",
          },
        });
      }
      await env.DB.prepare(`UPDATE events SET cover_key = ? WHERE id = ?`)
        .bind(coverKey, eventId)
        .run();
      if (
        row.cover_key &&
        row.cover_key !== coverKey &&
        row.cover_key.startsWith(`events/${eventId}/`)
      ) {
        await env.R2.delete(row.cover_key);
      }
      await syncAlbumToR2(env, eventId);
      return json({ ok: true, coverUrl: publicKeyUrl(coverKey, r2Base(env)) });
    }

    // -------- Parts of the day: added when needed, by anyone on the team --------
    const sectionsMatch = subPath.match(/^\/events\/([^/]+)\/sections$/);
    if (method === "POST" && sectionsMatch) {
      const eventId = sanitizeId(sectionsMatch[1]);
      const row = await env.DB.prepare(`SELECT folders_json FROM events WHERE id = ? AND studio_id = ?`)
        .bind(eventId, session.studioId)
        .first<{ folders_json: string }>();
      if (!row) return json({ error: "ไม่พบงานนี้" }, 404);
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const action = String(body.action || "");
      const name = folderName(body.name);
      const to = folderName(body.to);
      let { list, into, all } = readFolders(row.folders_json);

      if ((action === "rename" || action === "remove") && session.role !== "owner") {
        return json({ error: "เฉพาะเจ้าของที่เปลี่ยนชื่อหรือลบช่วงได้" }, 403);
      }
      const fresh = action === "add" ? name : action === "rename" ? to : "";
      if (action === "add" || action === "rename") {
        if (!fresh || fresh === "ทั้งหมด") return json({ error: "ใส่ชื่อช่วงก่อน" }, 400);
        if (list.some((x) => x !== (action === "rename" ? name : "") && x.toLowerCase() === fresh.toLowerCase())) {
          return json({ error: `มีช่วง “${fresh}” แล้ว` }, 409);
        }
      }
      if (action !== "add" && name && !list.includes(name)) return json({ error: "ไม่พบช่วงนี้" }, 404);

      if (action === "add") {
        if (list.length >= MAX_FOLDERS) return json({ error: `แยกได้ไม่เกิน ${MAX_FOLDERS} ช่วง` }, 400);
        list = [...list, name];
        into = name;
      } else if (action === "into") {
        into = name;
      } else if ((action === "rename" || action === "remove") && name) {
        list = action === "rename" ? list.map((x) => (x === name ? to : x)) : list.filter((x) => x !== name);
        if (into === name) into = to;
      } else {
        return json({ error: "คำสั่งไม่ถูกต้อง" }, 400);
      }
      await env.DB.prepare(`UPDATE events SET folders_json = ? WHERE id = ?`)
        .bind(writeFolders(list, into, all), eventId)
        .run();
      if (action === "rename" || action === "remove") {
        const next = action === "rename" ? to : "";
        for (const table of ["source_photos", "strips"]) {
          await env.DB.prepare(`UPDATE ${table} SET folder = ? WHERE event_id = ? AND folder = ?`)
            .bind(next, eventId, name)
            .run();
        }
        await syncAlbumToR2(env, eventId);
      }
      return json({ folders: list, activeFolder: into });
    }

    const movePhotosMatch = subPath.match(/^\/events\/([^/]+)\/photos\/move$/);
    if (method === "POST" && movePhotosMatch) {
      const eventId = sanitizeId(movePhotosMatch[1]);
      const row = await env.DB.prepare(`SELECT folders_json FROM events WHERE id = ? AND studio_id = ?`)
        .bind(eventId, session.studioId)
        .first<{ folders_json: string }>();
      if (!row) return json({ error: "ไม่พบงานนี้" }, 404);
      const body = (await request.json().catch(() => ({}))) as { ids?: unknown; folder?: unknown };
      const folder = folderName(body.folder);
      if (folder && !readFolders(row.folders_json).list.includes(folder)) {
        return json({ error: "ไม่พบช่วงนี้" }, 404);
      }
      const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).slice(0, 5000);
      const res = await env.DB.prepare(
        `UPDATE source_photos SET folder = ? WHERE event_id = ? AND id IN (SELECT value FROM json_each(?))`,
      )
        .bind(folder, eventId, JSON.stringify(ids))
        .run();
      const shared = await env.DB.prepare(
        `UPDATE strips SET folder = ? WHERE event_id = ? AND id IN (SELECT 'str-' || value FROM json_each(?))`,
      )
        .bind(folder, eventId, JSON.stringify(ids))
        .run();
      if (shared.meta?.changes) await syncAlbumToR2(env, eventId);
      return json({ moved: res.meta?.changes ?? 0 });
    }

    // -------- Photos the guests see without anyone making a card --------
    const shareAllMatch = subPath.match(/^\/events\/([^/]+)\/share$/);
    if (method === "POST" && shareAllMatch) {
      const eventId = sanitizeId(shareAllMatch[1]);
      const row = await env.DB.prepare(`SELECT * FROM events WHERE id = ? AND studio_id = ?`)
        .bind(eventId, session.studioId)
        .first<any>();
      if (!row) return json({ error: "ไม่พบงานนี้" }, 404);
      const evt = mapEvent(row, env);
      if (!evt.shareAll || evt.archivedAt) return json({ shared: 0, left: 0 });
      // Oldest first; a photo whose file cannot be read is stepped over with "after".
      const after = parseBefore(url.searchParams.get("after"));
      const res = await env.DB.prepare(
        `SELECT p.* FROM source_photos p LEFT JOIN strips s ON s.id = 'str-' || p.id
         WHERE p.event_id = ? AND (s.id IS NULL OR s.deleted_at = 'pending')${
           after ? " AND (p.created_at > ? OR (p.created_at = ? AND p.id > ?))" : ""
         } ORDER BY p.created_at, p.id LIMIT ${SHARE_BATCH}`,
      )
        .bind(eventId, ...(after ? [after[0], after[0], after[1]] : []))
        .all<any>();
      const rows = res.results || [];
      for (let i = 0; i < rows.length; i += 3) {
        await Promise.all(rows.slice(i, i + 3).map((p) => sharePhoto(env, evt, p, url.origin)));
      }
      if (rows.length) await syncAlbumToR2(env, eventId);
      const last = rows.length === SHARE_BATCH ? rows[rows.length - 1] : null;
      return json({ shared: rows.length, next: last ? `${last.created_at}|${last.id}` : null });
    }

    const sharePhotoMatch = subPath.match(/^\/photos\/([^/]+)\/share$/);
    if (method === "POST" && sharePhotoMatch) {
      const id = sanitizeId(sharePhotoMatch[1]);
      const { on } = (await request.json().catch(() => ({}))) as { on?: unknown };
      const photo = await env.DB.prepare(
        `SELECT p.* FROM source_photos p JOIN events e ON e.id = p.event_id WHERE p.id = ? AND e.studio_id = ? AND e.archived_at IS NULL`,
      )
        .bind(id, session.studioId)
        .first<any>();
      if (!photo) return json({ error: "ไม่พบรูป" }, 404);
      const strip = await env.DB.prepare(`SELECT uuid FROM strips WHERE id = ?`)
        .bind(sharedId(id))
        .first<{ uuid: string }>();
      if (on === true) {
        if (strip) {
          await env.DB.prepare(`UPDATE strips SET deleted_at = 'pending' WHERE id = ? AND deleted_at IS NOT NULL`)
            .bind(sharedId(id))
            .run();
        }
        const evt = await env.DB.prepare(`SELECT * FROM events WHERE id = ?`).bind(photo.event_id).first<any>();
        if (!(await sharePhoto(env, mapEvent(evt, env), photo, url.origin))) {
          return json({ error: "เปิดไฟล์รูปนี้ไม่ได้ ลองเพิ่มรูปใหม่" }, 404);
        }
      } else if (strip) {
        await env.DB.prepare(`UPDATE strips SET deleted_at = ? WHERE id = ?`).bind(nowIso(), sharedId(id)).run();
        await deleteKeys(env, sharedKeys(strip.uuid));
      } else {
        return json({ error: "แขกยังไม่เห็นรูปนี้" }, 409);
      }
      await syncAlbumToR2(env, photo.event_id);
      return json({ ok: true, share: on === true ? "shown" : "hidden" });
    }

    // -------- Source Photos --------
    const evtPhotosMatch = subPath.match(/^\/events\/([^/]+)\/photos$/);
    if (method === "GET" && evtPhotosMatch) {
      const eventId = sanitizeId(evtPhotosMatch[1]);
      if (!(await ownsEvent(eventId))) return json({ error: "ไม่พบงานนี้" }, 404);
      const folder = url.searchParams.get("folder") || "";
      const before = parseBefore(url.searchParams.get("before"));
      const find = (url.searchParams.get("q") || "").trim().slice(0, 80);
      const oldest = url.searchParams.get("sort") === "old";
      const where = `event_id = ?${folder ? " AND folder = ?" : ""}${find ? " AND instr(lower(filename), lower(?)) > 0" : ""}`;
      const args = [eventId, ...(folder ? [folder] : []), ...(find ? [find] : [])];
      const [past, way] = oldest ? [">", "ASC"] : ["<", "DESC"];
      const count = await env.DB.prepare(`SELECT COUNT(*) AS n FROM source_photos WHERE ${where}`)
        .bind(...args)
        .first<{ n: number }>();
      const res = await env.DB.prepare(
        `SELECT *, (SELECT ifnull(s.deleted_at, 'shown') FROM strips s WHERE s.id = 'str-' || source_photos.id) AS share
         FROM source_photos WHERE ${where}${
          before ? ` AND (created_at ${past} ? OR (created_at = ? AND id ${past} ?))` : ""
        } ORDER BY created_at ${way}, id ${way} LIMIT ${PAGE_SIZE}`,
      )
        .bind(...args, ...(before ? [before[0], before[0], before[1]] : []))
        .all<any>();
      const rows = res.results || [];
      const last = rows.length === PAGE_SIZE ? rows[rows.length - 1] : null;
      const photos = rows.map((r) => ({
        id: r.id,
        eventId: r.event_id,
        folder: r.folder || "",
        filename: r.filename || "photo.jpg",
        sizeBytes: Number(r.size_bytes || 0),
        width: Number(r.width || 0),
        height: Number(r.height || 0),
        origin: r.origin || "cloud",
        url: privateKeyUrl(r.r2_key),
        thumbUrl: privateKeyUrl(r.thumb_key),
        createdAt: r.created_at,
        share: !r.share || r.share === "pending" ? "" : r.share === "shown" ? "shown" : "hidden",
      }));
      return json({
        photos,
        total: Number(count?.n || 0),
        next: last ? `${last.created_at}|${last.id}` : null,
      });
    }

    if (method === "POST" && evtPhotosMatch) {
      const eventId = sanitizeId(evtPhotosMatch[1]);
      const evt = await env.DB.prepare(`SELECT folders_json FROM events WHERE id = ? AND studio_id = ?`)
        .bind(eventId, session.studioId)
        .first<{ folders_json: string }>();
      if (!evt) return json({ error: "ไม่พบงานนี้" }, 404);

      const form = await request.formData();
      const file = form.get("file");
      const thumb = form.get("thumb");
      // Another device may have renamed the part of the day a moment ago.
      const asked = folderName(form.get("folder"));
      const folder = readFolders(evt.folders_json).list.includes(asked) ? asked : "";
      const filename = String(
        form.get("filename") || (file instanceof File ? file.name : "photo.jpg"),
      ).slice(0, 120);
      const width = Math.max(0, Number(form.get("width") || 0));
      const height = Math.max(0, Number(form.get("height") || 0));
      if (!(file instanceof File)) return json({ error: "กรุณาแนบไฟล์รูปภาพ" }, 400);
      if (file.size > MAX_UPLOAD_BYTES) return json({ error: "ไฟล์ใหญ่เกิน 12 MB" }, 413);

      const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!isValidImageMagic(bytes, mime)) {
        return json({ error: "รองรับเฉพาะไฟล์ JPG หรือ PNG เท่านั้น" }, 400);
      }

      const id = `ph-${randomHex(6)}`;
      const ext = mime === "image/png" ? "png" : "jpg";
      const fullKey = `private/events/${eventId}/${id}.${ext}`;
      const thumbKey = `private/events/${eventId}/${id}_t.jpg`;
      await privateBucket(env).put(fullKey, bytes, {
        httpMetadata: { contentType: mime, cacheControl: "private, max-age=604800" },
      });
      if (thumb instanceof File && thumb.size <= 2 * 1024 * 1024) {
        const tb = new Uint8Array(await thumb.arrayBuffer());
        await privateBucket(env).put(thumbKey, tb, {
          httpMetadata: { contentType: "image/jpeg", cacheControl: "private, max-age=604800" },
        });
      } else {
        await privateBucket(env).put(thumbKey, bytes, {
          httpMetadata: { contentType: mime, cacheControl: "private, max-age=604800" },
        });
      }

      await env.DB.prepare(
        `INSERT INTO source_photos (id, event_id, folder, r2_key, thumb_key, filename, size_bytes, width, height, origin, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'cloud', ?)`,
      )
        .bind(
          id,
          eventId,
          folder,
          fullKey,
          thumbKey,
          filename,
          bytes.length,
          width,
          height,
          nowIso(),
        )
        .run();
      await shareNewPhoto(env, eventId, id, url.origin);

      return json(
        {
          photo: {
            id,
            eventId,
            folder,
            filename,
            sizeBytes: bytes.length,
            width,
            height,
            origin: "cloud",
            url: `/api/media/${fullKey}`,
            thumbUrl: `/api/media/${thumbKey}`,
            createdAt: nowIso(),
          },
        },
        201,
      );
    }

    const delPhotoMatch = subPath.match(/^\/photos\/([^/]+)$/);
    if (method === "DELETE" && delPhotoMatch) {
      if (session.role !== "owner") return json({ error: "เฉพาะ Owner เท่านั้นที่ลบรูปได้" }, 403);
      const id = sanitizeId(delPhotoMatch[1]);
      const row = await env.DB.prepare(
        `SELECT p.r2_key, p.thumb_key, p.event_id, s.uuid FROM source_photos p JOIN events e ON e.id = p.event_id
         LEFT JOIN strips s ON s.id = 'str-' || p.id WHERE p.id = ? AND e.studio_id = ?`,
      )
        .bind(id, session.studioId)
        .first<{ r2_key: string; thumb_key: string; event_id: string; uuid: string | null }>();
      if (!row) return json({ error: "ไม่พบรูป" }, 404);
      if (row.uuid) {
        // The row stays, marked deleted, so the guest's link says the photo is closed.
        await env.DB.prepare(`UPDATE strips SET deleted_at = ? WHERE id = ?`).bind(nowIso(), sharedId(id)).run();
      }
      const delKeys = [row.r2_key, row.thumb_key].filter((k) => k && !k.startsWith("static:"));
      if (row.uuid) delKeys.push(...sharedKeys(row.uuid));
      if (delKeys.length > 0) await deleteKeys(env, delKeys);
      await env.DB.prepare(`DELETE FROM source_photos WHERE id = ?`).bind(id).run();
      if (row.uuid) await syncAlbumToR2(env, row.event_id);
      return json({ ok: true });
    }

    // -------- Composed Strips + QR + Optional Hybrid Print Queue --------
    const evtStripsMatch = subPath.match(/^\/events\/([^/]+)\/strips$/);
    if (method === "GET" && evtStripsMatch) {
      const eventId = sanitizeId(evtStripsMatch[1]);
      if (!(await ownsEvent(eventId))) return json({ error: "ไม่พบงานนี้" }, 404);
      const pub = r2Base(env);
      const before = parseBefore(url.searchParams.get("before"));
      const count = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM strips WHERE event_id = ? AND deleted_at IS NULL`,
      )
        .bind(eventId)
        .first<{ n: number }>();
      const res = await env.DB.prepare(
        `SELECT s.*,
           (SELECT status FROM print_queue q WHERE q.strip_uuid = s.uuid ORDER BY q.created_at DESC LIMIT 1) AS print_status
         FROM strips s
         WHERE s.event_id = ? AND s.deleted_at IS NULL${
           before ? " AND (s.created_at < ? OR (s.created_at = ? AND s.id < ?))" : ""
         }
         ORDER BY s.created_at DESC, s.id DESC LIMIT ${PAGE_SIZE}`,
      )
        .bind(eventId, ...(before ? [before[0], before[0], before[1]] : []))
        .all<any>();
      const rows = res.results || [];
      const last = rows.length === PAGE_SIZE ? rows[rows.length - 1] : null;
      return json({
        total: Number(count?.n || 0),
        next: last ? `${last.created_at}|${last.id}` : null,
        strips: rows.map((r) => ({
          id: r.id,
          uuid: r.uuid,
          eventId: r.event_id,
          templateId: r.template_id,
          folder: r.folder || "",
          filter: r.filter || "original",
          stripUrl: pub ? `${pub}/${r.strip_r2_key}` : "",
          thumbUrl: pub && isSharedPhoto(r.id) ? `${pub}/strips/${r.uuid}_t.jpg` : "",
          guestUrl: `${url.origin}/p/${r.uuid}`,
          printStatus: r.print_status || "qr_only",
          createdAt: r.created_at,
        })),
      });
    }

    if (method === "POST" && evtStripsMatch) {
      const eventId = sanitizeId(evtStripsMatch[1]);
      const evtRow = await env.DB.prepare(`SELECT * FROM events WHERE id = ? AND studio_id = ?`)
        .bind(eventId, session.studioId)
        .first<any>();
      if (!evtRow) return json({ error: "ไม่พบงานนี้" }, 404);
      const evt = mapEvent(evtRow, env);

      const form = await request.formData();
      const stripFile = form.get("strip");
      const printFile = form.get("print");
      if (!(stripFile instanceof File)) return json({ error: "Missing composed strip image" }, 400);
      if (stripFile.size > MAX_UPLOAD_BYTES) return json({ error: "Strip too large" }, 413);

      const stripBytes = new Uint8Array(await stripFile.arrayBuffer());
      if (!isValidImageMagic(stripBytes, "image/jpeg")) {
        return json({ error: "Composed strip must be JPEG" }, 400);
      }

      // Use client-passed uuid ONLY if valid short hex generated from our preflight UUID, else fresh
      const rawUuid = String(form.get("uuid") || "").trim();
      const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}$/.test(rawUuid)
        ? rawUuid
        : `${randomHex(4)}-${randomHex(2)}`;
      const templateId = sanitizeId(String(form.get("templateId") || evt.templateId));
      const asked = folderName(form.get("folder"));
      const folder = evt.folders.includes(asked) ? asked : "";
      const filter = sanitizeId(String(form.get("filter") || "original"));
      const printNow = form.get("printNow") === "true" || form.get("printNow") === "1";
      const copies = Math.max(1, Math.min(10, Number(form.get("copies") || 1)));
      const widthPx = Math.max(600, Math.min(3600, Number(form.get("widthPx") || 1200)));
      const heightPx = Math.max(600, Math.min(3600, Number(form.get("heightPx") || 1800)));

      const stripKey = `strips/${uuid}.jpg`;
      const metaKey = `meta/${uuid}.json`;

      // Reserve the code before writing any file, so a repeated code can never replace someone's photo.
      const id = `str-${randomHex(6)}`;
      const taken = await env.R2.head(stripKey);
      const reserved = taken
        ? null
        : await env.DB.prepare(
            `INSERT OR IGNORE INTO strips (id, uuid, event_id, template_id, folder, strip_r2_key, meta_r2_key, strip_bytes, filter, created_at, deleted_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
          )
            .bind(
              id,
              uuid,
              eventId,
              templateId,
              folder,
              stripKey,
              metaKey,
              stripBytes.length,
              filter,
              nowIso(),
            )
            .run();
      if (!reserved || (reserved.meta?.changes ?? 0) === 0) {
        return json({ error: "รหัสภาพนี้ถูกใช้แล้ว ระบบจะสร้างรหัสใหม่ให้", code: "UUID_TAKEN" }, 409);
      }

      let printKey: string | null = null;
      let printLen = 0;
      try {
        await env.R2.put(stripKey, stripBytes, {
          httpMetadata: { contentType: "image/jpeg", cacheControl: "public, max-age=2592000" },
        });

        if (printFile instanceof File && printFile.size <= MAX_UPLOAD_BYTES) {
          const pb = new Uint8Array(await printFile.arrayBuffer());
          if (isValidImageMagic(pb, "image/jpeg")) {
            printKey = `prints/${uuid}.jpg`;
            printLen = pb.length;
            await privateBucket(env).put(printKey, pb, {
              httpMetadata: { contentType: "image/jpeg", cacheControl: "private, max-age=604800" },
            });
          }
        }

        await writeMeta(env, evt, uuid, folder);

        await env.DB.prepare(
          `UPDATE strips SET print_r2_key = ?, print_bytes = ?, deleted_at = NULL WHERE id = ?`,
        )
          .bind(printKey, printLen, id)
          .run();
      } catch (err) {
        await deleteKeys(env, [stripKey, metaKey, `prints/${uuid}.jpg`]).catch(() => {});
        await env.DB.prepare(`DELETE FROM strips WHERE id = ?`).bind(id).run();
        throw err;
      }

      let queuedJobId: string | null = null;
      if (printNow && printKey) {
        queuedJobId = `pq-${randomHex(6)}`;
        await env.DB.prepare(
          `INSERT INTO print_queue (id, studio_id, event_id, strip_uuid, print_r2_key, copies, width_px, height_px, dpi, status, requested_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 300, 'queued', ?, ?, ?)`,
        )
          .bind(
            queuedJobId,
            session.studioId,
            eventId,
            uuid,
            printKey,
            copies,
            widthPx,
            heightPx,
            session.role,
            nowIso(),
            nowIso(),
          )
          .run();
      }

      await syncAlbumToR2(env, eventId);
      const pub = r2Base(env);
      return json(
        {
          id,
          uuid,
          guestUrl: `${url.origin}/p/${uuid}?openExternalBrowser=1`,
          stripUrl: pub ? `${pub}/${stripKey}` : "",
          albumUrl: `${url.origin}/album/${eventId}`,
          printQueueId: queuedJobId,
          printStatus: queuedJobId ? "queued" : "qr_only",
        },
        201,
      );
    }

    // -------- Hybrid Print Queue View (Staff + Owner) --------
    const printActionMatch = subPath.match(/^\/print-queue\/([^/]+)\/(retry|cancel)$/);
    if (method === "POST" && printActionMatch) {
      const retry = printActionMatch[2] === "retry";
      const res = await env.DB.prepare(
        `UPDATE print_queue SET status = ?, error_msg = NULL, claimed_by = NULL, updated_at = ?
         WHERE id = ? AND studio_id = ? AND status IN (${retry ? "'failed','check','cancelled'" : "'queued','failed','check'"})`,
      )
        .bind(
          retry ? "queued" : "cancelled",
          nowIso(),
          sanitizeId(printActionMatch[1]),
          session.studioId,
        )
        .run();
      if ((res.meta?.changes ?? 0) === 0) return json({ error: "สถานะงานพิมพ์เปลี่ยนไปแล้ว" }, 409);
      return json({ ok: true });
    }

    if (method === "GET" && subPath === "/print-queue") {
      await flagStalePrints(env);
      const res = await env.DB.prepare(
        `SELECT q.*, e.name AS event_name FROM print_queue q
         LEFT JOIN events e ON e.id = q.event_id
         WHERE q.studio_id = ?
         ORDER BY q.created_at DESC LIMIT 80`,
      )
        .bind(session.studioId)
        .all<any>();
      return json({ jobs: res.results || [] });
    }

    // -------- Phase 3: Commercial Admin (Owner Only) --------
    if (subPath.startsWith("/admin/")) {
      if (session.role !== "owner") {
        return json({ error: "เฉพาะ Owner เท่านั้นที่เข้าถึงส่วนจัดการระบบได้" }, 403);
      }

      if (method === "GET" && subPath === "/admin/stats") {
        const counts = await env.DB.prepare(
          `SELECT
             (SELECT COUNT(*) FROM events WHERE studio_id = ?) AS events_count,
             (SELECT COUNT(*) FROM events WHERE studio_id = ? AND archived_at IS NULL AND expires_at IS NOT NULL AND expires_at < ?) AS expired_events,
             (SELECT COUNT(*) FROM source_photos p JOIN events e ON e.id = p.event_id WHERE e.studio_id = ?) AS photos_count,
             (SELECT COALESCE(SUM(p.size_bytes), 0) FROM source_photos p JOIN events e ON e.id = p.event_id WHERE e.studio_id = ? AND p.r2_key NOT LIKE 'static:%') AS photos_bytes,
             (SELECT COUNT(*) FROM strips s JOIN events e ON e.id = s.event_id WHERE e.studio_id = ? AND s.deleted_at IS NULL) AS strips_count,
             (SELECT COALESCE(SUM(s.strip_bytes + s.print_bytes), 0) FROM strips s JOIN events e ON e.id = s.event_id WHERE e.studio_id = ? AND s.deleted_at IS NULL) AS strips_bytes,
             (SELECT COUNT(*) FROM print_queue WHERE studio_id = ? AND status = 'queued') AS queued_prints`,
        )
          .bind(
            session.studioId,
            session.studioId,
            nowIso(),
            session.studioId,
            session.studioId,
            session.studioId,
            session.studioId,
            session.studioId,
          )
          .first<any>();

        const usedBytes = Number(counts?.photos_bytes || 0) + Number(counts?.strips_bytes || 0);
        return json({
          eventsCount: Number(counts?.events_count || 0),
          expiredEvents: Number(counts?.expired_events || 0),
          photosCount: Number(counts?.photos_count || 0),
          stripsCount: Number(counts?.strips_count || 0),
          queuedPrints: Number(counts?.queued_prints || 0),
          usedBytes,
          quotaBytes: FREE_R2_QUOTA_BYTES,
          quotaPct: Math.min(100, Math.round((usedBytes / FREE_R2_QUOTA_BYTES) * 1000) / 10),
        });
      }

      if (method === "POST" && subPath === "/admin/retention/cleanup") {
        const dryRun = url.searchParams.get("dryRun") === "1";
        const expired = await env.DB.prepare(
          `SELECT id FROM events WHERE studio_id = ? AND archived_at IS NULL AND expires_at IS NOT NULL AND expires_at < ?`,
        )
          .bind(session.studioId, nowIso())
          .all<{ id: string }>();
        const evtList = expired.results || [];
        const sum: PurgeCounts = { photos: 0, strips: 0, bytes: 0 };
        for (const ev of evtList) {
          const c = dryRun
            ? await purgeEventFiles(env, ev.id, true)
            : await expireEvent(env, ev.id);
          sum.photos += c.photos;
          sum.strips += c.strips;
          sum.bytes += c.bytes;
        }

        return json({
          dryRun,
          expiredEvents: evtList.length,
          photosDeleted: sum.photos,
          stripsDeleted: sum.strips,
          freedBytes: sum.bytes,
        });
      }

      // Move originals and print files out of the public bucket, a page at a time.
      if (method === "POST" && subPath === "/admin/move-private") {
        if (!env.R2_PRIVATE) return json({ error: "ยังไม่ได้ผูก bucket ส่วนตัว (R2_PRIVATE)" }, 400);
        const after = url.searchParams.get("after") || "";
        const res = await env.DB.prepare(
          `SELECT k FROM (
             SELECT r2_key AS k FROM source_photos UNION SELECT thumb_key FROM source_photos
             UNION SELECT print_r2_key FROM strips WHERE print_r2_key IS NOT NULL
           ) WHERE k > ? AND k NOT LIKE 'static:%' ORDER BY k LIMIT 60`,
        )
          .bind(after)
          .all<{ k: string }>();
        const keys = (res.results || []).map((r) => r.k);
        let moved = 0;
        for (const key of keys) {
          const obj = await env.R2.get(key);
          if (!obj) continue;
          await env.R2_PRIVATE.put(key, await obj.arrayBuffer(), {
            httpMetadata: obj.httpMetadata,
          });
          await env.R2.delete(key);
          moved++;
        }
        return json({ ok: true, moved, next: keys.length === 60 ? keys[keys.length - 1] : null });
      }

      if (method === "POST" && subPath === "/admin/seed-demo") {
        const DEMO_EVT_ID = "evt-demo-nonmint";
        const DEMO_PHOTOS: Array<[string, string]> = [
          ["ceremony_01_rod_nam_sang.jpg", "พิธีเช้า"],
          ["ceremony_02_ring_exchange.jpg", "พิธีเช้า"],
          ["ceremony_03_wai_garlands.jpg", "พิธีเช้า"],
          ["ceremony_04_parents_blessing.jpg", "พิธีเช้า"],
          ["ceremony_05_petal_aisle.jpg", "พิธีเช้า"],
          ["ceremony_06_jasmine_portrait.jpg", "พิธีเช้า"],
          ["editorial_01_bride_solo.jpg", "พิธีเช้า"],
          ["editorial_02_groom_solo.jpg", "พิธีเช้า"],
          ["editorial_03_wedding_rings.jpg", "พิธีเช้า"],
          ["editorial_04_forehead_golden.jpg", "พิธีเช้า"],
          ["editorial_05_floral_arch.jpg", "พิธีเช้า"],
          ["editorial_06_garden_walk.jpg", "พิธีเช้า"],
          ["backdrop_01_couple_classic.jpg", "Backdrop"],
          ["backdrop_02_couple_heart.jpg", "Backdrop"],
          ["backdrop_03_family_four.jpg", "Backdrop"],
          ["backdrop_04_bridesmaids.jpg", "Backdrop"],
          ["backdrop_05_groomsmen.jpg", "Backdrop"],
          ["backdrop_06_besties_trio.jpg", "Backdrop"],
          ["reception_01_sparkler_entrance.jpg", "ฉลองเย็น"],
          ["reception_02_cake_cutting.jpg", "ฉลองเย็น"],
          ["reception_03_champagne_tower.jpg", "ฉลองเย็น"],
          ["reception_04_first_dance.jpg", "ฉลองเย็น"],
          ["reception_05_bouquet_toss.jpg", "ฉลองเย็น"],
          ["reception_06_toast_table.jpg", "ฉลองเย็น"],
          ["afterparty_01_sunglasses.jpg", "After-Party"],
          ["afterparty_02_friends_toast.jpg", "After-Party"],
          ["afterparty_03_trio_peace.jpg", "After-Party"],
          ["afterparty_04_dance_floor.jpg", "After-Party"],
          ["afterparty_05_grandparents.jpg", "After-Party"],
          ["afterparty_06_sunset_veil_kiss.jpg", "After-Party"],
        ];

        // The demo uses bundled sample photos only. Older versions borrowed cards from a real event.
        const coverKey = "static:/demo-photos/afterparty_06_sunset_veil_kiss.jpg";
        await env.DB.prepare(`DELETE FROM strips WHERE event_id = ? AND id LIKE 'str-demo-%'`)
          .bind(DEMO_EVT_ID)
          .run();
        await env.DB.prepare(`UPDATE events SET cover_key = ? WHERE id = ?`)
          .bind(coverKey, DEMO_EVT_ID)
          .run();

        await env.DB.prepare(
          `INSERT OR IGNORE INTO events
             (id, studio_id, name, date_text, studio_credit, theme_accent, template_id, folders_json, show_custom_text, title, subtitle, footer_text, watermark_enabled, pdpa_enabled, cover_key, retention_days, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 1, 1, ?, 0, NULL, ?)`,
        )
          .bind(
            DEMO_EVT_ID,
            session.studioId,
            "NON & MINT — Wedding Day (ตัวอย่าง)",
            "20.12.2026",
            "189 Wedding Studio",
            "#9E7C44",
            "postcard-signature",
            JSON.stringify(["พิธีเช้า", "Backdrop", "ฉลองเย็น", "After-Party"]),
            "NON & MINT",
            "20 . 12 . 2026",
            "ขอบคุณที่มาร่วมยินดีในวันสำคัญของเรา",
            coverKey,
            nowIso(),
          )
          .run();

        for (let i = 0; i < DEMO_PHOTOS.length; i++) {
          const [fname, zone] = DEMO_PHOTOS[i];
          const pid = `ph-demo-${String(i + 1).padStart(2, "0")}`;
          const ts = new Date(Date.now() - (DEMO_PHOTOS.length - i) * 1000).toISOString();
          await env.DB.prepare(
            `INSERT OR IGNORE INTO source_photos (id, event_id, folder, r2_key, thumb_key, filename, size_bytes, width, height, origin, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 0, 1200, 900, 'demo', ?)`,
          )
            .bind(
              pid,
              DEMO_EVT_ID,
              zone,
              `static:/demo-photos/${fname}`,
              `static:/demo-photos/thumbs/${fname}`,
              fname,
              ts,
            )
            .run();
        }

        await syncAlbumToR2(env, DEMO_EVT_ID);
        return json({
          ok: true,
          eventId: DEMO_EVT_ID,
          photosSeeded: DEMO_PHOTOS.length,
        });
      }

      if (method === "GET" && subPath === "/admin/studios") {
        const res = await env.DB.prepare(`SELECT * FROM studios ORDER BY created_at ASC`).all();
        return json({ studios: res.results || [] });
      }

      if (method === "POST" && subPath === "/admin/studios") {
        const body = (await request.json().catch(() => ({}))) as Record<string, any>;
        const name = String(body.name || "")
          .trim()
          .slice(0, 80);
        const slug = String(body.domainSlug || "")
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, "")
          .slice(0, 32);
        if (!name || !slug) return json({ error: "กรุณาระบุชื่อสตูดิโอและ Slug (a-z, 0-9)" }, 400);
        const id = `stu-${randomHex(4)}`;
        await env.DB.prepare(
          `INSERT INTO studios (id, name, credit_text, domain_slug, default_retention_days, theme_accent, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
          .bind(
            id,
            name,
            String(body.creditText || name)
              .trim()
              .slice(0, 80),
            slug,
            Math.max(1, Math.min(3650, Number(body.defaultRetentionDays ?? 30))),
            /^#[0-9a-fA-F]{6}$/.test(String(body.themeAccent || ""))
              ? String(body.themeAccent)
              : "#9E7C44",
            nowIso(),
          )
          .run();
        return json({ ok: true, id }, 201);
      }
    }

    return json({ error: "Not found" }, 404);
  } catch (err: any) {
    console.error("[PagesAPI]", err);
    return json({ error: err?.message || "Internal server error" }, 500);
  }
}
