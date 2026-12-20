// Cloudflare Pages Functions API — 189 Wedding Studio
// Supports:
//   Phase 1: Cloud Web Studio (Auth PINs Owner/Staff, Events, Private Photos, 300 DPI Strips + R2 Album Sync)
//   Phase 2: Hybrid Cloud Print & FTP Bridge (Heartbeat, Atomic Print Queue, Camera Photo Relay)
//   Phase 3: Commercial Admin (Multi-Studio Profiles, R2 Quota Estimator, Retention Policy & Cleanup)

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
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string | ReadableStream,
    opts?: { httpMetadata?: { contentType?: string; cacheControl?: string } }
  ): Promise<any>;
  delete(key: string | string[]): Promise<void>;
}

interface Env {
  DB?: D1Database;
  R2?: R2Bucket;
  OWNER_PIN?: string;
  STAFF_PIN?: string;
  BRIDGE_KEY?: string;
  R2_PUBLIC_URL?: string;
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

function addDaysIso(days: number): string | null {
  if (!days || days <= 0) return null;
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString();
}

function safeFolders(jsonStr: string | null | undefined): string[] {
  try {
    const arr = JSON.parse(jsonStr || "[]");
    if (Array.isArray(arr)) return arr.map((x) => String(x).trim()).filter(Boolean).slice(0, 20);
  } catch {}
  return [];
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
    folders: safeFolders(row.folders_json),
    showCustomText: Boolean(row.show_custom_text),
    title: row.title || row.name,
    subtitle: row.subtitle || row.date_text || "",
    footerText: row.footer_text || "",
    watermarkEnabled: Boolean(row.watermark_enabled),
    pdpaEnabled: Boolean(row.pdpa_enabled),
    coverUrl: row.cover_key && pub ? `${pub}/${row.cover_key}` : null,
    logoUrl: row.logo_key && pub ? `${pub}/${row.logo_key}` : null,
    retentionDays: Number(row.retention_days ?? 30),
    expiresAt: row.expires_at || null,
    createdAt: row.created_at,
    archivedAt: row.archived_at || null,
  };
}

async function getSession(req: Request, env: Env): Promise<SessionInfo | null> {
  if (!env.DB) return null;
  const authHeader = req.headers.get("authorization") || "";
  const bearer = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const token = bearer || parseCookies(req)[COOKIE_NAME] || "";
  if (!token || token.length < 20) return null;
  const hash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT role, studio_id, expires_at FROM sessions WHERE token_hash = ?`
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
  if (!evtRow) return;
  const evt = mapEvent(evtRow, env);
  const pub = r2Base(env);

  const stripsRes = await env.DB.prepare(
    `SELECT uuid, folder, created_at FROM strips WHERE event_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 500`
  )
    .bind(eventId)
    .all<{ uuid: string; folder: string; created_at: string }>();
  const rows = stripsRes.results || [];

  const folders = Array.from(
    new Set([...evt.folders, ...rows.map((r) => r.folder || "").filter(Boolean)])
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
  await env.R2.put("albums/latest.json", payload, {
    httpMetadata: {
      contentType: "application/json; charset=utf-8",
      cacheControl: "public, max-age=30",
    },
  });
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
}): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);
  const subPath = "/" + (context.params.path || []).join("/");
  const method = request.method.toUpperCase();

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
      });
    }

    if (!env.DB || !env.R2) {
      return json(
        {
          error: "Cloud Studio ยังไม่ได้ผูก Cloudflare D1 (DB) หรือ R2 Bucket (R2) — ดูขั้นตอนตั้งค่าใน CLOUD_STUDIO_SETUP.md",
          code: "BINDINGS_MISSING",
          dbBound: Boolean(env.DB),
          r2Bound: Boolean(env.R2),
        },
        503
      );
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
          503
        );
      }

      const ip = getClientIp(request);
      const t = nowSec();
      const att = await env.DB.prepare(
        `SELECT fail_count, window_start FROM auth_attempts WHERE ip = ?`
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
           ON CONFLICT(ip) DO UPDATE SET fail_count=excluded.fail_count, window_start=excluded.window_start`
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
        `INSERT INTO sessions (token_hash, role, studio_id, expires_at, created_at) VALUES (?, ?, 'studio-default', ?, ?)`
      )
        .bind(hash, role, expiresAt, nowIso())
        .run();

      const secureFlag = url.protocol === "https:" ? "; Secure" : "";
      const cookie = `${COOKIE_NAME}=${rawToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SEC}${secureFlag}`;
      return json(
        { ok: true, role, studioId: "studio-default" },
        200,
        { "Set-Cookie": cookie }
      );
    }

    if (method === "POST" && subPath === "/auth/logout") {
      const token = parseCookies(request)[COOKIE_NAME] || "";
      if (token) {
        const hash = await sha256Hex(token);
        await env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(hash).run();
      }
      const secureFlag = url.protocol === "https:" ? "; Secure" : "";
      return json(
        { ok: true },
        200,
        { "Set-Cookie": `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag}` }
      );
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
          `SELECT * FROM bridge_state WHERE id = 'primary'`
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
             last_seen_at=excluded.last_seen_at`
        )
          .bind(
            String(body.printerName || "MOCK_PRINTER").slice(0, 120),
            body.printerMode === "hardware" ? "hardware" : "mock",
            Math.max(0, Number(body.paperRemaining ?? 0)),
            Math.max(10, Number(body.paperCapacity ?? 700)),
            body.ftpRunning ? 1 : 0,
            Number(body.ftpPort ?? 2121),
            body.activeEventId ? sanitizeId(String(body.activeEventId)) : null,
            nowIso()
          )
          .run();
        return json({ ok: true });
      }

      if (method === "GET" && subPath === "/bridge/queue") {
        const res = await env.DB.prepare(
          `SELECT * FROM print_queue WHERE status = 'queued' ORDER BY created_at ASC LIMIT 10`
        ).all<any>();
        return json({ jobs: res.results || [] });
      }

      const claimMatch = subPath.match(/^\/bridge\/queue\/([^/]+)\/claim$/);
      if (method === "POST" && claimMatch) {
        const jobId = sanitizeId(claimMatch[1]);
        const body = (await request.json().catch(() => ({}))) as { claimedBy?: string };
        const res = await env.DB.prepare(
          `UPDATE print_queue SET status = 'printing', claimed_by = ?, updated_at = ? WHERE id = ? AND status = 'queued'`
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
          `UPDATE print_queue SET status = ?, error_msg = ?, updated_at = ? WHERE id = ?`
        )
          .bind(st, body.errorMsg ? String(body.errorMsg).slice(0, 300) : null, nowIso(), jobId)
          .run();
        return json({ ok: true });
      }

      const printFileMatch = subPath.match(/^\/bridge\/print-file\/([^/]+)$/);
      if (method === "GET" && printFileMatch) {
        const uuid = sanitizeId(printFileMatch[1]);
        const obj = await env.R2.get(`prints/${uuid}.jpg`);
        if (!obj || !obj.body) return json({ error: "Print file not found" }, 404);
        return new Response(obj.body, {
          headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" },
        });
      }

      if (method === "POST" && subPath === "/bridge/photos") {
        const form = await request.formData();
        const eventId = sanitizeId(String(form.get("eventId") || ""));
        const folder = String(form.get("folder") || "").trim().slice(0, 60);
        const filename = String(form.get("filename") || "camera.jpg").slice(0, 120);
        const full = form.get("file");
        const thumb = form.get("thumb");
        if (!eventId || !(full instanceof File)) {
          return json({ error: "eventId and file required" }, 400);
        }
        const evt = await env.DB.prepare(`SELECT id FROM events WHERE id = ?`).bind(eventId).first();
        if (!evt) return json({ error: "Event not found" }, 404);
        if (full.size > MAX_UPLOAD_BYTES) return json({ error: "File too large" }, 413);
        const fullBytes = new Uint8Array(await full.arrayBuffer());
        if (!isValidImageMagic(fullBytes, "image/jpeg")) {
          return json({ error: "Invalid JPEG" }, 400);
        }
        const id = `ph-${randomHex(6)}`;
        const fullKey = `private/events/${eventId}/${id}.jpg`;
        const thumbKey = `private/events/${eventId}/${id}_t.jpg`;
        await env.R2.put(fullKey, fullBytes, {
          httpMetadata: { contentType: "image/jpeg", cacheControl: "private, max-age=86400" },
        });
        if (thumb instanceof File && thumb.size <= 2 * 1024 * 1024) {
          await env.R2.put(thumbKey, new Uint8Array(await thumb.arrayBuffer()), {
            httpMetadata: { contentType: "image/jpeg", cacheControl: "private, max-age=86400" },
          });
        } else {
          await env.R2.put(thumbKey, fullBytes, {
            httpMetadata: { contentType: "image/jpeg", cacheControl: "private, max-age=86400" },
          });
        }
        await env.DB.prepare(
          `INSERT INTO source_photos (id, event_id, folder, r2_key, thumb_key, filename, size_bytes, origin, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'bridge', ?)`
        )
          .bind(id, eventId, folder, fullKey, thumbKey, filename, fullBytes.length, nowIso())
          .run();
        return json({ ok: true, id });
      }

      return json({ error: "Unknown bridge endpoint" }, 404);
    }

    // -------- All remaining routes require authenticated session --------
    const session = await getSession(request, env);
    if (!session) {
      return json({ error: "กรุณาเข้าสู่ระบบด้วยรหัส PIN ก่อนใช้งาน" }, 401);
    }

    // -------- Authenticated Private Media Proxy --------
    if (method === "GET" && subPath.startsWith("/media/")) {
      const key = decodeURIComponent(subPath.slice("/media/".length));
      if (!key.startsWith("private/") || key.includes("..")) {
        return json({ error: "Forbidden key" }, 403);
      }
      const obj = await env.R2.get(key);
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
      const res = await env.DB.prepare(
        `SELECT e.*,
           (SELECT COUNT(*) FROM source_photos p WHERE p.event_id = e.id) AS photo_count,
           (SELECT COUNT(*) FROM strips s WHERE s.event_id = e.id AND s.deleted_at IS NULL) AS strip_count
         FROM events e
         WHERE e.studio_id = ?
         ORDER BY e.archived_at IS NOT NULL ASC, e.created_at DESC`
      )
        .bind(session.studioId)
        .all<any>();
      const events = (res.results || []).map((r) => ({
        ...mapEvent(r, env),
        photoCount: Number(r.photo_count || 0),
        stripCount: Number(r.strip_count || 0),
      }));
      return json({ events });
    }

    if (method === "POST" && subPath === "/events") {
      if (session.role !== "owner") {
        return json({ error: "เฉพาะ Owner เท่านั้นที่สร้างงานใหม่ได้" }, 403);
      }
      const body = (await request.json().catch(() => ({}))) as Record<string, any>;
      const name = String(body.name || "").trim().slice(0, 100);
      if (!name) return json({ error: "กรุณาระบุชื่องาน" }, 400);
      const id = `evt-${randomHex(4)}`;
      const dateText = String(body.dateText || "").trim().slice(0, 40);
      const studioCredit = String(body.studioCredit || "189 Wedding Studio").trim().slice(0, 80);
      const themeAccent = /^#[0-9a-fA-F]{6}$/.test(String(body.themeAccent || ""))
        ? String(body.themeAccent)
        : "#9E7C44";
      const templateId = sanitizeId(String(body.templateId || "postcard-signature"));
      const folders = Array.isArray(body.folders)
        ? body.folders.map((f: any) => String(f).trim()).filter(Boolean).slice(0, 16)
        : ["พิธีเช้า", "Backdrop", "ฉลองเย็น", "After-Party"];
      const retentionDays = Math.max(0, Math.min(3650, Number(body.retentionDays ?? 30)));
      const expiresAt = addDaysIso(retentionDays);
      await env.DB.prepare(
        `INSERT INTO events (id, studio_id, name, date_text, studio_credit, theme_accent, template_id, folders_json, show_custom_text, title, subtitle, footer_text, watermark_enabled, pdpa_enabled, retention_days, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          id,
          session.studioId,
          name,
          dateText,
          studioCredit,
          themeAccent,
          templateId,
          JSON.stringify(folders),
          body.showCustomText === false ? 0 : 1,
          String(body.title || name).trim().slice(0, 80),
          String(body.subtitle || dateText).trim().slice(0, 80),
          String(body.footerText ?? "ขอบคุณที่มาร่วมงานของเราสองคน").trim().slice(0, 100),
          body.watermarkEnabled === false ? 0 : 1,
          body.pdpaEnabled === false ? 0 : 1,
          retentionDays,
          expiresAt,
          nowIso()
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
      const existing = await env.DB.prepare(
        `SELECT * FROM events WHERE id = ? AND studio_id = ?`
      )
        .bind(id, session.studioId)
        .first<any>();
      if (!existing) return json({ error: "ไม่พบงานนี้" }, 404);
      const body = (await request.json().catch(() => ({}))) as Record<string, any>;
      const retentionDays =
        body.retentionDays !== undefined
          ? Math.max(0, Math.min(3650, Number(body.retentionDays)))
          : Number(existing.retention_days ?? 30);
      const expiresAt =
        body.retentionDays !== undefined ? addDaysIso(retentionDays) : existing.expires_at;
      const folders = Array.isArray(body.folders)
        ? body.folders.map((f: any) => String(f).trim()).filter(Boolean).slice(0, 16)
        : safeFolders(existing.folders_json);
      await env.DB.prepare(
        `UPDATE events SET
           name = ?, date_text = ?, studio_credit = ?, theme_accent = ?,
           template_id = ?, folders_json = ?, title = ?, subtitle = ?, footer_text = ?,
           watermark_enabled = ?, pdpa_enabled = ?, retention_days = ?, expires_at = ?
         WHERE id = ? AND studio_id = ?`
      )
        .bind(
          body.name !== undefined ? String(body.name).trim().slice(0, 100) : existing.name,
          body.dateText !== undefined ? String(body.dateText).trim().slice(0, 40) : existing.date_text,
          body.studioCredit !== undefined
            ? String(body.studioCredit).trim().slice(0, 80)
            : existing.studio_credit,
          body.themeAccent && /^#[0-9a-fA-F]{6}$/.test(String(body.themeAccent))
            ? String(body.themeAccent)
            : existing.theme_accent,
          body.templateId ? sanitizeId(String(body.templateId)) : existing.template_id,
          JSON.stringify(folders),
          body.title !== undefined ? String(body.title).trim().slice(0, 80) : existing.title,
          body.subtitle !== undefined ? String(body.subtitle).trim().slice(0, 80) : existing.subtitle,
          body.footerText !== undefined
            ? String(body.footerText).trim().slice(0, 100)
            : existing.footer_text,
          body.watermarkEnabled !== undefined ? (body.watermarkEnabled ? 1 : 0) : existing.watermark_enabled,
          body.pdpaEnabled !== undefined ? (body.pdpaEnabled ? 1 : 0) : existing.pdpa_enabled,
          retentionDays,
          expiresAt,
          id,
          session.studioId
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
      const existing = await env.DB.prepare(
        `SELECT id FROM events WHERE id = ? AND studio_id = ?`
      )
        .bind(id, session.studioId)
        .first<{ id: string }>();
      if (!existing) return json({ error: "ไม่พบงานนี้" }, 404);
      const ph = await env.DB.prepare(
        `SELECT r2_key, thumb_key FROM source_photos WHERE event_id = ?`
      )
        .bind(id)
        .all<{ r2_key: string; thumb_key: string }>();
      const st = await env.DB.prepare(
        `SELECT strip_r2_key, print_r2_key, meta_r2_key FROM strips WHERE event_id = ?`
      )
        .bind(id)
        .all<{ strip_r2_key: string; print_r2_key: string | null; meta_r2_key: string }>();
      // Skip deleting shared R2 demo strips imported from evt-a4f16ebd
      const isDemo = id === "evt-demo-nonmint";
      const keys: string[] = [];
      for (const p of ph.results || []) {
        if (p.r2_key && !p.r2_key.startsWith("static:")) keys.push(p.r2_key);
        if (p.thumb_key && !p.thumb_key.startsWith("static:")) keys.push(p.thumb_key);
      }
      if (!isDemo) {
        for (const s of st.results || []) {
          if (s.strip_r2_key) keys.push(s.strip_r2_key);
          if (s.print_r2_key) keys.push(s.print_r2_key);
          if (s.meta_r2_key) keys.push(s.meta_r2_key);
        }
      }
      for (let i = 0; i < keys.length; i += 100) {
        await env.R2.delete(keys.slice(i, i + 100));
      }
      await env.DB.prepare(`DELETE FROM source_photos WHERE event_id = ?`).bind(id).run();
      await env.DB.prepare(`DELETE FROM strips WHERE event_id = ?`).bind(id).run();
      await env.DB.prepare(`DELETE FROM print_queue WHERE event_id = ?`).bind(id).run();
      await env.DB.prepare(`DELETE FROM events WHERE id = ? AND studio_id = ?`).bind(id, session.studioId).run();
      return json({ ok: true, deletedId: id });
    }

    // -------- Source Photos --------
    const evtPhotosMatch = subPath.match(/^\/events\/([^/]+)\/photos$/);
    if (method === "GET" && evtPhotosMatch) {
      const eventId = sanitizeId(evtPhotosMatch[1]);
      const res = await env.DB.prepare(
        `SELECT * FROM source_photos WHERE event_id = ? ORDER BY created_at DESC LIMIT 400`
      )
        .bind(eventId)
        .all<any>();
      const photos = (res.results || []).map((r) => ({
        id: r.id,
        eventId: r.event_id,
        folder: r.folder || "",
        filename: r.filename || "photo.jpg",
        sizeBytes: Number(r.size_bytes || 0),
        width: Number(r.width || 0),
        height: Number(r.height || 0),
        origin: r.origin || "cloud",
        url: String(r.r2_key || "").startsWith("static:")
          ? String(r.r2_key).slice("static:".length)
          : `/api/media/${r.r2_key}`,
        thumbUrl: String(r.thumb_key || "").startsWith("static:")
          ? String(r.thumb_key).slice("static:".length)
          : `/api/media/${r.thumb_key}`,
        createdAt: r.created_at,
      }));
      return json({ photos });
    }

    if (method === "POST" && evtPhotosMatch) {
      const eventId = sanitizeId(evtPhotosMatch[1]);
      const evt = await env.DB.prepare(
        `SELECT id FROM events WHERE id = ? AND studio_id = ?`
      )
        .bind(eventId, session.studioId)
        .first();
      if (!evt) return json({ error: "ไม่พบงานนี้" }, 404);

      const form = await request.formData();
      const file = form.get("file");
      const thumb = form.get("thumb");
      const folder = String(form.get("folder") || "").trim().slice(0, 60);
      const filename = String(form.get("filename") || (file instanceof File ? file.name : "photo.jpg")).slice(0, 120);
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
      await env.R2.put(fullKey, bytes, {
        httpMetadata: { contentType: mime, cacheControl: "private, max-age=604800" },
      });
      if (thumb instanceof File && thumb.size <= 2 * 1024 * 1024) {
        const tb = new Uint8Array(await thumb.arrayBuffer());
        await env.R2.put(thumbKey, tb, {
          httpMetadata: { contentType: "image/jpeg", cacheControl: "private, max-age=604800" },
        });
      } else {
        await env.R2.put(thumbKey, bytes, {
          httpMetadata: { contentType: mime, cacheControl: "private, max-age=604800" },
        });
      }

      await env.DB.prepare(
        `INSERT INTO source_photos (id, event_id, folder, r2_key, thumb_key, filename, size_bytes, width, height, origin, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'cloud', ?)`
      )
        .bind(id, eventId, folder, fullKey, thumbKey, filename, bytes.length, width, height, nowIso())
        .run();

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
        201
      );
    }

    const delPhotoMatch = subPath.match(/^\/photos\/([^/]+)$/);
    if (method === "DELETE" && delPhotoMatch) {
      if (session.role !== "owner") return json({ error: "เฉพาะ Owner เท่านั้นที่ลบรูปได้" }, 403);
      const id = sanitizeId(delPhotoMatch[1]);
      const row = await env.DB.prepare(
        `SELECT r2_key, thumb_key FROM source_photos WHERE id = ?`
      )
        .bind(id)
        .first<{ r2_key: string; thumb_key: string }>();
      if (!row) return json({ error: "ไม่พบรูป" }, 404);
      const delKeys = [row.r2_key, row.thumb_key].filter((k) => k && !k.startsWith("static:"));
      if (delKeys.length > 0) await env.R2.delete(delKeys);
      await env.DB.prepare(`DELETE FROM source_photos WHERE id = ?`).bind(id).run();
      return json({ ok: true });
    }

    // -------- Composed Strips + QR + Optional Hybrid Print Queue --------
    const evtStripsMatch = subPath.match(/^\/events\/([^/]+)\/strips$/);
    if (method === "GET" && evtStripsMatch) {
      const eventId = sanitizeId(evtStripsMatch[1]);
      const pub = r2Base(env);
      const res = await env.DB.prepare(
        `SELECT s.*,
           (SELECT status FROM print_queue q WHERE q.strip_uuid = s.uuid ORDER BY q.created_at DESC LIMIT 1) AS print_status
         FROM strips s
         WHERE s.event_id = ? AND s.deleted_at IS NULL
         ORDER BY s.created_at DESC LIMIT 200`
      )
        .bind(eventId)
        .all<any>();
      return json({
        strips: (res.results || []).map((r) => ({
          id: r.id,
          uuid: r.uuid,
          eventId: r.event_id,
          templateId: r.template_id,
          folder: r.folder || "",
          filter: r.filter || "original",
          stripUrl: pub ? `${pub}/${r.strip_r2_key}` : "",
          guestUrl: `${url.origin}/p/${r.uuid}`,
          printStatus: r.print_status || "qr_only",
          createdAt: r.created_at,
        })),
      });
    }

    if (method === "POST" && evtStripsMatch) {
      const eventId = sanitizeId(evtStripsMatch[1]);
      const evtRow = await env.DB.prepare(
        `SELECT * FROM events WHERE id = ? AND studio_id = ?`
      )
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
      const folder = String(form.get("folder") || "").trim().slice(0, 60);
      const filter = sanitizeId(String(form.get("filter") || "original"));
      const printNow = form.get("printNow") === "true" || form.get("printNow") === "1";
      const copies = Math.max(1, Math.min(10, Number(form.get("copies") || 1)));
      const widthPx = Math.max(600, Math.min(3600, Number(form.get("widthPx") || 1200)));
      const heightPx = Math.max(600, Math.min(3600, Number(form.get("heightPx") || 1800)));

      const stripKey = `strips/${uuid}.jpg`;
      const metaKey = `meta/${uuid}.json`;
      await env.R2.put(stripKey, stripBytes, {
        httpMetadata: { contentType: "image/jpeg", cacheControl: "public, max-age=2592000" },
      });

      let printKey: string | null = null;
      let printLen = 0;
      if (printFile instanceof File && printFile.size <= MAX_UPLOAD_BYTES) {
        const pb = new Uint8Array(await printFile.arrayBuffer());
        if (isValidImageMagic(pb, "image/jpeg")) {
          printKey = `prints/${uuid}.jpg`;
          printLen = pb.length;
          await env.R2.put(printKey, pb, {
            httpMetadata: { contentType: "image/jpeg", cacheControl: "private, max-age=604800" },
          });
        }
      }

      const metaJson = JSON.stringify({
        uuid,
        title: evt.showCustomText && evt.title ? evt.title : evt.name,
        dateText: evt.dateText,
        studioCredit: evt.studioCredit,
        themeAccent: evt.themeAccent,
        logoUrl: evt.logoUrl,
        pdpaEnabled: evt.pdpaEnabled,
        expiresAt: evt.expiresAt,
        folder,
      });
      await env.R2.put(metaKey, metaJson, {
        httpMetadata: { contentType: "application/json; charset=utf-8", cacheControl: "public, max-age=3600" },
      });

      const id = `str-${randomHex(6)}`;
      await env.DB.prepare(
        `INSERT INTO strips (id, uuid, event_id, template_id, folder, strip_r2_key, print_r2_key, meta_r2_key, strip_bytes, print_bytes, filter, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(id, uuid, eventId, templateId, folder, stripKey, printKey, metaKey, stripBytes.length, printLen, filter, nowIso())
        .run();

      let queuedJobId: string | null = null;
      if (printNow && printKey) {
        queuedJobId = `pq-${randomHex(6)}`;
        await env.DB.prepare(
          `INSERT INTO print_queue (id, studio_id, event_id, strip_uuid, print_r2_key, copies, width_px, height_px, dpi, status, requested_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 300, 'queued', ?, ?, ?)`
        )
          .bind(queuedJobId, session.studioId, eventId, uuid, printKey, copies, widthPx, heightPx, session.role, nowIso(), nowIso())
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
        201
      );
    }

    // -------- Hybrid Print Queue View (Staff + Owner) --------
    if (method === "GET" && subPath === "/print-queue") {
      const res = await env.DB.prepare(
        `SELECT q.*, e.name AS event_name FROM print_queue q
         LEFT JOIN events e ON e.id = q.event_id
         WHERE q.studio_id = ?
         ORDER BY q.created_at DESC LIMIT 80`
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
             (SELECT COUNT(*) FROM events WHERE studio_id = ? AND expires_at IS NOT NULL AND expires_at < ?) AS expired_events,
             (SELECT COUNT(*) FROM source_photos p JOIN events e ON e.id = p.event_id WHERE e.studio_id = ?) AS photos_count,
             (SELECT COALESCE(SUM(p.size_bytes), 0) FROM source_photos p JOIN events e ON e.id = p.event_id WHERE e.studio_id = ? AND p.r2_key NOT LIKE 'static:%') AS photos_bytes,
             (SELECT COUNT(*) FROM strips s JOIN events e ON e.id = s.event_id WHERE e.studio_id = ? AND s.deleted_at IS NULL) AS strips_count,
             (SELECT COALESCE(SUM(s.strip_bytes + s.print_bytes), 0) FROM strips s JOIN events e ON e.id = s.event_id WHERE e.studio_id = ? AND s.deleted_at IS NULL) AS strips_bytes,
             (SELECT COUNT(*) FROM print_queue WHERE studio_id = ? AND status = 'queued') AS queued_prints`
        )
          .bind(
            session.studioId,
            session.studioId,
            nowIso(),
            session.studioId,
            session.studioId,
            session.studioId,
            session.studioId,
            session.studioId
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
          `SELECT id, name, expires_at FROM events WHERE studio_id = ? AND expires_at IS NOT NULL AND expires_at < ?`
        )
          .bind(session.studioId, nowIso())
          .all<{ id: string; name: string; expires_at: string }>();
        const evtList = expired.results || [];
        let photosToDelete = 0;
        let stripsToDelete = 0;
        let freedBytes = 0;

        for (const ev of evtList) {
          const ph = await env.DB.prepare(
            `SELECT id, r2_key, thumb_key, size_bytes FROM source_photos WHERE event_id = ?`
          )
            .bind(ev.id)
            .all<{ id: string; r2_key: string; thumb_key: string; size_bytes: number }>();
          const st = await env.DB.prepare(
            `SELECT id, strip_r2_key, print_r2_key, meta_r2_key, strip_bytes, print_bytes FROM strips WHERE event_id = ? AND deleted_at IS NULL`
          )
            .bind(ev.id)
            .all<any>();

          const pRows = ph.results || [];
          const sRows = st.results || [];
          photosToDelete += pRows.length;
          stripsToDelete += sRows.length;
          for (const p of pRows) freedBytes += Number(p.size_bytes || 0);
          for (const s of sRows) freedBytes += Number(s.strip_bytes || 0) + Number(s.print_bytes || 0);

          if (!dryRun) {
            const keys: string[] = [];
            for (const p of pRows) {
              if (p.r2_key && !p.r2_key.startsWith("static:")) keys.push(p.r2_key);
              if (p.thumb_key && !p.thumb_key.startsWith("static:")) keys.push(p.thumb_key);
            }
            for (const s of sRows) {
              if (s.strip_r2_key) keys.push(s.strip_r2_key);
              if (s.print_r2_key) keys.push(s.print_r2_key);
              if (s.meta_r2_key) keys.push(s.meta_r2_key);
            }
            for (let i = 0; i < keys.length; i += 100) {
              await env.R2.delete(keys.slice(i, i + 100));
            }
            await env.DB.prepare(`DELETE FROM source_photos WHERE event_id = ?`).bind(ev.id).run();
            await env.DB.prepare(`UPDATE strips SET deleted_at = ? WHERE event_id = ? AND deleted_at IS NULL`)
              .bind(nowIso(), ev.id)
              .run();
            await env.DB.prepare(`UPDATE events SET archived_at = ? WHERE id = ?`)
              .bind(nowIso(), ev.id)
              .run();
            await syncAlbumToR2(env, ev.id);
          }
        }

        return json({
          dryRun,
          expiredEvents: evtList.length,
          photosDeleted: photosToDelete,
          stripsDeleted: stripsToDelete,
          freedBytes,
        });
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

        // Pull cover & 6 real wedding strips from existing R2 album if present
        let coverKey: string | null = null;
        let importedStrips = 0;
        let existingAlbumItems: Array<{ uuid: string; folder?: string; createdAt?: string }> = [];
        try {
          const albObj = await env.R2.get("albums/evt-a4f16ebd.json");
          if (albObj) {
            const alb = JSON.parse(new TextDecoder().decode(await albObj.arrayBuffer())) as any;
            const pub = r2Base(env);
            if (alb.coverUrl && pub && String(alb.coverUrl).startsWith(pub + "/")) {
              coverKey = String(alb.coverUrl).slice(pub.length + 1);
            }
            if (Array.isArray(alb.items)) existingAlbumItems = alb.items;
          }
        } catch {}

        await env.DB.prepare(
          `INSERT OR IGNORE INTO events
             (id, studio_id, name, date_text, studio_credit, theme_accent, template_id, folders_json, show_custom_text, title, subtitle, footer_text, watermark_enabled, pdpa_enabled, cover_key, retention_days, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 1, 1, ?, 0, NULL, ?)`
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
            nowIso()
          )
          .run();

        for (let i = 0; i < DEMO_PHOTOS.length; i++) {
          const [fname, zone] = DEMO_PHOTOS[i];
          const pid = `ph-demo-${String(i + 1).padStart(2, "0")}`;
          const ts = new Date(Date.now() - (DEMO_PHOTOS.length - i) * 1000).toISOString();
          await env.DB.prepare(
            `INSERT OR IGNORE INTO source_photos (id, event_id, folder, r2_key, thumb_key, filename, size_bytes, width, height, origin, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 0, 1200, 900, 'demo', ?)`
          )
            .bind(
              pid,
              DEMO_EVT_ID,
              zone,
              `static:/demo-photos/${fname}`,
              `static:/demo-photos/thumbs/${fname}`,
              fname,
              ts
            )
            .run();
        }

        for (const item of existingAlbumItems) {
          if (!item?.uuid) continue;
          const sid = `str-demo-${sanitizeId(item.uuid)}`;
          const res = await env.DB.prepare(
            `INSERT OR IGNORE INTO strips (id, uuid, event_id, template_id, folder, strip_r2_key, meta_r2_key, strip_bytes, print_bytes, filter, created_at)
             VALUES (?, ?, ?, 'postcard-signature', ?, ?, ?, 0, 0, 'original', ?)`
          )
            .bind(
              sid,
              sanitizeId(item.uuid),
              DEMO_EVT_ID,
              String(item.folder || "Backdrop"),
              `strips/${sanitizeId(item.uuid)}.jpg`,
              `meta/${sanitizeId(item.uuid)}.json`,
              item.createdAt || nowIso()
            )
            .run();
          if ((res.meta?.changes ?? 0) > 0) importedStrips++;
        }

        await syncAlbumToR2(env, DEMO_EVT_ID);
        return json({
          ok: true,
          eventId: DEMO_EVT_ID,
          photosSeeded: DEMO_PHOTOS.length,
          stripsImported: importedStrips,
        });
      }

      if (method === "GET" && subPath === "/admin/studios") {
        const res = await env.DB.prepare(`SELECT * FROM studios ORDER BY created_at ASC`).all();
        return json({ studios: res.results || [] });
      }

      if (method === "POST" && subPath === "/admin/studios") {
        const body = (await request.json().catch(() => ({}))) as Record<string, any>;
        const name = String(body.name || "").trim().slice(0, 80);
        const slug = String(body.domainSlug || "")
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, "")
          .slice(0, 32);
        if (!name || !slug) return json({ error: "กรุณาระบุชื่อสตูดิโอและ Slug (a-z, 0-9)" }, 400);
        const id = `stu-${randomHex(4)}`;
        await env.DB.prepare(
          `INSERT INTO studios (id, name, credit_text, domain_slug, default_retention_days, theme_accent, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            id,
            name,
            String(body.creditText || name).trim().slice(0, 80),
            slug,
            Math.max(1, Math.min(3650, Number(body.defaultRetentionDays ?? 30))),
            /^#[0-9a-fA-F]{6}$/.test(String(body.themeAccent || "")) ? String(body.themeAccent) : "#9E7C44",
            nowIso()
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
