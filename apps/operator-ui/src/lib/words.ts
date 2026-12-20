import type { HealthStatus, PrintJobRecord } from "@backdrop/shared";

/** What the team reads. Says "printed" only when a real printer took the job. */
export function jobStatusText(job: PrintJobRecord): string {
  switch (job.printStatus as string) {
    case "awaiting_approval":
      return "รอโต๊ะหลักอนุมัติ";
    case "pending":
      return "รอพิมพ์";
    case "printing":
      return "กำลังพิมพ์";
    case "printed":
      return "ส่งเข้าเครื่องพิมพ์แล้ว";
    case "mock_printed":
      return "สร้าง QR แล้ว ไม่ได้พิมพ์";
    case "failed":
      return "พิมพ์ไม่สำเร็จ";
    default:
      return "สร้าง QR แล้ว";
  }
}

/** Cards and camera photos still on their way to the internet. */
export const syncLeft = (h: HealthStatus | null) =>
  h ? Math.max(0, h.cardsTotal - h.cardsUploaded) + Math.max(0, h.relayTotal - h.relayed) : 0;

export function stationText(health: HealthStatus | null, connected: boolean): { text: string; ok: boolean } {
  if (!connected || !health) return { text: "ขาดการเชื่อมต่อกับโน้ตบุ๊ก", ok: false };
  if (health.printerMode === "mock") return { text: "ยังไม่ได้ต่อเครื่องพิมพ์", ok: false };
  const left = Math.max(0, health.paperCapacity - health.totalPrintedSheets);
  if (left <= 50) return { text: `กระดาษเหลือราว ${left} แผ่น`, ok: false };
  if (health.cloudEnabled && health.failedUploads > 0) {
    return { text: `ส่งขึ้นอินเทอร์เน็ตไม่ได้ ${health.failedUploads} ภาพ`, ok: false };
  }
  if (health.relayFailed > 0) {
    return { text: `รูปจากกล้องขึ้นเว็บไม่ได้ ${health.relayFailed} รูป`, ok: false };
  }
  const waiting = syncLeft(health);
  if (waiting > 0 && (health.cloudEnabled || health.relayTotal > 0)) {
    return { text: `กำลังส่งขึ้นอินเทอร์เน็ต เหลือ ${waiting} รูป`, ok: true };
  }
  return { text: `พร้อมพิมพ์ เหลือราว ${left} แผ่น`, ok: true };
}
