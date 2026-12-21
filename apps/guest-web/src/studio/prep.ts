import { parseEventDate } from "../lib/event-date";
import { thaiDate } from "../lib/guest";
import type { Printer, StudioEvent } from "./api";
import type { PrepGroup } from "./PrepPane";
import { printerText } from "./SentPane";

/** What must be true before guests arrive, when the team works from the website. */
export function prepSteps(
  event: StudioEvent,
  now: { isPrivate: boolean; printer: Printer; albumLink: string },
  go: (to: "events" | "settings" | "photos") => void,
  onCopyAlbum: () => void
): PrepGroup[] {
  const { printer } = now;
  const dated = parseEventDate(event.dateText) !== null;
  return [
    [
      "ก่อนวันงาน",
      [
        {
          id: "event",
          title: "ชื่อคู่และวันที่",
          done: dated,
          detail: dated
            ? `${event.name} · ${event.dateText}`
            : event.dateText
            ? `อ่านวันที่ “${event.dateText}” ไม่ออก ลองพิมพ์แบบ 20 ธันวาคม 2026`
            : "ยังไม่ได้ใส่วันที่ ระบบจึงนับวันเก็บรูปจากวันที่สร้างงาน",
          action: { label: "แก้งาน", onClick: () => go("events") },
        },
        {
          id: "keep",
          title: "บอกบ่าวสาวว่าเก็บรูปถึงวันไหน",
          detail: event.expiresAt
            ? `ระบบลบเองวันที่ ${thaiDate(event.expiresAt)} กู้คืนไม่ได้`
            : "งานนี้ไม่มีกำหนดลบ",
        },
        {
          id: "private",
          title: "รูปต้นฉบับเป็นส่วนตัว",
          done: now.isPrivate,
          detail: now.isPrivate ? "เปิดได้เฉพาะทีมงาน" : "ใครได้ลิงก์ไฟล์ไปจะเปิดได้ทันที วิธีแก้อยู่ในตั้งค่า",
          action: now.isPrivate ? undefined : { label: "ดูวิธีแก้", onClick: () => go("settings") },
        },
        {
          id: "printer",
          title: "เครื่องพิมพ์ที่หน้างาน",
          optional: true,
          done: printer.online && printer.state?.printerMode === "hardware",
          detail: `${printerText(printer)} · งานที่ไม่พิมพ์ข้ามได้`,
        },
      ],
    ],
    [
      "ซ้อมหนึ่งรอบ ตั้งแต่ถ่ายจนถึงมือแขก",
      [
        {
          id: "shoot",
          title: "รูปแรกเข้าระบบ",
          done: (event.photoCount || 0) > 0,
          detail: event.photoCount ? `ได้รับแล้ว ${event.photoCount} รูป` : "ถ่ายหนึ่งรูปด้วยอุปกรณ์ที่จะใช้จริง",
        },
        {
          id: "card",
          title: event.shareAll ? "รูปขึ้นอัลบั้มเอง" : "ทำการ์ดหนึ่งใบ",
          done: (event.stripCount || 0) > 0,
          detail: event.shareAll
            ? event.stripCount
              ? `แขกเห็นแล้ว ${event.stripCount} รูป`
              : "ถ่ายหนึ่งรูป รูปจะขึ้นอัลบั้มให้เอง"
            : event.stripCount
            ? `ทำแล้ว ${event.stripCount} ใบ`
            : "แตะรูปใน Studio แล้วกดสร้าง QR",
          action: { label: "ไป Studio", onClick: () => go("photos") },
        },
        { id: "scan", title: "สแกนด้วยเน็ตมือถือ", detail: "ปิด Wi-Fi ก่อนสแกน แล้วลองบันทึกรูปลงเครื่อง" },
        { id: "line", title: "ลองเปิดใน LINE", detail: "ส่งลิงก์รูปให้ตัวเอง แล้วเปิดและบันทึกจากใน LINE" },
      ],
    ],
    [
      "หลังจบงาน",
      [
        {
          id: "handover",
          title: "ส่งลิงก์อัลบั้มให้บ่าวสาว",
          detail: now.albumLink,
          action: { label: "คัดลอกลิงก์", onClick: onCopyAlbum },
        },
      ],
    ],
  ];
}
