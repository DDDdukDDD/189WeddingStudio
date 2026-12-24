import { useEffect, useState } from "react";
import { expiryFor, parseEventDate } from "../lib/event-date";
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
  onDelete,
}: {
  event: StudioEvent | null;
  onClose: () => void;
  onSaved: (id: string, isNew: boolean) => Promise<void>;
  onDelete?: () => void;
}) {
  const [f, setF] = useState({
    name: event?.name || "",
    dateText: event?.dateText || "",
    footerText: event?.footerText ?? "ขอบคุณที่มาร่วมงานของเราสองคน",
    studioCredit: event?.studioCredit || "189 Wedding Studio",
    templateId: event?.templateId || "postcard-signature",
    themeAccent: (event?.themeAccent || ACCENTS[0]).toLowerCase(),
    watermarkEnabled: event?.watermarkEnabled ?? true,
    shareAll: event?.shareAll ?? false,
    keep: event ? "" : "30",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // A new logo waits here until the event is saved; drop takes the old one away.
  const [logo, setLogo] = useState<File | null>(null);
  const [drop, setDrop] = useState(false);
  const [logoSeen, setLogoSeen] = useState("");
  useEffect(() => {
    if (!logo) return setLogoSeen(drop ? "" : event?.logoCardUrl || "");
    const url = URL.createObjectURL(logo);
    setLogoSeen(url);
    return () => URL.revokeObjectURL(url);
  }, [logo, drop, event?.logoCardUrl]);
  const custom = !ACCENTS.includes(f.themeAccent);

  const pickLogo = (file?: File) => {
    setError("");
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return setError("โลโก้ใช้ไฟล์ PNG, JPG หรือ WEBP");
    if (file.size > 4 * 1024 * 1024) return setError("ไฟล์โลโก้ใหญ่เกิน 4 MB");
    setLogo(file);
    setDrop(false);
  };

  const text = (
    key: "name" | "dateText" | "footerText" | "studioCredit",
    max: number
  ) => ({
    id: `event-${key}`,
    value: f[key],
    maxLength: max,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [key]: e.target.value }),
  });

  // The same rule the server applies, so the date shown is the date that will be saved.
  const moved = event && !event.archivedAt && event.expiresAt && f.dateText.trim() !== event.dateText;
  const expires =
    f.keep !== ""
      ? expiryFor(f.dateText, Number(f.keep))
      : moved
      ? expiryFor(f.dateText, event.retentionDays)
      : event?.expiresAt;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { keep, ...rest } = f;
    const body: Record<string, unknown> = { ...rest };
    // Card text follows the event unless it was customised separately.
    if (!event || event.title === event.name) body.title = f.name;
    if (!event || event.subtitle === event.dateText) body.subtitle = f.dateText;
    if (keep !== "") body.retentionDays = Number(keep);
    try {
      const d = event
        ? await api(`/events/${event.id}`, "PATCH", body)
        : await api("/events", "POST", body);
      if (logo) {
        const form = new FormData();
        form.append("file", logo);
        await api(`/events/${d.event.id}/logo`, "POST", form).catch((err) => {
          throw new Error(`บันทึกงานแล้ว แต่ใส่โลโก้ไม่สำเร็จ: ${(err as Error).message}`);
        });
      } else if (drop && event?.logoCardUrl) {
        await api(`/events/${d.event.id}/logo`, "DELETE");
      }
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
                  {days ? `${label}หลังวันงาน` : label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {expires && (
          <p className="small mute">
            ระบบจะลบรูปและอัลบั้มวันที่ {thaiDate(expires)} กู้คืนไม่ได้
            {f.dateText.trim() && parseEventDate(f.dateText) === null && (
              <span className="bad"> อ่านวันที่ไม่ออก จึงนับจากวันนี้ ลองพิมพ์แบบ 20 ธันวาคม 2026</span>
            )}
            {!f.dateText.trim() && " ใส่วันที่งานเพื่อให้นับจากวันงาน"}
          </p>
        )}
        <label className="field">
          แขกเห็นรูปไหนในอัลบั้ม
          <select
            id="event-share"
            value={f.shareAll ? "all" : ""}
            onChange={(e) => setF({ ...f, shareAll: e.target.value === "all" })}
          >
            <option value="">เฉพาะรูปที่กดสร้าง QR</option>
            <option value="all">ทุกรูปที่ถ่าย ขึ้นเองทันที</option>
          </select>
        </label>
        {f.shareAll ? (
          <p className="small mute">
            แขกสแกน QR เดียวทั้งงาน และจะเห็นรูปของทุกคน รวมรูปที่ยังไม่ได้คัด ซ่อนทีละรูปได้ใน Studio
          </p>
        ) : (
          event?.shareAll && (
            <p className="small mute">รูปใหม่จะไม่ขึ้นเองแล้ว ส่วนรูปที่ขึ้นไปก่อนหน้านี้ แขกยังเห็นอยู่</p>
          )
        )}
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
          ใส่เครดิตใต้การ์ดที่แขกโหลด (แบบไม่มีกรอบจะไม่ใส่)
        </label>
        <div className="field">
          สีประจำงาน (หน้าแขก และพื้นกรอบแบรนด์)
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
            <label className="pick" aria-pressed={custom} title="เลือกสีเอง เช่น สีบริษัท">
              <input
                id="event-color"
                type="color"
                aria-label="เลือกสีเอง"
                value={f.themeAccent}
                onChange={(e) => setF({ ...f, themeAccent: e.target.value.toLowerCase() })}
              />
              <span style={{ background: custom ? f.themeAccent : undefined }}>{custom ? "" : "สีอื่น"}</span>
            </label>
          </div>
        </div>
        <div className="field">
          โลโก้บริษัทหรือร้าน (ใช้กับกรอบแบรนด์)
          <div className="logo-row">
            {logoSeen ? (
              <img className="logo-seen" src={logoSeen} alt="โลโก้" style={{ background: f.themeAccent }} />
            ) : (
              <span className="logo-seen mute small">ยังไม่มี</span>
            )}
            <label className="txt small logo-pick">
              {logoSeen ? "เปลี่ยนโลโก้" : "เลือกไฟล์โลโก้"}
              <input
                id="event-logo"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  pickLogo(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            {logoSeen && (
              <button type="button" className="txt small" onClick={() => { setLogo(null); setDrop(true); }}>
                เอาออก
              </button>
            )}
          </div>
          <span className="small mute">PNG พื้นใสจะสวยที่สุด</span>
        </div>
        {error && (
          <p className="bad" role="alert">
            {error}
          </p>
        )}
        <button className="go" disabled={busy || !f.name.trim()}>
          {busy ? "กำลังบันทึก" : event ? "บันทึก" : "สร้างงาน"}
        </button>
        {onDelete && (
          <button type="button" className="txt bad" style={{ justifySelf: "center" }} onClick={onDelete}>
            ลบงานนี้
          </button>
        )}
      </form>
    </Dialog>
  );
}
