import React, { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { PrintJobRecord } from "@backdrop/shared";
import { jobStatusText } from "../lib/words";

interface QrModalProps {
  job: PrintJobRecord;
  engineUrl: string;
  mode: "operator" | "gallery";
  kioskLocked?: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onReprint: (jobId: string) => void;
  onCopyUrl: (url: string) => void;
}

const CLOUD_WAITING: Record<string, string> = {
  pending: "กำลังรอส่งขึ้นอินเทอร์เน็ต",
  uploading: "กำลังส่งขึ้นอินเทอร์เน็ต",
  failed: "ส่งขึ้นอินเทอร์เน็ตไม่สำเร็จ ระบบจะลองใหม่",
  skipped: "เปิดได้เฉพาะมือถือที่ต่อ Wi-Fi ของงาน",
};

/** Full screen, so a guest standing on the other side of the table can scan it. */
export const QrModal: React.FC<QrModalProps> = (props) => {
  const { job, mode, kioskLocked = false } = props;
  const [copied, setCopied] = useState(false);
  const staff = mode === "operator" && !kioskLocked;

  return (
    <div className="over page" role="dialog" aria-modal="true" aria-label="QR รับรูป">
      <div className="qrview">
        <img src={`${props.engineUrl}${job.stripFileUrl}`} alt={`การ์ด ${job.uuid}`} />
        <section>
          <h2>สแกนเพื่อรับรูปของคุณ</h2>
          <QRCodeSVG value={job.guestUrl} size={300} level="M" fgColor="#141414" bgColor="#FFFFFF" />
          {staff && <p className="small mute">{jobStatusText(job)}</p>}
          {staff && CLOUD_WAITING[job.uploadStatus] && (
            <p className="small mute">{CLOUD_WAITING[job.uploadStatus]}</p>
          )}
          <button type="button" className="go" onClick={props.onClose} autoFocus>
            {staff ? "รูปถัดไป" : "เสร็จแล้ว"}
          </button>
          <div className="links">
            {staff && job.printStatus !== "awaiting_approval" && (
              <button type="button" className="txt" onClick={() => props.onReprint(job.id)}>
                พิมพ์เพิ่ม 1 แผ่น
              </button>
            )}
            {!kioskLocked && (
              <button
                type="button"
                className="txt"
                onClick={() => {
                  props.onCopyUrl(job.guestUrl);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }}
              >
                {copied ? "คัดลอกแล้ว" : "คัดลอกลิงก์"}
              </button>
            )}
            {staff && (
              <a
                className="txt"
                href={`${props.engineUrl}${job.stripFileUrl}`}
                download={`189_wedding_strip_${job.uuid}.jpg`}
              >
                โหลดไฟล์
              </a>
            )}
          </div>
          <div className="links">
            {props.hasPrev && (
              <button type="button" className="txt" onClick={props.onPrev}>
                ใหม่กว่า
              </button>
            )}
            {props.hasNext && (
              <button type="button" className="txt" onClick={props.onNext}>
                ก่อนหน้านี้
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
