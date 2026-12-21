import { useEffect, useState } from "react";
import { DEFAULT_CROP, type SlotAdjustment } from "../../../../packages/shared/src/crop";
import type { CloudPhotoFilter, CloudPhotoLab } from "../lib/canvasComposer";
import { CLOUD_TEMPLATES } from "../lib/templates";
import type { Photo } from "./api";
import { TonePicker, Tools } from "./Tools";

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
  ["skin", "ผิวเนียน", 100],
] as const;

const AXES = [
  ["zoom", "ซูม", 1, 2.2],
  ["offsetX", "ซ้าย ขวา", -1, 1],
  ["offsetY", "บน ล่าง", -1, 1],
] as const;

interface Words {
  title: string;
  subtitle: string;
  footer: string;
}

export function CardTools(props: {
  templateId: string;
  onTemplate: (id: string) => void;
  fit: "cover" | "contain";
  onFit: (f: "cover" | "contain") => void;
  /** Photos on the card, in slot order, and which part of each one shows. */
  picked: Photo[];
  crops: Record<string, SlotAdjustment>;
  onCrop: (id: string, at: SlotAdjustment) => void;
  tone: CloudPhotoFilter;
  onTone: (t: CloudPhotoFilter) => void;
  words: Words;
  onWords: (w: Words) => void;
  lab: CloudPhotoLab;
  onLab: (l: CloudPhotoLab) => void;
  presets: Array<{ id: string; label: string; lab: CloudPhotoLab }>;
  photo?: Photo;
  canEditEvent: boolean;
  /** Held down: the card shows the photo as it was taken. */
  onCompare: (on: boolean) => void;
  onPhoto: (what: "cover" | "delete", p: Photo) => Promise<void>;
}) {
  const { fit, words, lab, photo } = props;
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setConfirm(false), [photo?.id]);
  const [cropping, setCropping] = useState("");
  const target = props.picked.find((p) => p.id === cropping) || photo;
  const at = (target && props.crops[target.id]) || DEFAULT_CROP;
  const word = (key: keyof Words, max: number) => ({
    id: `card-${key}`,
    value: words[key],
    maxLength: max,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      props.onWords({ ...words, [key]: e.target.value }),
  });

  const frame = (
    <>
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
    </>
  );

  const place = !target ? (
    <p className="mute">แตะรูปก่อน</p>
  ) : (
    <>
      <div className="row">
        <div className="opts" role="group" aria-label="การวางรูป">
          <button aria-pressed={fit === "cover"} onClick={() => props.onFit("cover")}>
            เต็มกรอบ
          </button>
          <button aria-pressed={fit === "contain"} onClick={() => props.onFit("contain")}>
            เห็นครบทั้งรูป
          </button>
        </div>
        {photo && props.canEditEvent && (
          <div className="links">
            <button className="txt small" onClick={() => void props.onPhoto("cover", photo)}>
              ใช้รูปนี้เป็นปกอัลบั้ม
            </button>
            <button
              className="txt small bad"
              onClick={() => (confirm ? void props.onPhoto("delete", photo) : setConfirm(true))}
            >
              {confirm ? "แตะอีกครั้งเพื่อลบถาวร" : "ลบรูปนี้"}
            </button>
          </div>
        )}
      </div>
      {fit === "cover" && (
        <div>
          {props.picked.length > 1 && (
            <div className="opts" role="group" aria-label="รูปที่จะเลื่อน">
              {props.picked.map((p, i) => (
                <button key={p.id} aria-pressed={p.id === target.id} onClick={() => setCropping(p.id)}>
                  รูปที่ {i + 1}
                </button>
              ))}
            </div>
          )}
          {AXES.map(([key, label, min, max]) => (
            <label className="slide" key={key}>
              {label}
              <input
                id={`crop-${key}`}
                type="range"
                min={min}
                max={max}
                step={0.05}
                value={at[key]}
                onChange={(e) => props.onCrop(target.id, { ...at, [key]: Number(e.target.value) })}
              />
              <span>{key === "zoom" ? `${at.zoom.toFixed(1)}×` : ""}</span>
            </label>
          ))}
        </div>
      )}
    </>
  );

  const color = (
    <>
      <TonePicker photo={photo?.thumbUrl} value={props.tone} onChange={props.onTone} />
      <div>
        {SLIDERS.map(([key, label, max]) => (
          <label className="slide" key={key}>
            {label}
            <input
              id={`lab-${key}`}
              type="range"
              min={key === "softGlow" || key === "skin" ? 0 : -max}
              step={key === "skin" ? 10 : 1}
              max={max}
              value={lab[key]}
              onChange={(e) => props.onLab({ ...lab, [key]: Number(e.target.value) })}
            />
            <span>{lab[key]}</span>
          </label>
        ))}
      </div>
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
      <button
        type="button"
        className="txt hold"
        onPointerDown={() => props.onCompare(true)}
        onPointerUp={() => props.onCompare(false)}
        onPointerLeave={() => props.onCompare(false)}
        onPointerCancel={() => props.onCompare(false)}
        onContextMenu={(e) => e.preventDefault()}
      >
        กดค้างดูก่อนปรับ
      </button>
    </>
  );

  const text = (
    <>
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
    </>
  );

  return (
    <Tools
      first="color"
      tabs={[
        ["frame", "กรอบ", frame],
        ["place", "จัดรูป", place],
        ["color", "สี", color],
        ["text", "ข้อความ", text],
      ]}
    />
  );
}
