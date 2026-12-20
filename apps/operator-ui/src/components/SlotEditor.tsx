import React from "react";
import type { SlotAdjustment } from "@backdrop/shared";

const AXES = [
  ["zoom", "ซูม", 1, 2.2],
  ["offsetX", "ซ้าย ขวา", -1, 1],
  ["offsetY", "บน ล่าง", -1, 1],
] as const;

/** Everything that can be done to the photo in one slot of the card. */
export const SlotEditor: React.FC<{
  index: number;
  count: number;
  value: SlotAdjustment;
  onChange: (adj: SlotAdjustment) => void;
  onMove: (to: number) => void;
  onReplace: () => void;
  onRemove: () => void;
  onDone: () => void;
}> = ({ index, count, value, onChange, onMove, onReplace, onRemove, onDone }) => {
  const contain = value.fit === "contain";
  return (
    <div>
      <h3>{count > 1 ? `รูปที่ ${index + 1}` : "จัดรูป"}</h3>
      <div className="opts" role="group" aria-label="การวางรูป">
        <button type="button" aria-pressed={!contain} onClick={() => onChange({ ...value, fit: "cover" })}>
          เต็มกรอบ
        </button>
        <button
          type="button"
          aria-pressed={contain}
          onClick={() => onChange({ offsetX: 0, offsetY: 0, zoom: 1, fit: "contain" })}
        >
          เห็นครบทั้งรูป
        </button>
      </div>
      {!contain &&
        AXES.map(([key, label, min, max]) => (
          <label className="slide" key={key}>
            {label}
            <input
              id={`slot-${key}`}
              type="range"
              min={min}
              max={max}
              step={0.05}
              value={value[key]}
              onChange={(e) => onChange({ ...value, [key]: Number(e.target.value) })}
            />
            <span>{key === "zoom" ? `${value.zoom.toFixed(1)}×` : ""}</span>
          </label>
        ))}
      <div className="links">
        {index > 0 && (
          <button type="button" className="txt" onClick={() => onMove(index - 1)}>
            เลื่อนขึ้น
          </button>
        )}
        {index < count - 1 && (
          <button type="button" className="txt" onClick={() => onMove(index + 1)}>
            เลื่อนลง
          </button>
        )}
        <button type="button" className="txt" onClick={onReplace}>
          เปลี่ยนรูป
        </button>
        <button type="button" className="txt" onClick={onRemove}>
          เอารูปออก
        </button>
      </div>
      <button type="button" className="go" onClick={onDone}>
        เสร็จ
      </button>
    </div>
  );
};
