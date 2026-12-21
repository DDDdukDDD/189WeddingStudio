import { useEffect, useMemo, useState } from "react";
import { Home } from "./Home";
import { accentStyle, isPast, thaiDate, type EventLook } from "./lib/guest";
import { markWide } from "./lib/wide";
import { pack, zip, type Packed } from "./lib/zip";

export interface Album extends EventLook {
  id: string;
  coverUrl?: string | null;
  folders?: string[];
  items: Array<{ uuid: string; stripUrl: string; folder?: string; thumb?: boolean }>;
}

/** Photos straight from the camera have a small copy, so a wall of hundreds opens quickly. */
const smallUrl = (x: Album["items"][number]) => (x.thumb ? x.stripUrl.replace(/\.jpg$/, "_t.jpg") : x.stripUrl);

export const albumUrl = (r2: string, eventId: string) =>
  `${r2}/albums/${encodeURIComponent(eventId)}.json?t=${Math.floor(Date.now() / 30000)}`;

export function CloudAlbum({ r2PublicUrl, eventId }: { r2PublicUrl: string; eventId: string }) {
  const [album, setAlbum] = useState<Album | null | undefined>(undefined);
  const [zone, setZone] = useState("");
  const [saving, setSaving] = useState("");

  useEffect(() => {
    let gone = false;
    const load = () =>
      fetch(albumUrl(r2PublicUrl, eventId))
        .then((r) => (r.ok ? r.json() : null))
        .then((a) => !gone && setAlbum(a))
        .catch(() => !gone && setAlbum((old) => old ?? null));
    void load();
    // Keep the wall growing while the party is still on.
    const timer = window.setInterval(() => document.visibilityState === "visible" && void load(), 30_000);
    return () => {
      gone = true;
      window.clearInterval(timer);
    };
  }, [r2PublicUrl, eventId]);

  useEffect(() => {
    if (album?.title) document.title = album.title;
  }, [album?.title]);

  // Parts of the day in the order they happened, each with its own photos; the rest comes last.
  const parts = useMemo(() => {
    const items = album?.items || [];
    const names = new Set([...(album?.folders || []), ...items.map((x) => x.folder || "")]);
    names.delete("");
    return [...names, ""]
      .map((name) => ({ name, items: items.filter((x) => (x.folder || "") === name) }))
      .filter((p) => p.items.length);
  }, [album]);

  if (album === undefined) return <main className="page message mute">กำลังเปิดอัลบั้ม</main>;
  if (!album) return <Home title="ไม่พบอัลบั้มนี้" note="ลิงก์อาจไม่ครบ หรือครบกำหนดเก็บรูปแล้ว ลองเปิดจากรหัสใต้รูป" />;
  if (isPast(album.expiresAt)) {
    return <Home title="อัลบั้มนี้ปิดแล้ว" note="ครบกำหนดเก็บรูปของงานนี้ กรุณาติดต่อทีมช่างภาพ" />;
  }

  const split = parts.length > 1;
  const one = zone ? parts.filter((p) => p.name === zone) : [];
  const shown = one.length ? one : parts;
  const line = `https://line.me/R/msg/text/?${encodeURIComponent(
    `รูปจากงาน ${album.title || ""} ${window.location.origin}/album/${album.id}?openExternalBrowser=1`
  )}`;
  const onComputer = window.matchMedia("(pointer: fine)").matches;

  const saveAll = async () => {
    const list = album.items;
    const files: Packed[] = [];
    for (let i = 0; i < list.length; i += 6) {
      setSaving(`กำลังเตรียม ${Math.min(i + 6, list.length)} จาก ${list.length}`);
      await Promise.all(
        list.slice(i, i + 6).map(async (x, k) => {
          const r = await fetch(`${x.stripUrl}?save=1`).catch(() => null);
          const bytes = r?.ok ? await r.arrayBuffer().catch(() => null) : null;
          // Numbered from the first card of the day.
          const n = String(list.length - i - k).padStart(4, "0");
          if (bytes) files.push(pack(`${n}_${x.uuid}.jpg`, new Uint8Array(bytes)));
        })
      );
    }
    if (!files.length) return setSaving("โหลดไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง");
    const url = URL.createObjectURL(zip(files.sort((a, b) => a.name.localeCompare(b.name))));
    const a = document.createElement("a");
    a.href = url;
    a.download = `189_album_${album.id}.zip`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    const missed = list.length - files.length;
    setSaving(missed ? `ขาดไป ${missed} ภาพ ลองอีกครั้ง` : "บันทึกลงเครื่องแล้ว");
  };

  return (
    <div className="page album" style={accentStyle(album.themeAccent)}>
      <header className={album.coverUrl ? "cover" : "cover plain"}>
        {album.coverUrl && <img src={album.coverUrl} alt="" />}
        <div>
          {album.logoUrl && <img className="logo" src={album.logoUrl} alt={album.studioCredit || ""} />}
          <h1>{album.title}</h1>
          <div>{[album.dateText, album.items.length ? `${album.items.length.toLocaleString("th-TH")} ภาพ` : ""].filter(Boolean).join(" · ")}</div>
        </div>
      </header>
      {split && (
        <nav className="opts" aria-label="ช่วงของงาน">
          {["", ...parts.map((p) => p.name).filter(Boolean)].map((z) => (
            <button key={z} aria-pressed={zone === z} onClick={() => setZone(z)}>{z || "ทั้งหมด"}</button>
          ))}
        </nav>
      )}
      {shown.length ? (
        <main>
          {shown.map((p) => (
            <section key={p.name} aria-label={p.name || undefined}>
              {split && (
                <h2>
                  {p.name || "รูปอื่นในงาน"} <span>{p.items.length.toLocaleString("th-TH")} ภาพ</span>
                </h2>
              )}
              <div className="wallgrid">
                {p.items.map((x) => (
                  <a key={x.uuid} href={`/p/${x.uuid}?from=album`}>
                    <img src={smallUrl(x)} onLoad={x.thumb ? undefined : markWide} loading="lazy" decoding="async" alt={`ภาพ ${x.uuid.slice(0, 8)}${x.folder ? ` ช่วง${x.folder}` : ""}`} />
                  </a>
                ))}
              </div>
            </section>
          ))}
        </main>
      ) : (
        <main className="message mute" style={{ minHeight: "40dvh" }}>ภาพแรกกำลังจะมา</main>
      )}
      <footer className="mute">
        {album.items.length > 0 && (
          <>
            <div className="links">
              <a className="txt" href={line}>ส่งอัลบั้มเข้า LINE</a>
              {onComputer && (
                <button className="txt" disabled={saving.startsWith("กำลัง")} onClick={() => void saveAll()}>
                  โหลดทุกภาพ (.zip)
                </button>
              )}
            </div>
            <p className="small" role="status">
              {saving || (onComputer ? "" : "อยากเก็บทุกภาพ เปิดลิงก์นี้บนคอมพิวเตอร์")}
            </p>
          </>
        )}
        <p className="small">
          {album.studioCredit || "189 Wedding Studio"}
          {album.expiresAt ? ` · เก็บรูปถึง ${thaiDate(album.expiresAt)}` : ""}
        </p>
      </footer>
    </div>
  );
}
