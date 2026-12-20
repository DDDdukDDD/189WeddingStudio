import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { EventProfile, PrintJobRecord } from "@backdrop/shared";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio189-"));
Object.assign(process.env, {
  DATA_DIR: dir,
  PUBLIC_BASE_URL: "https://photos.test",
  STUDIO_OWNER_PIN: "",
  R2_ENDPOINT: "",
  CLOUD_BRIDGE_URL: "",
});
const { initDb, getDb, getStudioSettings, createEvent, getEventTitle, updateStudioSettings, getActiveEvent, getTotalPrintedSheetsRaw } =
  await import("../src/db.ts");
const { initAuth, resolveAuthState, updateAuthConfig, attemptLogin } = await import("../src/auth.ts");
const { isTrustedOrigin } = await import("../src/origin.ts");
const { renderAlbum, renderPhoto } = await import("../src/guest-pages.ts");
initDb();
initAuth();
after(() => {
  getDb().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a device on the venue Wi-Fi has no access until it signs in", () => {
  assert.equal(resolveAuthState({}, "192.168.1.50").role, null);
  assert.equal(resolveAuthState({}, "::ffff:10.0.0.8").role, null);
  assert.equal(resolveAuthState({}, "127.0.0.1").role, "operator");
  assert.equal(resolveAuthState({ "x-forwarded-for": "1.2.3.4" }, "127.0.0.1").role, null);

  assert.equal(attemptLogin("sharing", "4321", {}, "192.168.1.50").ok, false);
  updateAuthConfig({ sharingPin: "4321" });
  const login = attemptLogin("sharing", "4321", {}, "192.168.1.50");
  assert.ok(login.ok);
  assert.equal(resolveAuthState({}, "192.168.1.50", login.token).role, "sharing");
});

test("only the studio's own pages may use this laptop's trust", () => {
  assert.equal(isTrustedOrigin("http://localhost:5173"), true);
  assert.equal(isTrustedOrigin("https://photos.test"), true);
  assert.equal(isTrustedOrigin(undefined), true);
  assert.equal(isTrustedOrigin("https://evil.example"), false);
  assert.equal(isTrustedOrigin("https://photos.test.evil.example"), false);
  assert.equal(isTrustedOrigin("null"), false);
});

test("a new setup gets its own camera password, and it stays the same", () => {
  const first = getStudioSettings().ftpPass;
  assert.match(first, /^\d{6}$/);
  assert.equal(getStudioSettings().ftpPass, first);
});

test("an earlier couple keeps its own name after the next event starts", () => {
  const old = getActiveEvent();
  const next = createEvent({ name: "Next couple" });
  updateStudioSettings({ activeEventId: next.id });
  updateStudioSettings({ branding: { ...getStudioSettings().branding, showCustomText: true, title: "NEXT" } });
  assert.equal(getEventTitle(next), "NEXT");
  assert.equal(getEventTitle(old), old.name);
});

test("guest pages link to their own album and escape names", () => {
  const event = { id: "evt-1", name: "<b>A</b>", dateText: "", studioCredit: "189", folders: [] } as unknown as EventProfile;
  const job = { uuid: "u1", stripFileUrl: "/s.jpg", guestUrl: "http://x/p/u1", folder: `"><script>` } as unknown as PrintJobRecord;
  const photo = renderPhoto(event, event.name, job, []);
  assert.match(photo, /href="\/album\/evt-1"/);
  assert.doesNotMatch(photo + renderAlbum(event, event.name, [job]), /<b>A|"><script>/);
});

test("only paper that went through a printer is counted, and the old figure does not jump", () => {
  const add = (id: string, status: string, copies: number) =>
    getDb()
      .prepare(
        `INSERT INTO print_jobs (id, uuid, photo_ids, copies, print_file, strip_file, guest_url, local_guest_url,
           print_status, upload_status, template_id, event_id, created_at)
         VALUES (?, ?, '[]', ?, '', '', '', '', ?, 'skipped', 't', 'e', '2026-01-01')`
      )
      .run(id, id, copies, status);
  add("a", "printed", 2);
  add("b", "mock_printed", 5);
  assert.equal(getTotalPrintedSheetsRaw(), 2);

  // A laptop from before the change showed 7 used; it must still show 7 after the upgrade.
  getDb().prepare("DELETE FROM settings WHERE key IN ('paperCountsRealPrints', 'sheetsBaseline')").run();
  getDb().close();
  initDb();
  assert.equal(getTotalPrintedSheetsRaw() - getStudioSettings().sheetsBaseline, 7);
});
