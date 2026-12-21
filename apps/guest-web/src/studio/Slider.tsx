import type { CSSProperties } from "react";

/** The coloured part starts at the resting value, so an untouched slider shows none. Double-click puts it back. */
export function Slider(props: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Where the slider sits when nothing has been changed. */
  rest: number;
  /** What to show beside it; by default the signed value. */
  text?: string;
  onChange: (v: number) => void;
}) {
  const { value, min, max, rest } = props;
  const at = (v: number) => (v - min) / (max - min);
  const [a, b] = [at(value), at(rest)];
  return (
    <label className="slide">
      {props.label}
      <input
        id={props.id}
        type="range"
        min={min}
        max={max}
        step={props.step ?? 1}
        value={value}
        style={{ "--from": Math.min(a, b), "--to": Math.max(a, b), "--rest": b } as CSSProperties}
        onChange={(e) => props.onChange(Number(e.target.value))}
        onDoubleClick={() => props.onChange(rest)}
      />
      <span>{props.text ?? (value > 0 ? `+${value}` : value < 0 ? `−${-value}` : "0")}</span>
    </label>
  );
}
