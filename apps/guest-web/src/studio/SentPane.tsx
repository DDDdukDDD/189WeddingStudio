import type { ReactNode } from "react";
import { api, type Printer, type PrintJob, type Strip, type useLiveList } from "./api";
import { markWide } from "../lib/wide";
import { LoadMore } from "./LoadMore";
import type { Sent } from "./QrView";

const STATUS: Record<string, string> = {
  queued: "รอพิมพ์",
  printing: "กำลังพิมพ์",
  failed: "พิมพ์ไม่สำเร็จ",
  check: "ขาดการติดต่อระหว่างพิมพ์ ดูที่เครื่องพิมพ์ก่อนสั่งซ้ำ",
};
const needsPerson = (j: PrintJob) => j.status === "failed" || j.status === "check";

export function printerText(p: Printer): string {
  if (!p.state) return "ยังไม่ได้ต่อเครื่องพิมพ์";
  if (!p.online) return "โน้ตบุ๊กที่ต่อเครื่องพิมพ์ออฟไลน์";
  if (p.state.printerMode !== "hardware") return "โน้ตบุ๊กออนไลน์ แต่ยังไม่ได้เลือกเครื่องพิมพ์จริง";
  return `${p.state.printerName} พร้อมพิมพ์ เหลือ ${p.state.paperRemaining} แผ่น`;
}

export function SentPane(props: {
  head: ReactNode;
  strips: ReturnType<typeof useLiveList<Strip>>;
  jobs: PrintJob[];
  printer: Printer;
  onOpen: (s: Sent) => void;
  onJobsChanged: () => Promise<void>;
  notify: (m: string) => void;
}) {
  const { strips, printer } = props;
  const active = props.jobs.filter((j) => STATUS[j.status]);
  const act = async (id: string, action: "retry" | "cancel") => {
    try {
      await api(`/print-queue/${id}/${action}`, "POST");
    } catch (err) {
      props.notify((err as Error).message);
    }
    await props.onJobsChanged();
  };

  return (
    <div className="pane">
      <div className="top">{props.head}</div>
      {(printer.state || active.length > 0) && (
        <section>
          <div className="row">
            <h2>คิวพิมพ์</h2>
            <span className={printer.online ? "mute small" : "bad small"}>
              {printerText(printer)}
            </span>
          </div>
          <ul className="list">
            {active.length === 0 && <li className="mute">ไม่มีงานค้าง</li>}
            {active.map((j) => (
              <li key={j.id}>
                <div>
                  {j.event_name} · {j.copies} แผ่น
                  <div className={needsPerson(j) ? "bad small" : "mute small"}>
                    {STATUS[j.status]}
                    {j.status === "failed" && j.error_msg ? `: ${j.error_msg}` : ""}
                  </div>
                </div>
                <div className="links">
                  {needsPerson(j) && (
                    <button className="txt" onClick={() => void act(j.id, "retry")}>
                      พิมพ์อีกครั้ง
                    </button>
                  )}
                  {j.status !== "printing" && (
                    <button className="txt" onClick={() => void act(j.id, "cancel")}>
                      เอาออก
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <h2>ส่งแล้ว{strips.total ? ` ${strips.total} ภาพ` : ""}</h2>
      {strips.loaded && strips.items.length === 0 && (
        <p className="mute">
          ภาพที่สร้าง QR แล้วจะอยู่ที่นี่ แตะเพื่อเปิด QR ให้แขกสแกนอีกครั้ง
        </p>
      )}
      <div className="wallgrid" style={{ paddingInline: 0 }}>
        {strips.items.map((s) => (
          <button
            key={s.id}
            onClick={() => props.onOpen({ uuid: s.uuid, guestUrl: s.guestUrl, image: s.stripUrl })}
          >
            <img
              src={s.stripUrl}
              onLoad={markWide}
              alt={`เปิด QR ของภาพ ${s.uuid}`}
              loading="lazy"
              decoding="async"
            />
          </button>
        ))}
      </div>
      <LoadMore next={strips.next} onMore={strips.loadMore} />
    </div>
  );
}
