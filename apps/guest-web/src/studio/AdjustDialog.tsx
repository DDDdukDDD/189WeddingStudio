import { useState } from "react";
import type { CloudPhotoLab } from "../lib/canvasComposer";
import { CLOUD_TEMPLATES } from "../lib/templates";
import type { Photo } from "./api";
import { Dialog } from "./Dialog";

const PRESET_NAMES: Record<string, string> = {
  natural: "ไม่ปรับ",
  korean: "ผิวนุ่ม",
  bright: "สว่างใส",
  film: "ฟิล์มอุ่น",
};
const SLIDERS = [
  ["brightness", "ความสว่าง", 30],
  ["contrast", "คอนทราสต์", 30],
  ["warmth", "โทนอุ่น", 30],
  ["saturation", "ความสดสี", 50],
  ["softGlow", "ความนุ่ม", 40],
] as const;

interface Words {
  title: string;
  subtitle: string;
  footer: string;
}

export function AdjustDialog(props: {
  templateId: string;
  onTemplate: (id: string) => void;
  fit: "cover" | "contain";
  onFit: (f: "cover" | "contain") => void;
  words: Words;
  onWords: (w: Words) => void;
  lab: CloudPhotoLab;
  onLab: (l: CloudPhotoLab) => void;
  presets: Array<{ id: string; label: string; lab: CloudPhotoLab }>;
  /** Given only to the owner. */
  photo?: Photo;
  onPhoto: (what: "cover" | "delete", p: Photo) => Promise<void>;
  onClose: () => void;
}) {
  const { fit, words, lab, photo } = props;
  const [confirm, setConfirm] = useState(false);
  const word = (key: keyof Words, max: number) => ({
    id: `card-${key}`,
    value: words[key],
    maxLength: max,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      props.onWords({ ...words, [key]: e.target.value }),
  });

  return (
    <Dialog title="ปรับการ์ด" onClose={props.onClose}>
      <div className="stack">
        <div className="frames" role="group" aria-label="กรอบ">
          {CLOUD_TEMPLATES.map((t) => (
            <button
              key={t.id}
              aria-pressed={t.id === props.templateId}
              onClick={() => props.onTemplate(t.id)}
            >
              <img src={t.frameUrl} alt="" />
              {t.name}
            </button>
          ))}
        </div>
        <div className="opts" role="group" aria-label="การวางรูป">
          <button aria-pressed={fit === "cover"} onClick={() => props.onFit("cover")}>
            เต็มกรอบ
          </button>
          <button aria-pressed={fit === "contain"} onClick={() => props.onFit("contain")}>
            เห็นครบทั้งรูป
          </button>
        </div>
        <div className="two">
          <label className="field">
            ชื่อบนการ์ด
            <input {...word("title", 80)} />
          </label>
          <label className="field">
            วันที่
            <input {...word("subtitle", 80)} />
          </label>
        </div>
        <label className="field">
          ข้อความขอบคุณ
          <input {...word("footer", 100)} />
        </label>
        <div>
          <div className="opts" role="group" aria-label="ชุดปรับสี">
            {props.presets.map((p) => (
              <button
                key={p.id}
                aria-pressed={JSON.stringify(p.lab) === JSON.stringify(lab)}
                onClick={() => props.onLab(p.lab)}
              >
                {PRESET_NAMES[p.id] || p.label}
              </button>
            ))}
          </div>
          {SLIDERS.map(([key, label, max]) => (
            <label className="slide" key={key}>
              {label}
              <input
                id={`lab-${key}`}
                type="range"
                min={key === "softGlow" ? 0 : -max}
                max={max}
                value={lab[key]}
                onChange={(e) => props.onLab({ ...lab, [key]: Number(e.target.value) })}
              />
              <span>{lab[key]}</span>
            </label>
          ))}
        </div>
        {photo && (
          <div className="links">
            <button className="txt" onClick={() => void props.onPhoto("cover", photo)}>
              ใช้รูปนี้เป็นปกอัลบั้ม
            </button>
            <button
              className="txt bad"
              onClick={() => (confirm ? void props.onPhoto("delete", photo) : setConfirm(true))}
            >
              {confirm ? "แตะอีกครั้งเพื่อลบถาวร" : "ลบรูปนี้จากงาน"}
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
