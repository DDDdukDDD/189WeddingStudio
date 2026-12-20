const ICONS = {
  studio: <><rect x="3" y="4" width="18" height="16" /><path d="m3 16 5-5 5 5 3-3 5 5" /><circle cx="16" cy="9" r="1.6" /></>,
  sent: <path d="M21 3 10 14M21 3l-7 18-4-7-7-4z" />,
  events: <><rect x="3" y="5" width="18" height="16" /><path d="M3 10h18M8 2v5M16 2v5" /></>,
  prep: <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>,
  settings: <><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="3" /><circle cx="8" cy="17" r="3" /></>,
};

export interface RailItem {
  id: string;
  icon: keyof typeof ICONS;
  label: string;
  /** Something here needs a person. */
  alert?: string;
}

/** Main menu: a column on the left, or a bar at the bottom of upright screens. */
export function Rail(props: { items: RailItem[]; current: string; onGo: (id: string) => void }) {
  return (
    <nav className="rail" aria-label="เมนูหลัก">
      <b aria-hidden="true">189</b>
      {props.items.map((m) => (
        <button
          type="button"
          key={m.id}
          className={m.icon === "settings" ? "end" : undefined}
          aria-current={props.current === m.id ? "page" : undefined}
          onClick={() => props.onGo(m.id)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[m.icon]}</svg>
          {m.label}
          {m.alert && <em>{m.alert}</em>}
        </button>
      ))}
    </nav>
  );
}
