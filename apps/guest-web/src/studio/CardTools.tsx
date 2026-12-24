import { useEffect, useMemo, useState } from "react";
import { DEFAULT_CROP, type SlotAdjustment } from "../../../../packages/shared/src/crop";
import { DEFAULT_CLOUD_LAB, type CloudPhotoFilter, type CloudPhotoLab } from "../lib/canvasComposer";
import { CLOUD_TEMPLATES, getCloudTemplate } from "../lib/templates";
import type { Photo } from "./api";
import { FrameChoices } from "./FrameChoices";
import { Slider } from "./Slider";
import { TonePicker, Tools } from "./Tools";

const SLIDERS = [
  ["brightness", "ความสว่าง", 30],
  ["contrast", "คอนทราสต์", 30],
  ["warmth", "โทนอุ่น", 30],
  ["saturation", "ความสดสี", 50],
  ["softGlow", "ความนุ่ม", 40],
  ["skin", "ผิวเนียน", 100],
] as const;

/** With no frame, the choice has the shape of the photo in use. */
const frames = (photo?: Photo) =>
  CLOUD_TEMPLATES.map((t) => {
    if (t.brand) return { ...t, art: "" };
    if (!t.plain) return { ...t, art: t.frameUrl.replace("frame.png", "thumb.webp") };
    const width = photo?.width || 3;
    const height = photo?.height || 2;
    return { ...t, art: "", canvasWidth: width, canvasHeight: height, strips: [{ photoSlots: [{ x: 0, y: 0, width, height }] }] };
  });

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
  photo?: Photo;
  canEditEvent: boolean;
  /** Held down: the card shows the photo as it was taken. */
  onCompare: (on: boolean) => void;
  onPhoto: (what: "cover" | "delete", p: Photo) => Promise<void>;
  /** The event's colour and logo, shown on the brand frame. */
  accent?: string;
  logo?: string;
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

  const cardPhotos = useMemo(
    () => props.picked.map((p) => ({ src: p.thumbUrl, at: props.crops[p.id] })),
    [props.picked, props.crops]
  );
  const choices = useMemo(() => frames(props.picked[0]), [props.picked]);
  const { plain } = getCloudTemplate(props.templateId);
  const untouched = props.tone === "original" && SLIDERS.every(([k]) => !lab[k]);

  const frame = (
    <FrameChoices
      frames={choices}
      value={props.templateId}
      onChange={props.onTemplate}
      photos={cardPhotos}
      tone={props.tone}
      title={words.title}
      accent={props.accent}
      logo={props.logo}
    />
  );

  const place = !target ? (
    <p className="mute">แตะรูปก่อน</p>
  ) : (
    <>
      <div className="row">
        {plain ? <span className="mute">รูปเต็มใบ ซูมเพื่อตัดขอบได้</span> : <div className="opts" role="group" aria-label="การวางรูป">
          <button aria-pressed={fit === "cover"} onClick={() => props.onFit("cover")}>
            เต็มกรอบ
          </button>
          <button aria-pressed={fit === "contain"} onClick={() => props.onFit("contain")}>
            เห็นครบทั้งรูป
          </button>
        </div>}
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
      {(plain || fit === "cover") && (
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
            <Slider
              key={key}
              id={`crop-${key}`}
              label={label}
              min={min}
              max={max}
              step={0.05}
              rest={DEFAULT_CROP[key]}
              value={at[key]}
              text={key === "zoom" ? `${at.zoom.toFixed(1)}×` : ""}
              onChange={(v) => props.onCrop(target.id, { ...at, [key]: v })}
            />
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
          <Slider
            key={key}
            id={`lab-${key}`}
            label={label}
            min={key === "softGlow" || key === "skin" ? 0 : -max}
            max={max}
            step={key === "skin" ? 10 : 1}
            rest={0}
            value={lab[key]}
            onChange={(v) => props.onLab({ ...lab, [key]: v })}
          />
        ))}
      </div>
      <div className="row">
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
      <button
        type="button"
        className="txt"
        disabled={untouched}
        onClick={() => {
          props.onTone("original");
          props.onLab(DEFAULT_CLOUD_LAB);
        }}
      >
        คืนค่าเดิม
      </button>
      </div>
    </>
  );

  const text = plain ? (
    <p className="mute">แบบไม่มีกรอบจะไม่มีข้อความบนรูป ชื่อบ่าวสาวยังอยู่บนหน้าที่แขกเปิด</p>
  ) : (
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
