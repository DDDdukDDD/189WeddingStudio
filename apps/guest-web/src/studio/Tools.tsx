import { useState, type ReactNode } from "react";

/** Card tools under the preview. Tapping the open tab folds them away and gives the card the room. */
export function Tools(props: { tabs: Array<[id: string, label: string, body: ReactNode]>; first: string }) {
  const [open, setOpen] = useState<string | null>(() =>
    window.matchMedia("(max-width: 640px)").matches ? null : props.first
  );
  const tap = (id: string) => setOpen((was) => (was === id ? null : id));
  const body = props.tabs.find(([id]) => id === open)?.[2];
  return (
    <div className="panel">
      <div className="tabs">
        {props.tabs.map(([id, label]) => (
          <button type="button" key={id} aria-expanded={id === open} onClick={() => tap(id)}>
            {label}
          </button>
        ))}
      </div>
      {body && <div className="body">{body}</div>}
    </div>
  );
}

/** The same steps as lib/tone.ts, close enough for a thumbnail. */
export const TONES = [
  ["original", "ธรรมชาติ", "none"],
  ["warm", "อุ่น", "sepia(.18) saturate(1.08) brightness(1.03)"],
  ["bw", "ขาวดำ", "grayscale(1) contrast(1.08) brightness(.97)"],
  ["fade", "ฟิล์ม", "saturate(.84) contrast(.92) brightness(1.06)"],
] as const;
type Tone = (typeof TONES)[number][0];

export function TonePicker(props: { photo?: string; value: string; onChange: (t: Tone) => void }) {
  return (
    <div className="tones" role="group" aria-label="โทนสี">
      {TONES.map(([id, label, filter]) => (
        <button
          type="button"
          key={id}
          aria-pressed={props.value === id}
          onClick={() => props.onChange(id)}
        >
          <span>{props.photo && <img src={props.photo} alt="" style={{ filter }} />}</span>
          {label}
        </button>
      ))}
    </div>
  );
}
