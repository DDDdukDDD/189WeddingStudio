import { useState, type ReactNode } from "react";

export interface PrepStep {
  id: string;
  title: string;
  /** What the system sees now, or what to do next. */
  detail: string;
  /** Found out by the system. Leave out for things only a person can confirm: those get a tick box. */
  done?: boolean;
  optional?: boolean;
  action?: { label: string; onClick: () => void };
}
export type PrepGroup = [title: string, steps: PrepStep[]];

/** Ticks are kept per event on this device. */
function useTicks(eventId: string) {
  const key = `189_prep_${eventId}`;
  const read = (): string[] => {
    try {
      return JSON.parse(localStorage.getItem(key) || "[]");
    } catch {
      return [];
    }
  };
  const [kept, setKept] = useState({ key, ticked: read() });
  const ticked = kept.key === key ? kept.ticked : read();
  const tick = (id: string) => {
    const next = ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id];
    setKept({ key, ticked: next });
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {}
  };
  return { tick, isDone: (s: PrepStep) => s.done ?? ticked.includes(s.id) };
}

function Rows({ steps, tick, isDone }: { steps: PrepStep[] } & ReturnType<typeof useTicks>) {
  return (
    <ul className="list">
      {steps.map((s) => {
        const words = (
          <span>
            <b>{s.title}</b>
            <span className="mute">{s.detail}</span>
          </span>
        );
        return (
          <li key={s.id}>
            {s.done === undefined ? (
              <label>
                <input type="checkbox" checked={isDone(s)} onChange={() => tick(s.id)} />
                {words}
              </label>
            ) : (
              <div>
                <i
                  className={s.done ? "ok" : undefined}
                  role="img"
                  aria-label={s.done ? "พร้อม" : s.optional ? "ไม่บังคับ" : "ยังไม่พร้อม"}
                >
                  {s.done ? "✓" : ""}
                </i>
                {words}
              </div>
            )}
            {s.action && (
              <button type="button" className="txt" onClick={s.action.onClick}>
                {s.action.label}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export const PrepList = ({ eventId, steps }: { eventId: string; steps: PrepStep[] }) => (
  <Rows steps={steps} {...useTicks(eventId)} />
);

/** For the person setting up: how to set up, what is ready, and one full rehearsal before guests arrive. */
export function PrepPane(props: { eventId: string; eventName: string; groups: PrepGroup[]; children?: ReactNode }) {
  const ticks = useTicks(props.eventId);
  return (
    <div className="pane prep">
      <h1>เตรียมงาน</h1>
      <p className="mute">{props.eventName}</p>
      {props.children}
      {props.groups.map(([title, steps]) => {
        const left = steps.filter((s) => !s.optional && !ticks.isDone(s)).length;
        return (
          <section key={title}>
            <div className="row">
              <h2>{title}</h2>
              <span className="mute">{left ? `เหลือ ${left} ข้อ` : "ครบแล้ว"}</span>
            </div>
            <Rows steps={steps} {...ticks} />
          </section>
        );
      })}
    </div>
  );
}
