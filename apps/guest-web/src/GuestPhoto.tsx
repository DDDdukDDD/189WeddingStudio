import { useEffect, useRef, useState } from "react";
import { Home } from "./Home";
import { albumUrl, type Album } from "./CloudAlbum";
import { accentStyle, loadPhotoLook, thaiDate, type EventLook } from "./lib/guest";

const RETRIES = 12;

export function GuestPhoto({ r2PublicUrl, uuid }: { r2PublicUrl: string; uuid: string }) {
  const [look, setLook] = useState<EventLook | "closed" | null>(null);
  const [tries, setTries] = useState(0);
  const [img, setImg] = useState<"loading" | "waiting" | "ready" | "missing">("loading");
  const [file, setFile] = useState<File | "failed" | null>(null);
  const [note, setNote] = useState("");
  const timer = useRef(0);
  // Someone browsing the album can walk through it; someone who scanned a card sees their own photo.
  const browsing = new URLSearchParams(window.location.search).get("from") === "album";
  const [album, setAlbum] = useState<Album | null>(null);
  const eventId = look && look !== "closed" ? look.eventId : undefined;
  useEffect(() => {
    if (!browsing || !eventId) return;
    fetch(albumUrl(r2PublicUrl, eventId))
      .then((r) => (r.ok ? r.json() : null))
      .then(setAlbum)
      .catch(() => {});
  }, [browsing, eventId, r2PublicUrl]);

  const base = `${r2PublicUrl}/strips/${encodeURIComponent(uuid)}.jpg`;
  const src = tries ? `${base}?r=${tries}` : base;

  useEffect(() => {
    void loadPhotoLook(r2PublicUrl, uuid).then(setLook);
    return () => window.clearTimeout(timer.current);
  }, [r2PublicUrl, uuid]);

  useEffect(() => {
    if (look && look !== "closed" && look.title) document.title = look.title;
  }, [look]);

  // Have the file in hand before the guest taps: Safari only opens the share sheet straight from a tap.
  useEffect(() => {
    if (img !== "ready") return;
    let gone = false;
    fetch(`${base}?save=1`)
      .then((r) => (r.ok ? r.blob() : Promise.reject()))
      .then((b) => !gone && setFile(new File([b], `189_${uuid}.jpg`, { type: "image/jpeg" })))
      .catch(() => !gone && setFile("failed"));
    return () => {
      gone = true;
    };
  }, [img, base, uuid]);

  if (look === "closed") {
    return <Home title="รูปนี้ปิดแล้ว" note="ครบกำหนดเก็บรูปของงานนี้ กรุณาติดต่อทีมช่างภาพ" />;
  }

  const onImgError = () => {
    if (tries >= RETRIES) return setImg("missing");
    setImg("waiting");
    timer.current = window.setTimeout(() => setTries((t) => t + 1), 2500);
  };

  const save = async () => {
    const hold = "แตะค้างที่รูป แล้วเลือก “บันทึกรูปภาพ”";
    if (!(file instanceof File)) return setNote(hold);
    const onPhone = window.matchMedia("(pointer: coarse)").matches;
    if (onPhone && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
      } catch (err) {
        // Closing the share sheet is a choice, not an error.
        if ((err as DOMException)?.name !== "AbortError") setNote(hold);
      }
      return;
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setNote(onPhone ? `ถ้ารูปยังไม่ลงเครื่อง ${hold}` : "บันทึกลงเครื่องแล้ว");
  };

  const at = album ? album.items.findIndex((x) => x.uuid === uuid) : -1;
  const turn = (to: number, label: string) =>
    album?.items[to] ? (
      <a className="txt" href={`/p/${album.items[to].uuid}?from=album`}>{label}</a>
    ) : (
      <span />
    );

  const title = look?.title || "รูปของคุณ";
  const line = `https://line.me/R/msg/text/?${encodeURIComponent(
    `${look?.title ? `${look.title} ` : ""}ภาพที่ระลึกของคุณ: ${window.location.origin}/p/${uuid}?openExternalBrowser=1`
  )}`;

  return (
    <main className="page photo" style={accentStyle(look?.themeAccent)}>
      <header>
        {look?.logoUrl && <img src={look.logoUrl} alt={look.studioCredit || ""} />}
        <h1>{title}</h1>
        {look?.dateText && <div className="mute">{look.dateText}</div>}
      </header>
      <figure>
        {img === "missing" ? (
          <div>
            <p>ยังไม่พบรูปนี้</p>
            <button className="txt" onClick={() => { setImg("loading"); setTries((t) => t + 1); }}>ลองอีกครั้ง</button>
          </div>
        ) : (
          <>
            {img === "waiting" && <p className="mute" role="status">รูปกำลังเดินทางมาจากหน้างาน หน้านี้จะแสดงให้เอง</p>}
            <img src={src} hidden={img !== "ready"} alt={`รูปของคุณจากงาน ${title}`} onLoad={() => setImg("ready")} onError={onImgError} />
          </>
        )}
      </figure>
      <section className="act">
        {at >= 0 && (
          <nav className="turn" aria-label="รูปอื่นในอัลบั้ม">
            {turn(at - 1, "‹ ก่อนหน้า")}
            <span className="mute">{at + 1} จาก {album!.items.length}</span>
            {turn(at + 1, "ถัดไป ›")}
          </nav>
        )}
        <button className="go" onClick={save} disabled={img !== "ready" || file === null}>
          {img === "ready" && file === null ? "กำลังเตรียมรูป" : "บันทึกรูป"}
        </button>
        <div className="links">
          <a className="txt" href={line}>ส่งเข้า LINE</a>
          {look?.eventId && <a className="txt" href={`/album/${look.eventId}`}>{browsing ? "กลับอัลบั้ม" : "ดูรูปทั้งงาน"}</a>}
        </div>
        <p className="small mute" role="status">
          {note || (look?.expiresAt ? `เก็บรูปไว้ให้ถึง ${thaiDate(look.expiresAt)}` : `รหัสรูป ${uuid}`)}
        </p>
        {look?.pdpaEnabled && <p className="small mute">ภาพนี้เก็บไว้ให้แขกในงานเท่านั้น ตาม PDPA</p>}
      </section>
    </main>
  );
}
