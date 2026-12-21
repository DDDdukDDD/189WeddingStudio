import assert from "node:assert/strict";
import { test } from "node:test";
import { parseEventDate } from "../src/lib/event-date.ts";
import { createCloud, JPEG, photoForm, stripForm } from "./cloud-env.ts";

async function twoCouples(opts = {}) {
  const cloud = createCloud(opts);
  const owner = await cloud.login("owner-pin");
  const a = (await owner("POST", "/events", { name: "Couple A" })).data.event;
  const b = (await owner("POST", "/events", { name: "Couple B" })).data.event;
  return { ...cloud, owner, a, b };
}

test("a guest photo always leads to its own couple, whichever event synced last", async () => {
  const { owner, call, open, a, b } = await twoCouples();
  const pa = (await owner("POST", `/events/${a.id}/strips`, stripForm())).data;
  await owner("POST", `/events/${b.id}/strips`, stripForm());

  assert.equal((await call("GET", `/public/photo/${pa.uuid}`)).data.eventId, a.id);
  assert.equal(JSON.parse(String(open.files.get(`meta/${pa.uuid}.json`)!.bytes)).eventId, a.id);
  assert.equal(open.files.has("albums/latest.json"), false);
});

test("originals and print files never reach the public bucket", async () => {
  const { owner, open, secret, call, a } = await twoCouples();
  await owner("POST", `/events/${a.id}/photos`, photoForm());
  await owner("POST", `/events/${a.id}/strips`, stripForm());
  const leaked = [...open.files.keys()].filter((k) => /^(private|prints)\//.test(k));
  assert.deepEqual(leaked, []);
  assert.equal(secret!.files.size, 3);

  const photo = (await owner("GET", `/events/${a.id}/photos`)).data.photos[0];
  const path = photo.url.replace("/api", "");
  assert.equal((await owner("GET", path)).status, 200);
  assert.equal((await call("GET", path)).status, 401);
});

test("files saved before the private bucket existed still open, and can be moved", async () => {
  const cloud = await twoCouples({ privateBucket: false });
  await cloud.owner("POST", `/events/${cloud.a.id}/photos`, photoForm());
  const { MemoryBucket } = await import("./cloud-env.ts");
  cloud.env.R2_PRIVATE = new MemoryBucket();
  const photo = (await cloud.owner("GET", `/events/${cloud.a.id}/photos`)).data.photos[0];
  const path = photo.url.replace("/api", "");
  assert.equal((await cloud.owner("GET", path)).status, 200);

  const moved = await cloud.owner("POST", "/admin/move-private");
  assert.equal(moved.data.moved, 2);
  assert.equal([...cloud.open.files.keys()].some((k) => k.startsWith("private/")), false);
  assert.equal((await cloud.owner("GET", path)).status, 200);
});

test("deleting an event removes every file, including the public album", async () => {
  const { owner, open, secret, call, a, b } = await twoCouples();
  const photo = (await owner("POST", `/events/${a.id}/photos`, photoForm())).data.photo;
  await owner("POST", `/events/${a.id}/cover`, { photoId: photo.id });
  const strip = (await owner("POST", `/events/${a.id}/strips`, stripForm())).data;
  assert.equal((await owner("DELETE", `/events/${a.id}`)).status, 200);
  assert.deepEqual([...open.files.keys()], [`albums/${b.id}.json`]);
  assert.equal(secret!.files.size, 0);
  assert.equal((await call("GET", `/public/photo/${strip.uuid}`)).data.known, false);
});

test("an expired event closes for guests and its files are removed without an owner", async () => {
  const { owner, call, open, secret, sqlite, a } = await twoCouples();
  await owner("POST", `/events/${a.id}/photos`, photoForm());
  const strip = (await owner("POST", `/events/${a.id}/strips`, stripForm())).data;
  sqlite.prepare(`UPDATE events SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?`).run(a.id);
  assert.equal((await owner("GET", "/admin/stats")).data.expiredEvents, 1);

  assert.equal((await call("GET", `/public/photo/${strip.uuid}`)).status, 410);
  assert.equal((await owner("GET", "/admin/stats")).data.expiredEvents, 0, "already emptied");
  assert.equal([...open.files.keys()].some((k) => k.includes(strip.uuid) || k.includes(a.id)), false);
  assert.equal(secret!.files.size, 0);
});

test("photos are kept after the wedding day, not after the day the event was created", async () => {
  const { owner } = await twoCouples();
  const inDays = (n: number) => new Date(Date.now() + n * 864e5);
  const day = (d: Date) => `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}`;
  const gap = (iso: string) => Math.round((Date.parse(iso) - Date.now()) / 864e5);
  const ev = (await owner("POST", "/events", { name: "C", dateText: day(inDays(60)), retentionDays: 7 })).data.event;
  assert.ok(Math.abs(gap(ev.expiresAt) - 67) <= 1);

  const later = (await owner("PATCH", `/events/${ev.id}`, { dateText: day(inDays(90)) })).data.event;
  assert.ok(Math.abs(gap(later.expiresAt) - 97) <= 1);
  const renamed = (await owner("PATCH", `/events/${ev.id}`, { name: "D" })).data.event;
  assert.equal(renamed.expiresAt, later.expiresAt);
});

test("event dates are read in both eras and common spellings", () => {
  const want = Date.UTC(2026, 11, 25, 17) - 1;
  for (const t of ["25.12.69", "25/12/2026", "25 . 12 . 2569", "2026-12-25", "25 ธันวาคม 2569", "24-25 ธ.ค. 69", "๒๕ ธันวาคม ๒๕๖๙", "December 25, 2026", "25th Dec 2026"])
    assert.equal(parseEventDate(t), want, t);
  for (const t of ["", "เร็ว ๆ นี้", "31.02.2026", "25 ธันวาคม"]) assert.equal(parseEventDate(t), null, t);
});

test("extending retention reopens an event", async () => {
  const { owner, sqlite, a } = await twoCouples();
  sqlite.prepare(`UPDATE events SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?`).run(a.id);
  await owner("GET", "/events");
  const ev = (await owner("PATCH", `/events/${a.id}`, { retentionDays: 90 })).data.event;
  assert.equal(ev.archivedAt, null);
  assert.ok(ev.expiresAt > new Date().toISOString());
});

test("a repeated photo code is refused and the first photo is untouched", async () => {
  const { owner, open, a } = await twoCouples();
  const uuid = "0a1b2c3d-4e5f";
  assert.equal((await owner("POST", `/events/${a.id}/strips`, stripForm({ uuid }))).status, 201);
  const other = new Uint8Array([...JPEG, 9, 9, 9]);
  assert.equal((await owner("POST", `/events/${a.id}/strips`, stripForm({ uuid }, other))).status, 409);
  assert.equal(open.files.get(`strips/${uuid}.jpg`)!.bytes.length, JPEG.length);
});

test("a failed upload leaves neither a record nor files behind", async () => {
  const { owner, open, secret, a } = await twoCouples();
  secret!.put = async () => {
    throw new Error("storage down");
  };
  assert.equal((await owner("POST", `/events/${a.id}/strips`, stripForm())).status, 500);
  assert.equal((await owner("GET", `/events/${a.id}/strips`)).data.total, 0);
  assert.equal([...open.files.keys()].some((k) => k.startsWith("strips/")), false);
});

test("every photo is reachable in events larger than one page", async () => {
  const { owner, sqlite, a } = await twoCouples();
  const add = sqlite.prepare(
    `INSERT INTO source_photos (id, event_id, folder, r2_key, thumb_key, created_at) VALUES (?, ?, 'Z', 'k', 't', ?)`
  );
  // Groups of 7 share a timestamp, as happens in burst uploads.
  for (let i = 0; i < 500; i++) add.run(`ph-${i}`, a.id, new Date(1e12 + Math.floor(i / 7)).toISOString());
  const seen = new Set<string>();
  let next: string | null = null;
  do {
    const page: any = (
      await owner("GET", `/events/${a.id}/photos${next ? `?before=${encodeURIComponent(next)}` : ""}`)
    ).data;
    assert.equal(page.total, 500);
    for (const p of page.photos) seen.add(p.id);
    next = page.next;
  } while (next);
  assert.equal(seen.size, 500);
});

test("a print job lost mid-print asks for a check and is never reprinted on its own", async () => {
  const { owner, bridge, sqlite, a } = await twoCouples();
  const job = (await owner("POST", `/events/${a.id}/strips`, stripForm({ printNow: "true" }))).data.printQueueId;
  assert.equal((await bridge("POST", `/bridge/queue/${job}/claim`, {})).status, 200);
  assert.equal((await bridge("POST", `/bridge/queue/${job}/claim`, {})).status, 409);
  sqlite.prepare(`UPDATE print_queue SET updated_at = '2020-01-01T00:00:00.000Z'`).run();

  assert.equal((await bridge("GET", "/bridge/queue")).data.jobs.length, 0);
  assert.equal((await owner("GET", "/print-queue")).data.jobs[0].status, "check");
  assert.equal((await owner("POST", `/print-queue/${job}/retry`)).status, 200);
  assert.equal((await bridge("GET", "/bridge/queue")).data.jobs.length, 1);
  assert.equal((await owner("POST", `/print-queue/${job}/cancel`)).status, 200);
  assert.equal((await bridge("GET", "/bridge/queue")).data.jobs.length, 0);
});

test("one studio cannot read or delete another studio's event", async () => {
  const { owner, sqlite, a } = await twoCouples();
  const photo = (await owner("POST", `/events/${a.id}/photos`, photoForm())).data.photo;
  sqlite.prepare(`UPDATE events SET studio_id = 'other' WHERE id = ?`).run(a.id);
  assert.equal((await owner("GET", `/events/${a.id}/photos`)).status, 404);
  assert.equal((await owner("GET", `/events/${a.id}/strips`)).status, 404);
  assert.equal((await owner("DELETE", `/photos/${photo.id}`)).status, 404);
});

test("the demo uses sample photos only, and reloading it drops cards borrowed from a real event", async () => {
  const { owner, open, sqlite } = await twoCouples();
  open.files.set("albums/evt-a4f16ebd.json", {
    bytes: Buffer.from(JSON.stringify({ items: [{ uuid: "real-photo" }] })),
  });
  open.files.set("strips/real.jpg", { bytes: Buffer.from(JPEG) });
  await owner("POST", "/admin/seed-demo");
  sqlite
    .prepare(
      `INSERT INTO strips (id, uuid, event_id, template_id, strip_r2_key, meta_r2_key, created_at) VALUES ('str-demo-x','real','evt-demo-nonmint','t','strips/real.jpg','meta/real.json','2026')`
    )
    .run();
  await owner("POST", "/admin/seed-demo");
  const album = JSON.parse(String(open.files.get("albums/evt-demo-nonmint.json")!.bytes));
  assert.deepEqual(album.items, []);
  assert.ok(open.files.has("strips/real.jpg"));
});

test("staff cannot create, delete or restyle events", async () => {
  const { login, a } = await twoCouples();
  const staff = await login("staff-pin");
  assert.equal((await staff("POST", "/events", { name: "x" })).status, 403);
  assert.equal((await staff("DELETE", `/events/${a.id}`)).status, 403);
  assert.equal((await staff("POST", `/events/${a.id}/cover`, { photoId: "x" })).status, 403);
});

test("an event starts whole; parts are added later and camera photos follow the chosen one", async () => {
  const { owner, bridge, login, a } = await twoCouples();
  assert.deepEqual(a.folders, []);
  const camera = async (folder = "") => {
    const fd = photoForm(folder);
    fd.append("eventId", a.id);
    assert.equal((await bridge("POST", "/bridge/photos", fd)).status, 200);
  };
  const list = async () => (await owner("GET", `/events/${a.id}/photos`)).data.photos;
  const where = async () => (await list()).map((p: any) => p.folder).sort();
  const part = (body: object, who = owner) => who("POST", `/events/${a.id}/sections`, body);

  await camera();
  assert.deepEqual(await where(), [""]);
  const staff = await login("staff-pin");
  const added = await part({ action: "add", name: "งานเย็น" }, staff);
  assert.deepEqual(added.data, { folders: ["งานเย็น"], activeFolder: "งานเย็น" });
  await camera();
  await camera("Backdrop"); // chosen on the laptop, not yet known here
  assert.deepEqual(await where(), ["", "Backdrop", "งานเย็น"]);
  const ev = (await owner("GET", "/events")).data.events.find((e: any) => e.id === a.id);
  assert.deepEqual([ev.folders, ev.activeFolder], [["งานเย็น", "Backdrop"], "งานเย็น"]);

  assert.equal((await part({ action: "add", name: "backdrop" })).status, 409);
  assert.equal((await part({ action: "rename", name: "งานเย็น", to: "ฉลอง" }, staff)).status, 403);
  const card = (await owner("POST", `/events/${a.id}/strips`, stripForm({ folder: "งานเย็น" }))).data;
  assert.ok(card.uuid);
  await part({ action: "rename", name: "งานเย็น", to: "ฉลอง" });
  assert.deepEqual(await where(), ["", "Backdrop", "ฉลอง"]);

  const ids = (await list()).map((p: any) => p.id);
  assert.equal((await staff("POST", `/events/${a.id}/photos/move`, { ids, folder: "ไม่มี" })).status, 404);
  assert.equal((await staff("POST", `/events/${a.id}/photos/move`, { ids, folder: "ฉลอง" })).data.moved, 3);
  await part({ action: "remove", name: "ฉลอง" });
  assert.deepEqual(await where(), ["", "", ""]);
  await owner("PATCH", `/events/${a.id}`, { name: "New name" });
  const after = (await owner("GET", "/events")).data.events.find((e: any) => e.id === a.id);
  assert.deepEqual([after.folders, after.activeFolder], [["Backdrop"], ""]);
});

test("renaming a part also renames it in the guests' album", async () => {
  const { owner, open, a, b } = await twoCouples();
  for (const e of [a, b]) {
    await owner("POST", `/events/${e.id}/sections`, { action: "add", name: "เช้า" });
    await owner("POST", `/events/${e.id}/strips`, stripForm({ folder: "เช้า" }));
  }
  await owner("POST", `/events/${a.id}/sections`, { action: "rename", name: "เช้า", to: "พิธีเช้า" });
  const album = (id: string) => JSON.parse(String(open.files.get(`albums/${id}.json`)!.bytes)).items[0].folder;
  assert.equal(album(a.id), "พิธีเช้า");
  assert.equal(album(b.id), "เช้า");
});

test("a camera photo sent twice is stored once, and never under another couple", async () => {
  const { owner, bridge, a, b } = await twoCouples();
  const send = (eventId: string) => {
    const fd = photoForm("");
    fd.append("eventId", eventId);
    fd.append("sourceId", "1B2C3D4E-5f60-4711-8899-aabbccddeeff");
    return bridge("POST", "/bridge/photos", fd);
  };
  assert.equal((await send(a.id)).status, 200);
  assert.equal((await send(a.id)).status, 200);
  assert.equal((await send(b.id)).status, 400);
  assert.equal((await owner("GET", `/events/${a.id}/photos`)).data.total, 1);
  assert.equal((await owner("GET", `/events/${b.id}/photos`)).data.total, 0);
});

test("photos can be searched by file name and read from the oldest, page by page", async () => {
  const { owner, sqlite, a } = await twoCouples();
  const add = sqlite.prepare(
    `INSERT INTO source_photos (id, event_id, r2_key, thumb_key, filename, created_at) VALUES (?, ?, 'k', 't', ?, ?)`
  );
  for (let i = 0; i < 300; i++)
    add.run(`ph-${String(i).padStart(3, "0")}`, a.id, `DSC_${i}%.JPG`, new Date(1e12 + Math.floor(i / 7)).toISOString());
  const get = async (q: string) => (await owner("GET", `/events/${a.id}/photos?${q}`)).data;
  assert.equal((await get("q=dsc_12%25")).total, 1);
  assert.equal((await get("q=_29")).total, 11);
  const ids: string[] = [];
  let next: string | null = null;
  do {
    const page: any = await get(`sort=old${next ? `&before=${encodeURIComponent(next)}` : ""}`);
    ids.push(...page.photos.map((p: any) => p.id));
    next = page.next;
  } while (next);
  assert.equal(ids.length, 300);
  assert.deepEqual(ids, [...ids].sort());
});

const albumItems = (open: any, id: string) => JSON.parse(String(open.files.get(`albums/${id}.json`)!.bytes)).items;
const publicPhotos = (open: any) => [...open.files.keys()].filter((k: string) => /^(strips|meta)\//.test(k));

test("photos reach the guest album by themselves only when the owner asks for it", async () => {
  const { owner, login, bridge, call, open, a } = await twoCouples();
  await owner("POST", `/events/${a.id}/photos`, photoForm());
  assert.equal(albumItems(open, a.id).length, 0);
  assert.deepEqual(publicPhotos(open), []);

  const staff = await login("staff-pin");
  assert.equal((await staff("PATCH", `/events/${a.id}`, { shareAll: true })).status, 403);
  assert.equal((await owner("PATCH", `/events/${a.id}`, { shareAll: true })).data.event.shareAll, true);
  // Photos taken before the switch follow, once each.
  assert.equal((await staff("POST", `/events/${a.id}/share`)).data.shared, 1);
  assert.equal((await staff("POST", `/events/${a.id}/share`)).data.shared, 0);

  await owner("POST", `/events/${a.id}/photos`, photoForm());
  const fd = photoForm("Backdrop");
  fd.append("eventId", a.id);
  await bridge("POST", "/bridge/photos", fd);
  const items = albumItems(open, a.id);
  assert.equal(items.length, 3);
  assert.equal(new Set(items.map((x: any) => x.uuid)).size, 3);
  for (const x of items) {
    assert.equal(x.thumb, true);
    assert.equal(open.files.has(`strips/${x.uuid}.jpg`) && open.files.has(`strips/${x.uuid}_t.jpg`), true);
    assert.equal((await call("GET", `/public/photo/${x.uuid}`)).data.eventId, a.id);
  }
  // Adding a part of the day keeps the choice; the originals stay private.
  await owner("POST", `/events/${a.id}/sections`, { action: "add", name: "งานเย็น" });
  assert.equal((await owner("GET", "/events")).data.events.find((e: any) => e.id === a.id).shareAll, true);
  assert.equal([...open.files.keys()].some((k) => k.startsWith("private/")), false);

  await owner("PATCH", `/events/${a.id}`, { shareAll: false });
  await owner("POST", `/events/${a.id}/photos`, photoForm());
  assert.equal(albumItems(open, a.id).length, 3);
});

test("a hidden photo leaves the album and its link, and can come back", async () => {
  const { owner, login, call, open, a } = await twoCouples();
  await owner("PATCH", `/events/${a.id}`, { shareAll: true });
  const photo = (await owner("POST", `/events/${a.id}/photos`, photoForm())).data.photo;
  const uuid = albumItems(open, a.id)[0].uuid;
  const state = async () => (await owner("GET", `/events/${a.id}/photos`)).data.photos[0].share;
  assert.equal(await state(), "shown");

  const staff = await login("staff-pin");
  assert.equal((await call("POST", `/photos/${photo.id}/share`, { on: false })).status, 401);
  assert.equal((await staff("POST", `/photos/${photo.id}/share`, { on: false })).status, 200);
  assert.equal(await state(), "hidden");
  assert.deepEqual(publicPhotos(open), []);
  assert.equal(albumItems(open, a.id).length, 0);
  assert.equal((await call("GET", `/public/photo/${uuid}`)).status, 410);
  // Sending the rest of the photos again does not undo it.
  await staff("POST", `/events/${a.id}/share`);
  assert.equal(await state(), "hidden");

  await staff("POST", `/photos/${photo.id}/share`, { on: true });
  assert.equal(await state(), "shown");
  assert.equal(albumItems(open, a.id)[0].uuid, uuid);
  assert.equal(publicPhotos(open).length, 3);

  await owner("POST", `/events/${a.id}/sections`, { action: "add", name: "งานเย็น" });
  await owner("POST", `/events/${a.id}/photos/move`, { ids: [photo.id], folder: "งานเย็น" });
  assert.equal(albumItems(open, a.id)[0].folder, "งานเย็น");

  await owner("DELETE", `/photos/${photo.id}`);
  assert.deepEqual(publicPhotos(open), []);
  assert.equal(albumItems(open, a.id).length, 0);
  assert.equal((await call("GET", `/public/photo/${uuid}`)).status, 410);
});

test("deleting or expiring an event also removes the photos guests saw", async () => {
  for (const how of ["delete", "expire"]) {
    const { owner, open, secret, sqlite, a, b } = await twoCouples();
    await owner("PATCH", `/events/${a.id}`, { shareAll: true });
    for (let i = 0; i < 2; i++) await owner("POST", `/events/${a.id}/photos`, photoForm());
    // One copy was cut off half way.
    sqlite.exec("UPDATE strips SET deleted_at = 'pending' WHERE rowid = 1");
    if (how === "delete") await owner("DELETE", `/events/${a.id}`);
    else {
      sqlite.prepare("UPDATE events SET expires_at = '2020-01-01' WHERE id = ?").run(a.id);
      await owner("GET", "/events");
    }
    assert.deepEqual([...open.files.keys()], [`albums/${b.id}.json`], how);
    assert.equal(secret!.files.size, 0, how);
  }
});

test("more photos than fit in one go are all shared", async () => {
  const { owner, open, a } = await twoCouples();
  for (let i = 0; i < 27; i++) await owner("POST", `/events/${a.id}/photos`, photoForm());
  await owner("PATCH", `/events/${a.id}`, { shareAll: true });
  let next: string | null = null;
  let calls = 0;
  do {
    next = (await owner("POST", `/events/${a.id}/share${next ? `?after=${encodeURIComponent(next)}` : ""}`)).data.next;
    calls++;
  } while (next && calls < 9);
  assert.equal(calls, 3);
  assert.equal(albumItems(open, a.id).length, 27);
});
