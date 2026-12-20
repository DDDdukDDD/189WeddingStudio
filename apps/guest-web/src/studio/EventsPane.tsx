import { useCallback, useEffect, useState } from "react";
import { thaiDate } from "../lib/guest";
import { api, type StudioEvent } from "./api";
import { Dialog } from "./Dialog";
import { EventForm } from "./EventForm";

const size = (n: number) =>
  n < 1e8 ? `${(n / 1048576).toFixed(0)} MB` : `${(n / 1073741824).toFixed(1)} GB`;

export function EventsPane(props: {
  events: StudioEvent[];
  current?: string;
  onOpen: (id: string) => void;
  onChanged: () => Promise<void>;
  notify: (m: string) => void;
}) {
  const { events, notify } = props;
  const [editing, setEditing] = useState<StudioEvent | "new" | null>(null);
  const [removing, setRemoving] = useState<StudioEvent | null>(null);
  const [stats, setStats] = useState<{
    usedBytes: number;
    quotaBytes: number;
    quotaPct: number;
  } | null>(null);
  const [health, setHealth] = useState<{
    privateBucketBound?: boolean;
    bridgeConfigured?: boolean;
  } | null>(null);
  const [busy, setBusy] = useState("");

  const loadStats = useCallback(() => {
    api("/admin/stats").then(setStats).catch(() => {});
    api("/health").then(setHealth).catch(() => {});
  }, []);
  useEffect(loadStats, [loadStats, events]);

  const run = async (label: string, job: () => Promise<void>) => {
    setBusy(label);
    try {
      await job();
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setBusy("");
    }
  };

  const copyAlbum = (e: StudioEvent) => {
    const link = `${window.location.origin}/album/${e.id}`;
    navigator.clipboard.writeText(link).then(
      () => notify("คัดลอกลิงก์อัลบั้มแล้ว"),
      () => notify(link)
    );
  };

  const movePrivate = () =>
    run("move", async () => {
      let after = "";
      let moved = 0;
      for (;;) {
        const d = await api(`/admin/move-private?after=${encodeURIComponent(after)}`, "POST");
        moved += d.moved;
        if (!d.next) break;
        after = d.next;
      }
      notify(moved ? `ย้าย ${moved} ไฟล์แล้ว` : "ไม่มีไฟล์ที่ต้องย้าย");
    });

  return (
    <div className="pane">
      <div className="row">
        <h2>งานทั้งหมด</h2>
        <button className="go fit" onClick={() => setEditing("new")}>
          สร้างงาน
        </button>
      </div>
      <ul className="list">
        {events.length === 0 && (
          <li className="mute">ยังไม่มีงาน สร้างงานแรก หรือเปิดงานตัวอย่างด้านล่างเพื่อลองใช้</li>
        )}
        {events.map((e) => {
          const soon =
            e.expiresAt &&
            !e.archivedAt &&
            new Date(e.expiresAt).getTime() - Date.now() < 7 * 864e5;
          return (
            <li key={e.id}>
              <div>
                <div className="serif">{e.name}</div>
                <div className="small mute">
                  {[e.dateText, `${e.photoCount || 0} รูป`, `ส่งแล้ว ${e.stripCount || 0}`]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
                <div className={soon ? "small bad" : "small mute"}>
                  {e.archivedAt
                    ? "ครบกำหนดและลบรูปแล้ว"
                    : e.expiresAt
                    ? `ลบรูปอัตโนมัติ ${thaiDate(e.expiresAt)}`
                    : "เก็บรูปไม่มีกำหนด"}
                </div>
              </div>
              <div className="links">
                {!e.archivedAt && e.id !== props.current && (
                  <button className="txt" onClick={() => props.onOpen(e.id)}>
                    ทำงานนี้
                  </button>
                )}
                {!e.archivedAt && (
                  <button className="txt" onClick={() => copyAlbum(e)}>
                    คัดลอกลิงก์อัลบั้ม
                  </button>
                )}
                <button className="txt" onClick={() => setEditing(e)}>
                  แก้ไข
                </button>
                <button className="txt bad" onClick={() => setRemoving(e)}>
                  ลบ
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      {stats && (
        <section style={{ marginBottom: 30 }}>
          <h3>พื้นที่เก็บรูป</h3>
          <div className="meter">
            <div style={{ width: `${stats.quotaPct}%` }} />
          </div>
          <p className="small mute">
            ใช้ {size(stats.usedBytes)} จากโควตาฟรี {size(stats.quotaBytes)}
          </p>
        </section>
      )}

      {health?.privateBucketBound === false ? (
        <details open>
          <summary className="bad">รูปต้นฉบับยังอยู่ในที่เก็บสาธารณะ</summary>
          <p style={{ paddingBottom: 20 }}>
            ชื่อไฟล์เดายาก แต่ใครได้ลิงก์ไปจะเปิดได้ทันที สร้างที่เก็บส่วนตัวตามหัวข้อ R2_PRIVATE ใน
            CLOUD_STUDIO_SETUP.md แล้วกลับมาย้ายไฟล์ที่นี่
          </p>
        </details>
      ) : (
        <details>
          <summary>ความเป็นส่วนตัวของรูปต้นฉบับ</summary>
          <div style={{ paddingBottom: 20 }}>
            <p>รูปต้นฉบับและไฟล์พิมพ์ใหม่อยู่ในที่เก็บส่วนตัว เปิดได้เฉพาะทีมงานที่เข้าสู่ระบบ</p>
            <button className="txt" disabled={Boolean(busy)} onClick={() => void movePrivate()}>
              {busy === "move" ? "กำลังย้าย อย่าปิดหน้านี้" : "ย้ายไฟล์เก่าเข้าที่เก็บส่วนตัว"}
            </button>
          </div>
        </details>
      )}
      <details>
        <summary>ต่อเครื่องพิมพ์และกล้องที่หน้างาน</summary>
        <p>
          {health?.bridgeConfigured ? "ใส่" : "ตั้ง BRIDGE_KEY บน Cloudflare ก่อน แล้วใส่"} 3
          บรรทัดนี้ในไฟล์ .env บนโน้ตบุ๊กที่ต่อเครื่องพิมพ์ จากนั้นเปิด START_STUDIO.bat
        </p>
        <pre>{`CLOUD_BRIDGE_URL=${window.location.origin}
CLOUD_BRIDGE_KEY=<ค่าเดียวกับ BRIDGE_KEY บน Cloudflare>
CLOUD_BRIDGE_EVENT_ID=${props.current || "<รหัสงาน>"}`}</pre>
      </details>
      <details>
        <summary>งานตัวอย่างและคู่มือ</summary>
        <div className="links" style={{ justifyContent: "flex-start", paddingBottom: 20 }}>
          <button
            className="txt"
            disabled={Boolean(busy)}
            onClick={() =>
              void run("demo", async () => {
                const d = await api("/admin/seed-demo", "POST");
                await props.onChanged();
                props.onOpen(d.eventId);
              })
            }
          >
            {busy === "demo" ? "กำลังเตรียม" : "เปิดงานตัวอย่าง 30 รูป"}
          </button>
          <a className="txt" href="/manual" target="_blank" rel="noreferrer">
            คู่มือ
          </a>
        </div>
      </details>

      {editing && (
        <EventForm
          event={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (id, isNew) => {
            setEditing(null);
            await props.onChanged();
            if (isNew) props.onOpen(id);
          }}
        />
      )}
      {removing && (
        <Dialog title={`ลบ ${removing.name}`} onClose={() => setRemoving(null)}>
          <div className="stack">
            <p>
              รูป {removing.photoCount || 0} ใบ การ์ด {removing.stripCount || 0} ใบ
              และอัลบั้มจะถูกลบถาวร ลิงก์ของแขกจะเปิดไม่ได้ทันที
            </p>
            <button
              className="go"
              disabled={Boolean(busy)}
              onClick={() =>
                void run("delete", async () => {
                  await api(`/events/${removing.id}`, "DELETE");
                  setRemoving(null);
                  notify(`ลบ ${removing.name} แล้ว`);
                  await props.onChanged();
                })
              }
            >
              {busy === "delete" ? "กำลังลบ" : "ลบถาวร"}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
