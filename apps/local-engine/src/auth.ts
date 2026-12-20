import crypto from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Request, Response, NextFunction, RequestHandler } from "express";
import type { AuthConfigUpdate, AuthRole, AuthStatus } from "@backdrop/shared";
import { getDb, getSetting, setSetting } from "./db.js";

interface StoredAuthConfig {
  requireLoginOnLan: boolean;
  operatorHash: string | null;
  coworkHash: string | null;
  sharingHash: string | null;
}

const DEFAULT_AUTH_CONFIG: StoredAuthConfig = {
  requireLoginOnLan: false,
  operatorHash: null,
  coworkHash: null,
  sharingHash: null,
};

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_FAILURES = 10;

const failedAttempts = new Map<string, number[]>();

function hashSecret(pin: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = crypto.scryptSync(pin, salt, 32).toString("hex");
  return `${salt}:${key}`;
}

function verifySecret(pin: string, stored: string | null): boolean {
  if (!stored) return false;
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(pin, salt, 32);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function sha256(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function loadAuthConfig(): StoredAuthConfig {
  const raw = getSetting<Partial<StoredAuthConfig>>("auth_config", {});
  return {
    requireLoginOnLan: Boolean(raw.requireLoginOnLan),
    operatorHash: raw.operatorHash || null,
    coworkHash: raw.coworkHash || null,
    sharingHash: raw.sharingHash || null,
  };
}

function saveAuthConfig(cfg: StoredAuthConfig): void {
  setSetting("auth_config", cfg);
}

export function initAuth(): void {
  const db = getDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      role TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
  `);
  pruneExpiredSessions();

  // Optional initial owner PIN via .env if not set yet in SQLite
  const envPin = (process.env.STUDIO_OWNER_PIN || "").trim();
  if (envPin) {
    const cfg = loadAuthConfig();
    if (!cfg.operatorHash) {
      cfg.operatorHash = hashSecret(envPin);
      saveAuthConfig(cfg);
      console.log("[Auth] Seeded Operator PIN from STUDIO_OWNER_PIN.");
    }
  }
}

export function pruneExpiredSessions(): void {
  const db = getDb();
  db.prepare(`DELETE FROM auth_sessions WHERE expires_at < ?`).run(Date.now());
}

export function countActiveSessions(): number {
  pruneExpiredSessions();
  const row = getDb()
    .prepare(`SELECT COUNT(*) as c FROM auth_sessions`)
    .get() as { c: number };
  return row.c;
}

export function createSession(role: AuthRole): { token: string; expiresAt: number } {
  const token = crypto.randomBytes(32).toString("hex");
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  getDb()
    .prepare(
      `INSERT INTO auth_sessions (token_hash, role, created_at, expires_at) VALUES (?, ?, ?, ?)`
    )
    .run(sha256(token), role, now, expiresAt);
  return { token, expiresAt };
}

export function revokeSession(token: string): void {
  if (!token) return;
  getDb().prepare(`DELETE FROM auth_sessions WHERE token_hash = ?`).run(sha256(token));
}

export function revokeAllSessions(keepToken?: string): void {
  if (keepToken) {
    getDb()
      .prepare(`DELETE FROM auth_sessions WHERE token_hash != ?`)
      .run(sha256(keepToken));
  } else {
    getDb().prepare(`DELETE FROM auth_sessions`).run();
  }
}

function getSessionRole(token: string): AuthRole | null {
  if (!token) return null;
  const row = getDb()
    .prepare(`SELECT role, expires_at FROM auth_sessions WHERE token_hash = ?`)
    .get(sha256(token)) as { role: string; expires_at: number } | undefined;
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    getDb().prepare(`DELETE FROM auth_sessions WHERE token_hash = ?`).run(sha256(token));
    return null;
  }
  if (row.role === "operator" || row.role === "cowork" || row.role === "sharing") {
    return row.role;
  }
  return null;
}

function normalizeIp(ip: string | undefined): string {
  if (!ip) return "";
  return ip.replace(/^::ffff:/, "").trim();
}

function isLoopbackIp(ip: string): boolean {
  return ip === "127.0.0.1" || ip === "::1" || ip === "localhost";
}

function isPrivateLanIp(ip: string): boolean {
  if (isLoopbackIp(ip)) return true;
  if (ip.startsWith("192.168.")) return true;
  if (ip.startsWith("10.")) return true;
  const m = ip.match(/^172\.(\d{1,2})\./);
  if (m) {
    const second = Number(m[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

export function hasProxyHeaders(headers: IncomingMessage["headers"]): boolean {
  return Boolean(
    headers["cf-connecting-ip"] ||
      headers["x-forwarded-for"] ||
      headers["x-real-ip"] ||
      headers["cf-ray"]
  );
}

export function extractRequestMeta(headers: IncomingMessage["headers"], remoteAddress?: string) {
  const ip = normalizeIp(remoteAddress);
  const proxied = hasProxyHeaders(headers);
  const isLocalHost = !proxied && isLoopbackIp(ip);
  const isPublicAccess = proxied || !isPrivateLanIp(ip);
  const clientKey = normalizeIp(
    String(headers["cf-connecting-ip"] || headers["x-forwarded-for"] || ip || "unknown")
      .split(",")[0]
  );
  return { ip, proxied, isLocalHost, isPublicAccess, clientKey };
}

export function extractBearerToken(headers: IncomingMessage["headers"]): string {
  const auth = headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

export function resolveAuthState(
  headers: IncomingMessage["headers"],
  remoteAddress?: string,
  explicitToken?: string
): {
  authRequired: boolean;
  authenticated: boolean;
  role: AuthRole | null;
  token: string;
  isPublicAccess: boolean;
  isLocalHost: boolean;
  cfg: StoredAuthConfig;
} {
  const cfg = loadAuthConfig();
  const meta = extractRequestMeta(headers, remoteAddress);
  const token = (explicitToken || extractBearerToken(headers)).trim();
  const sessionRole = getSessionRole(token);

  // Guests share the venue Wi-Fi, so every other device must sign in. Only this laptop is trusted,
  // unless the owner also asked for a PIN here.
  const authRequired =
    !meta.isLocalHost || (cfg.requireLoginOnLan && Boolean(cfg.operatorHash));

  if (sessionRole) {
    return {
      authRequired,
      authenticated: true,
      role: sessionRole,
      token,
      isPublicAccess: meta.isPublicAccess,
      isLocalHost: meta.isLocalHost,
      cfg,
    };
  }

  if (!authRequired) {
    return {
      authRequired: false,
      authenticated: true,
      role: "operator",
      token: "",
      isPublicAccess: meta.isPublicAccess,
      isLocalHost: meta.isLocalHost,
      cfg,
    };
  }

  return {
    authRequired: true,
    authenticated: false,
    role: null,
    token,
    isPublicAccess: meta.isPublicAccess,
    isLocalHost: meta.isLocalHost,
    cfg,
  };
}

export function buildAuthStatus(
  headers: IncomingMessage["headers"],
  remoteAddress?: string
): AuthStatus {
  const st = resolveAuthState(headers, remoteAddress);
  return {
    authRequired: st.authRequired,
    authenticated: st.authenticated,
    role: st.role,
    requireLoginOnLan: st.cfg.requireLoginOnLan,
    isPublicAccess: st.isPublicAccess,
    isLocalHost: st.isLocalHost,
    configured: {
      operator: Boolean(st.cfg.operatorHash),
      cowork: Boolean(st.cfg.coworkHash),
      sharing: Boolean(st.cfg.sharingHash),
    },
    activeSessions: countActiveSessions(),
  };
}

function isRateLimited(clientKey: string): boolean {
  const now = Date.now();
  const list = (failedAttempts.get(clientKey) || []).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS
  );
  failedAttempts.set(clientKey, list);
  return list.length >= RATE_LIMIT_MAX_FAILURES;
}

function recordFailure(clientKey: string): void {
  const now = Date.now();
  const list = (failedAttempts.get(clientKey) || []).filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS
  );
  list.push(now);
  failedAttempts.set(clientKey, list);
}

function clearFailures(clientKey: string): void {
  failedAttempts.delete(clientKey);
}

export function attemptLogin(
  roleInput: string,
  passcode: string,
  headers: IncomingMessage["headers"],
  remoteAddress?: string
):
  | { ok: true; token: string; role: AuthRole; expiresAt: number }
  | { ok: false; status: number; error: string } {
  const meta = extractRequestMeta(headers, remoteAddress);
  if (isRateLimited(meta.clientKey)) {
    return {
      ok: false,
      status: 429,
      error: "ลองรหัสผิดหลายครั้งเกินไป กรุณารอสัก 5 นาทีแล้วลองใหม่",
    };
  }

  const role: AuthRole | null =
    roleInput === "operator" || roleInput === "cowork" || roleInput === "sharing"
      ? roleInput
      : null;
  if (!role) {
    return { ok: false, status: 400, error: "ไม่พบสิทธิ์ผู้ใช้งานที่เลือก" };
  }

  const cfg = loadAuthConfig();
  const cleanCode = String(passcode || "").trim();
  const targetHash =
    role === "operator"
      ? cfg.operatorHash
      : role === "cowork"
      ? cfg.coworkHash
      : cfg.sharingHash;

  if (!targetHash) {
    return {
      ok: false,
      status: 403,
      error:
        role === "operator"
          ? "ยังไม่ได้ตั้งรหัส Operator — กรุณาเปิดจากเครื่องโน้ตบุ๊กหน้างานเพื่อตั้งรหัสใน Settings > ความปลอดภัยก่อนครับ"
          : `ยังไม่ได้ตั้งรหัสสำหรับโหมด ${role} — กรุณาตั้งใน Settings > ความปลอดภัย`,
    };
  }

  if (!cleanCode || !verifySecret(cleanCode, targetHash)) {
    recordFailure(meta.clientKey);
    return { ok: false, status: 401, error: "รหัสผ่านไม่ถูกต้อง กรุณาลองอีกครั้ง" };
  }

  clearFailures(meta.clientKey);
  const { token, expiresAt } = createSession(role);
  return { ok: true, token, role, expiresAt };
}

export function updateAuthConfig(
  patch: AuthConfigUpdate,
  currentToken?: string
): {
  status: {
    requireLoginOnLan: boolean;
    configured: { operator: boolean; cowork: boolean; sharing: boolean };
  };
  issuedToken?: string;
} {
  const cfg = loadAuthConfig();
  const validatePin = (v: string) => {
    if (v.length < 4) throw new Error("รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษรหรือตัวเลข");
    if (v.length > 64) throw new Error("รหัสผ่านต้องไม่เกิน 64 ตัวอักษร");
  };

  if (patch.operatorPin !== undefined) {
    if (patch.operatorPin === null || patch.operatorPin === "") {
      cfg.operatorHash = null;
    } else {
      const clean = String(patch.operatorPin).trim();
      validatePin(clean);
      cfg.operatorHash = hashSecret(clean);
    }
  }
  if (patch.coworkPin !== undefined) {
    if (patch.coworkPin === null || patch.coworkPin === "") {
      cfg.coworkHash = null;
    } else {
      const clean = String(patch.coworkPin).trim();
      validatePin(clean);
      cfg.coworkHash = hashSecret(clean);
    }
  }
  if (patch.sharingPin !== undefined) {
    if (patch.sharingPin === null || patch.sharingPin === "") {
      cfg.sharingHash = null;
    } else {
      const clean = String(patch.sharingPin).trim();
      validatePin(clean);
      cfg.sharingHash = hashSecret(clean);
    }
  }

  if (patch.requireLoginOnLan !== undefined) {
    if (patch.requireLoginOnLan && !cfg.operatorHash) {
      throw new Error("กรุณาตั้งรหัส Operator ก่อนเปิดใช้รหัสบนโน้ตบุ๊กเครื่องนี้");
    }
    cfg.requireLoginOnLan = Boolean(patch.requireLoginOnLan);
  } else if (!cfg.operatorHash) {
    cfg.requireLoginOnLan = false;
  }

  saveAuthConfig(cfg);

  // Ensure the owner saving config stays logged in seamlessly
  let issuedToken: string | undefined;
  if (cfg.requireLoginOnLan && cfg.operatorHash && !getSessionRole(currentToken || "")) {
    issuedToken = createSession("operator").token;
  }

  return {
    status: {
      requireLoginOnLan: cfg.requireLoginOnLan,
      configured: {
        operator: Boolean(cfg.operatorHash),
        cowork: Boolean(cfg.coworkHash),
        sharing: Boolean(cfg.sharingHash),
      },
    },
    issuedToken,
  };
}

export function getAuthRoleFromReq(req: Request): AuthRole | null {
  return (req as any).authRole || null;
}

export function requireRole(allowed: AuthRole[]): RequestHandler<any> {
  return (req: Request, res: Response, next: NextFunction) => {
    const st = resolveAuthState(req.headers, req.socket.remoteAddress);
    if (!st.authenticated || !st.role) {
      return res.status(401).json({
        error: "กรุณาเข้าสู่ระบบก่อนใช้งาน",
        authRequired: true,
      });
    }
    if (!allowed.includes(st.role)) {
      return res.status(403).json({
        error: "สิทธิ์ผู้ใช้งานไม่เพียงพอสำหรับคำสั่งนี้",
        role: st.role,
      });
    }
    (req as any).authRole = st.role;
    (req as any).authToken = st.token;
    next();
  };
}
