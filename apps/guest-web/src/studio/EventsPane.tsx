import { useState } from "react";
import { thaiDate } from "../lib/guest";
import { api, type StudioEvent } from "./api";
import { Dialog } from "./Dialog";
import { EventForm } from "./EventForm";
import { EventSign } from "./EventSign";

/** The chosen cover, else the newest photo, else the newest card hung on the wall. */
function Face({ event: e }: { event: StudioEvent }) {
  const photo = e.coverUrl || e.photoUrl;
  if (photo) return <img src={photo} alt="" loading="lazy" />;
  if (e.cardUrl) return <img className="card" src={e.cardUrl} alt="" loading="lazy" />;
  return <span className="mute">ยังไม่มีรูป</span>;
}

export function EventsPane(props: {
  events: StudioEvent[];
  current?: string;
  onOpen: (id: string) => void;
  onDemo: () => Promise<void>;
  onChanged: () => Promise<void>;
  notify: (m: string) => void;
}) {
  const { events, notify } = props;
  const [editing, setEditing] = useState<StudioEvent | "new" | null>(null);
  const [removing, setRemoving] = useState<StudioEvent | null>(null);
  const [sign, setSign] = useState<StudioEvent | null>(null);
  const [busy, setBusy] = useState("");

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

  return (
    <div className="pane">
      <div className="row">
        <h1>งาน</h1>
        <button className="go fit" onClick={() => setEditing("new")}>
          สร้างงาน
        </button>
      </div>

      {events.length === 0 && (
        <div className="message" style={{ minHeight: "46dvh" }}>
          <h2>ยังไม่มีงาน</h2>
          <p className="mute">สร้างงานแรก หรือลองกับรูปตัวอย่างก่อน</p>
          <button className="txt" disabled={Boolean(busy)} onClick={() => void run("demo", props.onDemo)}>
            {busy === "demo" ? "กำลังเตรียม" : "เปิดงานตัวอย่าง 30 รูป"}
          </button>
        </div>
      )}

      <ul className="events">
        {events.map((e) => {
          const soon = e.expiresAt && new Date(e.expiresAt).getTime() - Date.now() < 7 * 864e5;
          const now = e.id === props.current;
          return (
            <li key={e.id}>
              {e.archivedAt ? (
                <div className="face mute">ลบรูปแล้ว</div>
              ) : (
                <button className="face" aria-label={`เปิดงาน ${e.name}`} onClick={() => props.onOpen(e.id)}>
                  <Face event={e} />
                  {now && <i>กำลังทำ</i>}
                </button>
              )}
              <h2>{e.name}</h2>
              <p className="small mute">
                {[e.dateText, `${e.photoCount || 0} รูป`, `ส่งแล้ว ${e.stripCount || 0}`]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {e.expiresAt && !e.archivedAt && (
                <p className={soon ? "small bad" : "small mute"}>ลบรูปอัตโนมัติ {thaiDate(e.expiresAt)}</p>
              )}
              <div className="links">
                {!e.archivedAt && (
                  <button className="txt small" onClick={() => setSign(e)}>
                    QR ทั้งงาน
                  </button>
                )}
                {!e.archivedAt && (
                  <button className="txt small" onClick={() => copyAlbum(e)}>
                    คัดลอกลิงก์อัลบั้ม
                  </button>
                )}
                <button className="txt small" onClick={() => setEditing(e)}>
                  แก้ไข
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      {editing && (
        <EventForm
          event={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onDelete={
            editing === "new"
              ? undefined
              : () => {
                  setRemoving(editing);
                  setEditing(null);
                }
          }
          onSaved={async (id, isNew) => {
            setEditing(null);
            await props.onChanged();
            if (isNew) props.onOpen(id);
          }}
        />
      )}
      {sign && <EventSign event={sign} onClose={() => setSign(null)} />}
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
