import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";

export interface Sent {
  uuid: string;
  guestUrl: string;
  image: string;
  printing?: boolean;
}

export function QrView(props: { sent: Sent; eventId: string; onNext: () => void; nextLabel: string }) {
  const { sent } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [copied, setCopied] = useState("");
  const link = sent.guestUrl.split("?")[0];
  const guestLink = `${link}?openExternalBrowser=1`;
  const line = `https://line.me/R/msg/text/?${encodeURIComponent(`ภาพที่ระลึกของคุณ: ${guestLink}`)}`;

  // Made ready ahead, because phones open the share menu only straight after a tap.
  const [file, setFile] = useState<File | null>(null);
  const [shareNote, setShareNote] = useState("");
  useEffect(() => {
    let gone = false;
    setFile(null);
    setShareNote("");
    fetch(sent.image)
      .then((r) => r.blob())
      .then((b) => !gone && setFile(new File([b], `photo-${sent.uuid.slice(0, 8)}.jpg`, { type: b.type || "image/jpeg" })))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [sent.image, sent.uuid]);

  const share = async () => {
    if (!file) return;
    const onPhone = window.matchMedia("(pointer: coarse)").matches;
    if (onPhone && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text: `ภาพที่ระลึก ดูรูปเต็มได้ที่ ${link}` });
      } catch (err) {
        // Closing the share menu is a choice, not an error.
        if ((err as DOMException)?.name !== "AbortError") setShareNote("แชร์ไม่ได้ ลองกดค้างที่รูป แล้วเลือกแชร์");
      }
      return;
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setShareNote(onPhone ? "ถ้ารูปยังไม่ลงเครื่อง กดค้างที่รูป แล้วเลือกบันทึกรูปภาพ" : "บันทึกรูปลงเครื่องแล้ว ส่งต่อทาง LINE หรือโซเชียลได้เลย");
  };

  useEffect(() => {
    if (!canvas.current) return;
    const color = { dark: "#141414", light: "#ffffff" };
    void QRCode.toCanvas(canvas.current, guestLink, { width: 600, margin: 2, color });
  }, [guestLink]);

  return (
    <div className="qrview">
      <img src={sent.image} alt="การ์ดที่สร้างแล้ว" />
      <section>
        <h2>สแกนเพื่อรับรูปของคุณ</h2>
        <canvas ref={canvas} role="img" aria-label="QR สำหรับเปิดรูป" />
        {sent.printing && <p className="small mute">ส่งเข้าคิวพิมพ์แล้ว</p>}
        <button className="go" onClick={props.onNext}>{props.nextLabel}</button>
        <div className="links">
          <button className="txt" disabled={!file} onClick={() => void share()}>
            แชร์รูป
          </button>
          <button
            className="txt"
            onClick={() =>
              navigator.clipboard.writeText(link).then(
                () => setCopied("คัดลอกแล้ว"),
                () => setCopied(link)
              )
            }
          >
            {copied || "คัดลอกลิงก์"}
          </button>
          <a className="txt" target="_blank" rel="noreferrer" href={line}>ส่งเข้า LINE</a>
          <a className="txt" target="_blank" rel="noreferrer" href={`/album/${props.eventId}`}>ทั้งอัลบั้ม</a>
        </div>
        {shareNote && <p className="small mute" role="status">{shareNote}</p>}
      </section>
    </div>
  );
}
