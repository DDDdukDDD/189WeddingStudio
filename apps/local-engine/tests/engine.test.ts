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
const { getSyncProgress, markRelay, nextRelay, queueRelay, retryFailedRelays, changeSections, insertRawPhoto, listRawPhotos, movePhotos, initDb, getDb, getStudioSettings, createEvent, getEventTitle, updateStudioSettings, getActiveEvent, getTotalPrintedSheetsRaw } =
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

test("parts of the day are optional, and renaming or removing one keeps its photos", () => {
  const ev = createEvent({ name: "Evening only" });
  updateStudioSettings({ activeEventId: ev.id });
  assert.deepEqual([ev.folders, ev.activeFolder], [[], ""]);
  const shoot = (id: string) =>
    insertRawPhoto({ id, filename: `${id}.jpg`, filePath: `/${id}.jpg`, thumbFile: "t", capturedAt: new Date().toISOString() });
  const where = () => listRawPhotos(10, true, ev.id).map((p) => p.folder).sort();

  shoot("s1");
  changeSections(ev.id, { action: "add", name: "งานเย็น" });
  shoot("s2");
  assert.deepEqual(where(), ["", "งานเย็น"]);
  assert.throws(() => changeSections(ev.id, { action: "add", name: "งานเย็น" }));
  assert.throws(() => movePhotos(ev.id, ["s1"], "ไม่มี"));
  assert.equal(movePhotos(ev.id, ["s1"], "งานเย็น"), 1);
  assert.equal(changeSections(ev.id, { action: "rename", name: "งานเย็น", to: "ฉลอง" })!.activeFolder, "ฉลอง");
  assert.deepEqual(where(), ["ฉลอง", "ฉลอง"]);
  assert.deepEqual(changeSections(ev.id, { action: "remove", name: "ฉลอง" })!.folders, []);
  assert.deepEqual(where(), ["", ""]);
});

test("camera photos wait for the website in order, and keep the couple they were taken for", () => {
  const ev = createEvent({ name: "Relay" });
  updateStudioSettings({ activeEventId: ev.id });
  for (const id of ["r1", "r2"]) {
    insertRawPhoto({ id, filename: id, filePath: `/${id}`, thumbFile: "t", capturedAt: `2026-01-01T00:00:0${id[1]}Z` });
    queueRelay(id, "cloud-a");
  }
  assert.equal(nextRelay()?.id, "r1");
  markRelay("r1", "sent");
  markRelay("r2", "failed");
  assert.equal(nextRelay(), undefined);
  const { relayed, relayTotal, relayFailed } = getSyncProgress(ev.id);
  assert.deepEqual([relayed, relayTotal, relayFailed], [1, 2, 1]);
  assert.equal(retryFailedRelays(), 1);
  assert.equal(nextRelay()?.relay_to, "cloud-a");
});
