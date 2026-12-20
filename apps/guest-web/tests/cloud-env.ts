// In-memory stand-ins for Cloudflare D1 and R2, so the real API code runs without a Cloudflare account.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { onRequest } from "../functions/api/[[path]].ts";

export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(60).fill(1)]);

export class MemoryBucket {
  files = new Map<string, { bytes: Buffer; meta?: any }>();
  async get(key: string) {
    const f = this.files.get(key);
    if (!f) return null;
    return {
      body: new Blob([new Uint8Array(f.bytes)]).stream() as ReadableStream,
      httpMetadata: f.meta,
      size: f.bytes.length,
      arrayBuffer: async () => new Uint8Array(f.bytes).buffer as ArrayBuffer,
    };
  }
  async head(key: string) {
    return this.files.has(key) ? {} : null;
  }
  async put(key: string, value: any, opts?: any) {
    const bytes = typeof value === "string" ? Buffer.from(value) : Buffer.from(new Uint8Array(value));
    this.files.set(key, { bytes, meta: opts?.httpMetadata });
  }
  async delete(keys: string | string[]) {
    for (const k of [keys].flat()) this.files.delete(k);
  }
}

export function createCloud(opts: { privateBucket?: boolean } = {}) {
  const sqlite = new Database(":memory:");
  sqlite.exec(fs.readFileSync(fileURLToPath(new URL("../schema.sql", import.meta.url)), "utf8"));
  const statement = (sql: string, args: any[] = []): any => ({
    bind: (...next: any[]) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => ({ meta: { changes: sqlite.prepare(sql).run(...args).changes } }),
  });
  const open = new MemoryBucket();
  const secret = opts.privateBucket === false ? undefined : new MemoryBucket();
  const env: any = {
    DB: { prepare: (sql: string) => statement(sql) },
    R2: open,
    R2_PRIVATE: secret,
    OWNER_PIN: "owner-pin",
    STAFF_PIN: "staff-pin",
    BRIDGE_KEY: "bridge-key-for-tests",
    R2_PUBLIC_URL: "https://files.test",
  };

  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const isForm = body instanceof FormData;
    const url = new URL(`https://site.test/api${path}`);
    const res = await onRequest({
      request: new Request(url, {
        method,
        headers: body && !isForm ? { "content-type": "application/json", ...headers } : headers,
        body: body ? (isForm ? (body as FormData) : JSON.stringify(body)) : undefined,
      }),
      env,
      params: { path: url.pathname.slice("/api/".length).split("/") },
    });
    const text = await res.text();
    let data: any = text;
    try {
      data = JSON.parse(text);
    } catch {}
    return { status: res.status, data, cookie: res.headers.get("set-cookie") || "" };
  }

  async function login(pin: string) {
    const cookie = (await call("POST", "/auth/login", { pin })).cookie.split(";")[0];
    return (method: string, path: string, body?: unknown) => call(method, path, body, { cookie });
  }

  const bridge = (method: string, path: string, body?: unknown) =>
    call(method, path, body, { "x-bridge-key": env.BRIDGE_KEY });

  return { sqlite, open, secret, env, call, login, bridge };
}

export function photoForm(folder = "Backdrop") {
  const fd = new FormData();
  fd.append("file", new File([JPEG], "a.jpg", { type: "image/jpeg" }));
  fd.append("thumb", new File([JPEG], "t.jpg", { type: "image/jpeg" }));
  fd.append("folder", folder);
  return fd;
}

export function stripForm(extra: Record<string, string> = {}, bytes = JPEG) {
  const fd = new FormData();
  fd.append("strip", new File([bytes], "s.jpg", { type: "image/jpeg" }));
  fd.append("print", new File([bytes], "p.jpg", { type: "image/jpeg" }));
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  return fd;
}
