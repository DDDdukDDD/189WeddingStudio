import { useState } from "react";
import { thaiDate } from "../lib/guest";
import { CLOUD_TEMPLATES } from "../lib/templates";
import { api, type StudioEvent } from "./api";
import { Dialog } from "./Dialog";

const ACCENTS = ["#86642c", "#141414", "#6e5a4f", "#3b5249", "#4a5568", "#7a4b56"];
const KEEP = [
  [7, "7 วัน"],
  [30, "30 วัน"],
  [90, "90 วัน"],
  [365, "1 ปี"],
  [0, "ไม่มีกำหนด"],
] as const;

export function EventForm({
  event,
  onClose,
  onSaved,
}: {
  event: StudioEvent | null;
  onClose: () => void;
  onSaved: (id: string, isNew: boolean) => Promise<void>;
}) {
  const [f, setF] = useState({
    name: event?.name || "",
    dateText: event?.dateText || "",
    footerText: event?.footerText ?? "ขอบคุณที่มาร่วมงานของเราสองคน",
    studioCredit: event?.studioCredit || "189 Wedding Studio",
    zones: (event?.folders || ["พิธีเช้า", "Backdrop", "ฉลองเย็น", "After-Party"]).join(", "),
    templateId: event?.templateId || "postcard-signature",
    themeAccent: (event?.themeAccent || ACCENTS[0]).toLowerCase(),
    watermarkEnabled: event?.watermarkEnabled ?? true,
    keep: event ? "" : "30",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const text = (
    key: "name" | "dateText" | "footerText" | "studioCredit" | "zones",
    max: number
  ) => ({
    id: `event-${key}`,
    value: f[key],
    maxLength: max,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [key]: e.target.value }),
  });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { zones, keep, ...rest } = f;
    const body: Record<string, unknown> = {
      ...rest,
      folders: zones.split(",").map((z) => z.trim()).filter(Boolean),
    };
    // Card text follows the event unless it was customised separately.
    if (!event || event.title === event.name) body.title = f.name;
    if (!event || event.subtitle === event.dateText) body.subtitle = f.dateText;
    if (keep !== "") body.retentionDays = Number(keep);
    try {
      const d = event
        ? await api(`/events/${event.id}`, "PATCH", body)
        : await api("/events", "POST", body);
      await onSaved(d.event.id, !event);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog title={event ? "แก้ไขงาน" : "สร้างงาน"} onClose={onClose}>
      <form onSubmit={save}>
        <label className="field">
          ชื่อคู่บ่าวสาวหรือชื่องาน
          <input {...text("name", 80)} required placeholder="Non & Mint" />
        </label>
        <div className="two">
          <label className="field">
            วันที่
            <input {...text("dateText", 40)} placeholder="20 ธันวาคม 2026" />
          </label>
          <label className="field">
            เก็บรูปไว้
            <select
              id="event-keep"
              value={f.keep}
              onChange={(e) => setF({ ...f, keep: e.target.value })}
            >
              {event && (
                <option value="">
                  {event.expiresAt ? `ถึง ${thaiDate(event.expiresAt)}` : "ตามเดิม ไม่มีกำหนด"}
                </option>
              )}
              {KEEP.map(([days, label]) => (
                <option key={days} value={days}>
                  {event && days ? `${label} นับจากวันนี้` : label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {f.keep !== "0" && (f.keep !== "" || event?.expiresAt) && (
          <p className="small mute">เมื่อครบกำหนด ระบบลบรูปและอัลบั้มให้เอง กู้คืนไม่ได้</p>
        )}
        <label className="field">
          ช่วงของงาน คั่นด้วยจุลภาค
          <input {...text("zones", 300)} />
        </label>
        <label className="field">
          ข้อความขอบคุณบนการ์ด
          <input {...text("footerText", 100)} />
        </label>
        <div className="two">
          <label className="field">
            กรอบเริ่มต้น
            <select
              id="event-frame"
              value={f.templateId}
              onChange={(e) => setF({ ...f, templateId: e.target.value })}
            >
              {CLOUD_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            เครดิตสตูดิโอ
            <input {...text("studioCredit", 80)} />
          </label>
        </div>
        <label className="check">
          <input
            id="event-watermark"
            type="checkbox"
            checked={f.watermarkEnabled}
            onChange={(e) => setF({ ...f, watermarkEnabled: e.target.checked })}
          />
          ใส่เครดิตใต้รูปที่แขกโหลด
        </label>
        <div className="field">
          สีประจำงานบนหน้าแขก
          <div className="dots">
            {ACCENTS.map((hex) => (
              <button
                type="button"
                key={hex}
                aria-label={`สี ${hex}`}
                aria-pressed={f.themeAccent === hex}
                style={{ background: hex }}
                onClick={() => setF({ ...f, themeAccent: hex })}
              />
            ))}
          </div>
        </div>
        {error && (
          <p className="bad" role="alert">
            {error}
          </p>
        )}
        <button className="go" disabled={busy || !f.name.trim()}>
          {busy ? "กำลังบันทึก" : event ? "บันทึก" : "สร้างงาน"}
        </button>
      </form>
    </Dialog>
  );
}
