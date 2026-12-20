import { useEffect, useMemo, useState } from "react";
import { Home } from "./Home";
import { accentStyle, isPast, thaiDate, type EventLook } from "./lib/guest";

interface Album extends EventLook {
  id: string;
  coverUrl?: string | null;
  items: Array<{ uuid: string; stripUrl: string; folder?: string }>;
}

export function CloudAlbum({ r2PublicUrl, eventId }: { r2PublicUrl: string; eventId: string }) {
  const [album, setAlbum] = useState<Album | null | undefined>(undefined);
  const [zone, setZone] = useState("");

  useEffect(() => {
    let gone = false;
    const load = () =>
      fetch(`${r2PublicUrl}/albums/${encodeURIComponent(eventId)}.json?t=${Math.floor(Date.now() / 30000)}`)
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

  const zones = useMemo(
    () => Array.from(new Set((album?.items || []).map((x) => x.folder || "").filter(Boolean))),
    [album]
  );

  if (album === undefined) return <main className="page message mute">กำลังเปิดอัลบั้ม</main>;
  if (!album) return <Home title="ไม่พบอัลบั้มนี้" note="ลิงก์อาจไม่ครบ หรือครบกำหนดเก็บรูปแล้ว ลองเปิดจากรหัสใต้รูป" />;
  if (isPast(album.expiresAt)) {
    return <Home title="อัลบั้มนี้ปิดแล้ว" note="ครบกำหนดเก็บรูปของงานนี้ กรุณาติดต่อทีมช่างภาพ" />;
  }

  const items = zone ? album.items.filter((x) => x.folder === zone) : album.items;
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
      {zones.length > 1 && (
        <nav className="opts" aria-label="ช่วงของงาน">
          {["", ...zones].map((z) => (
            <button key={z} aria-pressed={zone === z} onClick={() => setZone(z)}>{z || "ทั้งหมด"}</button>
          ))}
        </nav>
      )}
      {items.length ? (
        <main className="wallgrid">
          {items.map((x) => (
            <a key={x.uuid} href={`/p/${x.uuid}`}>
              <img src={x.stripUrl} loading="lazy" decoding="async" alt={`ภาพ ${x.uuid.slice(0, 8)}${x.folder ? ` ช่วง${x.folder}` : ""}`} />
            </a>
          ))}
        </main>
      ) : (
        <main className="message mute" style={{ minHeight: "40dvh" }}>ภาพแรกกำลังจะมา</main>
      )}
      <footer className="small mute">
        {album.studioCredit || "189 Wedding Studio"}
        {album.expiresAt ? ` · เก็บรูปถึง ${thaiDate(album.expiresAt)}` : ""}
      </footer>
    </div>
  );
}
