import React, { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { HealthStatus } from "@backdrop/shared";
import { Progress } from "../../../guest-web/src/studio/Progress";
import { stationText } from "../lib/words";

interface HealthPopoverProps {
  health: HealthStatus | null;
  connected: boolean;
  onCopyUrl: (url: string) => void;
  onOpenSettings: () => void;
  onRetrySync: () => void;
}

export const HealthPopover: React.FC<HealthPopoverProps> = (props) => {
  const { health, connected } = props;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const status = stationText(health, connected);
  const ui = health ? `http://${health.lanIp}:${window.location.port || "5173"}` : "";
  const rows: Array<[string, string, boolean]> = health
    ? [
        ["เครื่องพิมพ์", health.printerMode === "mock" ? "ยังไม่ได้ต่อ" : health.printerName, health.printerMode !== "mock"],
        ["กระดาษ", `เหลือราว ${Math.max(0, health.paperCapacity - health.totalPrintedSheets)} แผ่น`, health.paperCapacity - health.totalPrintedSheets > 50],
        ["รับรูปจากโฟลเดอร์", health.watcherReady ? "พร้อมรับ" : "กำลังเริ่ม", health.watcherReady],
        ["รับรูปจากกล้อง Wi-Fi", health.ftpRunning ? `พร้อมรับ รับแล้ว ${health.ftpUploads} รูป` : "ปิดอยู่", true],
        [
          "ส่งขึ้นอินเทอร์เน็ต",
          !health.cloudEnabled
            ? "ยังไม่ได้ต่อ แขกเปิดได้เฉพาะ Wi-Fi ของงาน"
            : health.failedUploads > 0
            ? `ไม่สำเร็จ ${health.failedUploads} ภาพ`
            : health.pendingUploads > 0
            ? `กำลังส่ง ${health.pendingUploads} ภาพ`
            : "ส่งครบแล้ว",
          health.cloudEnabled && health.failedUploads === 0,
        ],
        ["พื้นที่ในเครื่อง", health.freeDiskGb == null ? "ตรวจไม่ได้" : `ว่าง ${health.freeDiskGb} GB`, (health.freeDiskGb ?? 9) >= 2],
      ]
    : [];
  const links: Array<[string, string]> = health
    ? [
        ["มือถือผู้ช่วย", `${ui}/cowork`],
        ["อัลบั้มของงานนี้", `http://${health.lanIp}:${health.enginePort}/album/${health.activeEventId}`],
      ]
    : [];

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className={status.ok ? "small mute" : "small bad"}
        aria-label={status.text}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="long">{status.text}</span>
        <span className="short">{status.ok ? "สถานะ" : "ต้องดู"}</span>
      </button>
      {open && (
        <div className="status-box">
          <h3>สถานะหน้างาน</h3>
          <ul>
            {rows.map(([label, value, ok]) => (
              <li key={label}>
                <span>{label}</span>
                <span className={ok ? "mute" : "bad"}>{value}</span>
              </li>
            ))}
          </ul>
          {health && health.cloudEnabled && health.cardsTotal > 0 && (
            <Progress
              label="การ์ดขึ้นอินเทอร์เน็ต"
              done={health.cardsUploaded}
              total={health.cardsTotal}
              failed={health.failedUploads}
            />
          )}
          {health && health.relayTotal > 0 && (
            <Progress
              label="รูปจากกล้องขึ้นเว็บ Studio"
              done={health.relayed}
              total={health.relayTotal}
              failed={health.relayFailed}
            />
          )}
          <div className="links">
            {health && (health.failedUploads > 0 || health.relayFailed > 0) && (
              <button type="button" className="txt" onClick={props.onRetrySync}>
                ส่งใหม่
              </button>
            )}
            <button
              type="button"
              className="txt"
              onClick={() => {
                setOpen(false);
                props.onOpenSettings();
              }}
            >
              ตั้งค่าเครื่องพิมพ์และกล้อง
            </button>
            <a className="txt" href="/manual" target="_blank" rel="noreferrer">
              คู่มือ
            </a>
          </div>
          {health && (
            <>
              <h3>เปิดบนเครื่องอื่น</h3>
              <div className="pair">
                <QRCodeSVG value={`${ui}/gallery?kiosk=1`} size={104} bgColor="#FFFFFF" fgColor="#141414" />
                <div>
                  <p>สแกนด้วย iPad เพื่อเปิดจอแขก</p>
                  <button type="button" className="txt" onClick={() => props.onCopyUrl(`${ui}/gallery?kiosk=1`)}>
                    คัดลอกลิงก์
                  </button>
                </div>
              </div>
              {links.map(([label, url]) => (
                <div className="row" key={url}>
                  <a className="txt" href={url} target="_blank" rel="noreferrer">
                    {label}
                  </a>
                  <button type="button" className="txt" onClick={() => props.onCopyUrl(url)}>
                    คัดลอกลิงก์
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
};
