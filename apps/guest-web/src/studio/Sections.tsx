import { useState, type ReactNode } from "react";

import { Icon } from "./Icon";

const IDEAS = ["พิธีเช้า", "Backdrop", "งานเย็น", "After-Party"];

export type SectionChange =
  | { action: "add" | "into" | "remove"; name: string }
  | { action: "rename"; name: string; to: string };

/**
 * Parts of the day. An event starts with none; the team adds one when it wants to split photos.
 * Looking at a part never changes where new camera photos go: that has its own control.
 */
export function Sections(props: {
  names: string[];
  current: string;
  onCurrent: (name: string) => void;
  /** Where new photos go; empty means they are not filed under any part. */
  into: string;
  /** Resolves to false when the change was refused, so what was typed is kept. */
  onChange: (change: SectionChange) => Promise<boolean>;
  canEdit: boolean;
  /** Ids picked to move, or null when not moving. */
  moving: string[] | null;
  onMoving: (ids: string[] | null) => void;
  shown: string[];
  onMove: (ids: string[], to: string) => Promise<void>;
  children?: ReactNode;
}) {
  const { names, current, into, moving } = props;
  const [form, setForm] = useState<"add" | "edit" | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const open = (next: "add" | "edit" | null) => {
    setForm(next);
    setText(next === "edit" ? current : "");
    props.onMoving(null);
  };
  const apply = async (change: SectionChange, show: string) => {
    setBusy(true);
    const ok = await props.onChange(change);
    setBusy(false);
    if (!ok) return;
    setForm(null);
    props.onCurrent(show);
  };
  const name = text.trim();

  return (
    <div className="bar">
      <div className="opts" role="group" aria-label="ช่วงของงาน">
        {["", ...names].map((z) => (
          <button
            key={z}
            type="button"
            aria-pressed={current === z}
            onClick={() => {
              props.onCurrent(z);
              if (form === "edit") setForm(null);
            }}
          >
            {z || "ทั้งหมด"}
          </button>
        ))}
        <button type="button" aria-expanded={form === "add"} onClick={() => open(form === "add" ? null : "add")}>
          + เพิ่มช่วง
        </button>
      </div>
      {props.children}

      {form ? (
        <form
          className="line"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name || busy) return;
            if (form === "add") void apply({ action: "add", name }, current);
            else if (name === current) setForm(null);
            else void apply({ action: "rename", name: current, to: name }, name);
          }}
        >
          <input
            id="section-name"
            autoFocus
            maxLength={40}
            aria-label="ชื่อช่วง"
            placeholder="ชื่อช่วง เช่น งานเย็น"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button className="txt" disabled={!name || busy}>
            {form === "add" ? "เพิ่ม" : "บันทึกชื่อ"}
          </button>
          {form === "add" &&
            IDEAS.filter((x) => !names.includes(x)).map((x) => (
              <button
                key={x}
                type="button"
                className="idea"
                disabled={busy}
                onClick={() => void apply({ action: "add", name: x }, current)}
              >
                {x}
              </button>
            ))}
          {form === "edit" && (
            <button
              type="button"
              className="txt bad"
              disabled={busy}
              onClick={() => void apply({ action: "remove", name: current }, "")}
            >
              เลิกแยกช่วงนี้ (รูปยังอยู่)
            </button>
          )}
          <button type="button" className="txt" onClick={() => setForm(null)}>
            ยกเลิก
          </button>
        </form>
      ) : moving ? (
        <div className="line" role="group" aria-label="ย้ายรูป">
          <span>{moving.length ? `${moving.length} รูป ย้ายไป` : "แตะรูปที่จะย้าย"}</span>
          {moving.length > 0 &&
            [...names, ""]
              .filter((x) => x !== current || !x)
              .map((x) => (
                <button
                  key={x}
                  type="button"
                  className="idea"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    await props.onMove(moving, x);
                    setBusy(false);
                  }}
                >
                  {x || "ไม่แยกช่วง"}
                </button>
              ))}
          {moving.length < props.shown.length && (
            <button type="button" className="txt" onClick={() => props.onMoving(props.shown)}>
              เลือกทั้ง {props.shown.length} รูปที่แสดง
            </button>
          )}
          <button type="button" className="txt" onClick={() => props.onMoving(null)}>
            ยกเลิก
          </button>
        </div>
      ) : (
        names.length > 0 && (
          <div className="line">
            <label>
              รูปใหม่เข้า
              <select
                id="section-into"
                value={into}
                disabled={busy}
                onChange={(e) => void props.onChange({ action: "into", name: e.target.value })}
              >
                <option value="">ไม่แยกช่วง</option>
                {names.map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </label>
            {props.shown.length > 0 && (
              <button type="button" className="ico" onClick={() => props.onMoving([])}>
                <Icon name="move" />
                <span className="wordy">ย้ายรูป</span>
              </button>
            )}
            {current && props.canEdit && (
              <button type="button" className="txt" onClick={() => open("edit")}>
                แก้ช่วงนี้
              </button>
            )}
          </div>
        )
      )}
    </div>
  );
}
