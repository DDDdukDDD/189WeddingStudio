import { useEffect, useRef, useState, type ReactNode } from "react";
import { ThemePicker } from "./ThemePicker";

const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">{children}</svg>
);

/** A button that opens a small box under it. Closes on Escape or a tap elsewhere. */
function Drop(props: { label: string; face: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div ref={ref} className="drop-menu">
      <button type="button" aria-label={props.label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {props.face}
      </button>
      {open && <div className="status-box">{props.children}</div>}
    </div>
  );
}

const savedName = (key: string) => {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
};

/** Everyone on a role shares one PIN, so the name is only what this device calls the person using it. */
function Account({ role, onSignOut }: { role: string; onSignOut?: () => void }) {
  const key = `189_name_${role}`;
  const [name, setName] = useState(() => savedName(key));
  const shown = name.trim() || role;
  return (
    <Drop
      label={`ผู้ใช้ ${shown}`}
      face={
        <>
          <Icon><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.5 3.5-7 8-7s8 2.5 8 7" /></Icon>
          <span className="wordy">{shown}</span>
        </>
      }
    >
      <h3>{shown}</h3>
      {name.trim() && <p className="small mute">{role}</p>}
      <label className="field">
        ชื่อที่แสดงบนเครื่องนี้
        <input
          id="my-name"
          maxLength={30}
          autoComplete="off"
          placeholder={role}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            try {
              localStorage.setItem(key, e.target.value.trim());
            } catch {}
          }}
        />
      </label>
      <div className="row">
        <a className="txt" href="/manual" target="_blank" rel="noreferrer">
          คู่มือ
        </a>
        {onSignOut && (
          <button type="button" className="txt" onClick={onSignOut}>
            ออกจากระบบ
          </button>
        )}
      </div>
    </Drop>
  );
}

/** Across the top of every team screen: which event on the left, this device and person on the right. */
export function TopBar(props: {
  /** The open event, and anything to say about the connection. */
  children: ReactNode;
  /** Extra buttons before the usual ones. */
  extra?: ReactNode;
  settings?: { current: boolean; alert?: string; onOpen: () => void };
  /** Left out on a guest's screen, which has no person or settings. */
  role?: string;
  onSignOut?: () => void;
}) {
  const { settings, role } = props;
  return (
    <header className="topbar">
      <b aria-hidden="true">189</b>
      <div className="now">{props.children}</div>
      <div className="mine">
        {props.extra}
        {role && (
          <Drop
            label="สีหน้าจอ"
            face={
              <>
                <Icon><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" /></Icon>
                <span className="wordy">สีหน้าจอ</span>
              </>
            }
          >
            <h3>สีหน้าจอของเครื่องนี้</h3>
            <ThemePicker />
          </Drop>
        )}
        {settings && (
          <button
            type="button"
            aria-label={`ตั้งค่า${settings.alert ? ` ${settings.alert}` : ""}`}
            title={settings.alert}
            aria-current={settings.current ? "page" : undefined}
            onClick={settings.onOpen}
          >
            <Icon><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="3" /><circle cx="8" cy="17" r="3" /></Icon>
            <span className="wordy">ตั้งค่า</span>
            {settings.alert && <em />}
          </button>
        )}
        {role && <Account key={role} role={role} onSignOut={props.onSignOut} />}
      </div>
    </header>
  );
}
