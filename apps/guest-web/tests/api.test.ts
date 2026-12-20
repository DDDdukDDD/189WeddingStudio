import assert from "node:assert/strict";
import { test } from "node:test";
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

  assert.equal((await call("GET", `/public/photo/${strip.uuid}`)).status, 410);
  assert.equal([...open.files.keys()].some((k) => k.includes(strip.uuid) || k.includes(a.id)), false);
  assert.equal(secret!.files.size, 0);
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
