import QRCode from "qrcode";
import { useEffect, useState } from "react";
import type { StudioEvent } from "./api";
import { Dialog } from "./Dialog";

const W = 1240;
const H = 1748;

/** One A5 sign for the whole event: guests scan it once and see every photo in the album. */
async function drawSign(event: StudioEvent, link: string): Promise<HTMLCanvasElement> {
  const title = event.title || event.name;
  const serif = '"Cormorant Garamond", "Noto Serif Thai", Georgia, serif';
  const sans = '"IBM Plex Sans Thai", Tahoma, sans-serif';
  const words = `${title}${event.dateText}สแกนเพื่อรับรูปของคุณเปิดกล้องมือถือ แล้วส่องที่ QR`;
  // Canvas does not trigger font loading.
  await Promise.all(
    ['500 40px "Cormorant Garamond"', '500 40px "Noto Serif Thai"', '400 40px "IBM Plex Sans Thai"', '500 40px "IBM Plex Sans Thai"'].map((f) =>
      document.fonts?.load(f, words).catch(() => [])
    )
  );
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fffdf8";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = event.themeAccent;
  ctx.lineWidth = 3;
  ctx.strokeRect(48, 48, W - 96, H - 96);

  ctx.textAlign = "center";
  const line = (text: string, y: number, size: number, font: string, color: string) => {
    ctx.fillStyle = color;
    ctx.font = `${font === serif ? 500 : 400} ${size}px ${font}`;
    const fit = Math.min(1, (W - 220) / Math.max(1, ctx.measureText(text).width));
    if (fit < 1) ctx.font = `${font === serif ? 500 : 400} ${Math.floor(size * fit)}px ${font}`;
    ctx.fillText(text, W / 2, y);
  };
  line(title, 260, 118, serif, "#1a1917");
  line(event.dateText, 345, 42, sans, "#5b554c");

  const qr = document.createElement("canvas");
  await QRCode.toCanvas(qr, link, { width: 820, margin: 2, errorCorrectionLevel: "M", color: { dark: "#141414", light: "#ffffff" } });
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qr, (W - 820) / 2, 440, 820, 820);

  line("สแกนเพื่อรับรูปของคุณ", 1385, 72, sans, "#1a1917");
  line("เปิดกล้องมือถือ แล้วส่องที่ QR", 1470, 42, sans, "#5b554c");
  line(event.studioCredit, 1610, 34, sans, "#5b554c");
  return canvas;
}

export function EventSign({ event, onClose }: { event: StudioEvent; onClose: () => void }) {
  const link = `${window.location.origin}/album/${event.id}`;
  const [image, setImage] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    let gone = false;
    drawSign(event, `${link}?openExternalBrowser=1`)
      .then((c) => !gone && setImage(c.toDataURL("image/png")))
      .catch(() => !gone && setNote("สร้างป้ายไม่สำเร็จ ลองปิดแล้วเปิดใหม่"));
    return () => {
      gone = true;
    };
  }, [event, link]);

  const print = () => {
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0";
    frame.srcdoc = `<style>@page{size:A5;margin:0}body{margin:0}img{display:block;width:100vw;height:100vh;object-fit:contain}</style><img src="${image}">`;
    frame.onload = () => {
      frame.contentWindow!.onafterprint = () => frame.remove();
      frame.contentWindow!.focus();
      frame.contentWindow!.print();
    };
    document.body.append(frame);
  };

  return (
    <Dialog title="QR เดียวทั้งงาน" onClose={onClose}>
      <div className="sign">
        {image ? <img src={image} alt={`ป้าย QR อัลบั้มของ ${event.name}`} /> : <span />}
        <div className="stack">
          <p>
            {event.shareAll
              ? "ตั้งป้ายนี้ไว้ที่โต๊ะ แขกสแกนครั้งเดียว เห็นทุกรูปที่ถ่าย รูปใหม่ขึ้นในอัลบั้มเองภายในราวหนึ่งนาที"
              : "ตอนนี้แขกที่สแกนจะเห็นเฉพาะรูปที่กดสร้าง QR แล้ว อยากให้เห็นทุกรูปที่ถ่าย ให้เจ้าของแก้งานนี้ แล้วเลือก “ทุกรูปที่ถ่าย”"}
          </p>
          <a className="go" href={image || undefined} aria-disabled={!image} download={`QR-${event.name.replace(/[\\/:*?"<>|]/g, "-")}.png`}>
            บันทึกป้ายเป็นรูป
          </a>
          <div className="links">
            <button className="txt" disabled={!image} onClick={print}>
              พิมพ์ป้าย
            </button>
            <button
              className="txt"
              onClick={() =>
                navigator.clipboard.writeText(link).then(
                  () => setNote("คัดลอกแล้ว"),
                  () => setNote(link)
                )
              }
            >
              คัดลอกลิงก์
            </button>
            <a className="txt" target="_blank" rel="noreferrer" href={link}>
              เปิดอัลบั้ม
            </a>
          </div>
          <p className="small mute" role="status">
            {note || "พิมพ์ขนาด A5 หรือเปิดรูปป้ายค้างไว้บน iPad ก็ได้"}
          </p>
        </div>
      </div>
    </Dialog>
  );
}
