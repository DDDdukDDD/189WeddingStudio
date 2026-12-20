import type { AuthStatus, EventProfile, HealthStatus, PrintJobRecord } from "@backdrop/shared";
import type { PrepGroup } from "../../../guest-web/src/studio/PrepPane";
import { syncLeft } from "./words";

/** What must be true before guests arrive, when the team works from the laptop. */
export function prepSteps(
  now: {
    event: EventProfile | null;
    health: HealthStatus | null;
    auth: AuthStatus | null;
    photoCount: number;
    jobs: PrintJobRecord[];
    oneDevice: boolean;
  },
  go: {
    newEvent: () => void;
    settings: (tab: "event" | "printer" | "system") => void;
    studio: () => void;
  }
): PrepGroup[] {
  const { event, health, jobs, photoCount } = now;
  const paper = health ? Math.max(0, health.paperCapacity - health.totalPrintedSheets) : 0;
  const own = Boolean(event && event.id !== "default-event");
  const pins = now.auth?.configured;
  const anyPin = Boolean(pins?.operator || pins?.cowork || pins?.sharing);
  const online = Boolean(health?.cloudEnabled);
  const hardware = health?.printerMode === "hardware";
  const printed = jobs.some((j) => j.printStatus === "printed");
  const left = syncLeft(health);

  return [
    [
      "ตั้งงานและอุปกรณ์",
      [
        {
          id: "event",
          title: "สร้างงานของคู่นี้",
          done: own,
          detail: own ? `${event!.name} · ${event!.dateText}` : "ยังเป็นงานเริ่มต้นที่ติดมากับระบบ",
          action: own
            ? { label: "ดูงาน", onClick: () => go.settings("event") }
            : { label: "สร้างงาน", onClick: go.newEvent },
        },
        {
          id: "printer",
          title: "เครื่องพิมพ์",
          done: hardware,
          detail: hardware ? `${health!.printerName} เหลือราว ${paper} แผ่น` : "ต่อสาย USB แล้วเลือกเครื่องพิมพ์",
          action: { label: "ตั้งค่าและพิมพ์ทดสอบ", onClick: () => go.settings("printer") },
        },
        {
          id: "camera",
          title: "กล้อง",
          done: Boolean(health?.watcherReady),
          detail: health?.ftpRunning
            ? "พร้อมรับทั้งสาย USB และ Wi-Fi"
            : "พร้อมรับจากสาย USB ถ้ากล้องส่งทาง Wi-Fi ให้เปิดรับในตั้งค่า",
          action: { label: "ตั้งค่ากล้อง", onClick: () => go.settings("printer") },
        },
        {
          id: "pins",
          title: "รหัสของ iPad และมือถือ",
          done: anyPin || now.oneDevice,
          detail: anyPin
            ? "ตั้งแล้ว"
            : now.oneDevice
              ? "เลือกไว้ว่าใช้เครื่องเดียว"
              : "ตั้งก่อน อุปกรณ์อื่นจึงจะเข้าได้",
          action: { label: "ตั้งรหัส", onClick: () => go.settings("system") },
        },
        {
          id: "online",
          title: "ส่งรูปขึ้นอินเทอร์เน็ต",
          done: online,
          detail: online
            ? "ต่อที่เก็บรูปแล้ว เน็ตหลุดก็ส่งต่อให้เอง"
            : "ยังไม่ได้ต่อ แขกเปิดรูปได้เฉพาะตอนใช้ Wi-Fi ของงาน",
        },
        {
          id: "disk",
          title: "พื้นที่ในเครื่อง",
          done: (health?.freeDiskGb ?? 0) >= 5,
          detail: health?.freeDiskGb == null ? "ตรวจไม่ได้" : `ว่าง ${health.freeDiskGb} GB ควรมีอย่างน้อย 5 GB`,
        },
        { id: "sleep", title: "ปิดโหมดพักเครื่อง", detail: "เสียบปลั๊ก และพัก Windows Update ไว้" },
      ],
    ],
    [
      "ซ้อมหนึ่งรอบ ตั้งแต่ถ่ายจนถึงมือแขก",
      [
        {
          id: "shoot",
          title: "ถ่ายจากกล้องจริงหนึ่งรูป",
          done: photoCount > 0,
          detail: photoCount ? `ได้รับแล้ว ${photoCount} รูป` : "รูปต้องขึ้นใน Studio เองภายในไม่กี่วินาที",
        },
        {
          id: "card",
          title: "ทำการ์ดหนึ่งใบ",
          done: jobs.length > 0,
          detail: jobs.length ? `ทำแล้ว ${jobs.length} ใบ` : "แตะรูปแล้วกดสร้าง QR",
          action: { label: "ไป Studio", onClick: go.studio },
        },
        {
          id: "print",
          title: "การ์ดออกจากเครื่องพิมพ์",
          optional: !hardware,
          done: printed,
          detail: printed
            ? "ส่งเข้าเครื่องพิมพ์แล้ว ดูแผ่นจริงด้วยว่าไม่มีขอบขาว"
            : hardware
              ? "ติ๊ก “พิมพ์ด้วย” ก่อนสร้าง QR"
              : "ต่อเครื่องพิมพ์ก่อน งานที่ไม่พิมพ์ข้ามได้",
        },
        {
          id: "scan",
          title: "สแกนด้วยมือถือของแขก",
          detail: online
            ? "ปิด Wi-Fi บนมือถือก่อนสแกน แล้วลองบันทึกรูปลงเครื่อง"
            : "ต่อ Wi-Fi ของงานก่อนสแกน แล้วลองบันทึกรูปลงเครื่อง",
        },
        { id: "drop", title: "ลองถอดเน็ต", detail: "ต้องทำการ์ดต่อได้ พอเสียบเน็ตคืน รูปที่ค้างต้องส่งเอง" },
      ],
    ],
    [
      "หลังจบงาน",
      [
        {
          id: "sent",
          title: "ส่งรูปครบทุกใบ",
          optional: !online,
          done: online && jobs.length > 0 && left === 0 && !health?.failedUploads && !health?.relayFailed,
          detail: !online
            ? "ยังไม่ได้ต่ออินเทอร์เน็ต"
            : left
              ? `เหลืออีก ${left} รูป อย่าเพิ่งปิดเครื่อง`
              : jobs.length
                ? "ไม่มีรูปค้าง"
                : "จะนับให้เมื่อเริ่มทำการ์ด",
        },
        {
          id: "backup",
          title: "สำรองข้อมูลลง SSD",
          detail: "กดสำรองข้อมูล แล้วคัดลอกออกจากโน้ตบุ๊ก",
          action: { label: "ไปที่สำรองข้อมูล", onClick: () => go.settings("system") },
        },
        { id: "handover", title: "ส่งลิงก์อัลบั้มให้บ่าวสาว", detail: "เปิดดูด้วยเน็ตมือถือก่อนส่ง" },
      ],
    ],
  ];
}
