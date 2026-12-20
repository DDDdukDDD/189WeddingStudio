import { useCallback, useEffect, useState } from "react";
import {
  api,
  SIGNED_OUT,
  useLiveList,
  type Photo,
  type Printer,
  type PrintJob,
  type Role,
  type Strip,
  type StudioEvent,
} from "./api";
import { EventsPane } from "./EventsPane";
import { Login } from "./Login";
import { PhotosPane } from "./PhotosPane";
import { QrView, type Sent } from "./QrView";
import { SentPane } from "./SentPane";

export function StudioPage() {
  const [role, setRole] = useState<Role | null | undefined>(undefined);
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem("189_theme");
    return saved ? saved === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  useEffect(() => {
    document.title = "189 Studio";
    api("/auth/me")
      .then((d) => setRole(d.authenticated ? d.role : null))
      .catch(() => setRole(null));
    const out = () => setRole(null);
    window.addEventListener(SIGNED_OUT, out);
    return () => window.removeEventListener(SIGNED_OUT, out);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);

  if (role === undefined) return null;
  if (!role) return <Login onDone={setRole} />;
  return (
    <Workspace
      role={role}
      dark={dark}
      onTheme={() => {
        localStorage.setItem("189_theme", dark ? "light" : "dark");
        setDark(!dark);
      }}
      onSignOut={() =>
        void api("/auth/logout", "POST")
          .catch(() => {})
          .finally(() => setRole(null))
      }
    />
  );
}

type Tab = "photos" | "sent" | "events";

function Workspace(props: {
  role: Role;
  dark: boolean;
  onTheme: () => void;
  onSignOut: () => void;
}) {
  const { role } = props;
  const [tab, setTab] = useState<Tab>("photos");
  const [events, setEvents] = useState<StudioEvent[] | null>(null);
  const [eventId, setEventId] = useState(() => localStorage.getItem("189_event") || "");
  const [zone, setZone] = useState("");
  const [printer, setPrinter] = useState<Printer>({ online: false, state: null });
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [sent, setSent] = useState<Sent | null>(null);
  const [toast, setToast] = useState("");

  const notify = useCallback((msg: string) => setToast(msg), []);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(""), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const open = (events || []).filter((e) => !e.archivedAt);
  const event = open.find((e) => e.id === eventId) || open[0] || null;
  const photos = useLiveList<Photo>(
    event
      ? `/events/${event.id}/photos${zone ? `?folder=${encodeURIComponent(zone)}` : ""}`
      : null,
    "photos"
  );
  const strips = useLiveList<Strip>(event ? `/events/${event.id}/strips` : null, "strips");

  const loadEvents = useCallback(async () => {
    try {
      setEvents((await api("/events")).events);
    } catch (err) {
      notify((err as Error).message);
      setEvents((old) => old ?? []);
    }
  }, [notify]);

  const loadPrints = useCallback(async () => {
    try {
      const [p, q] = await Promise.all([api("/bridge/status"), api("/print-queue")]);
      setPrinter(p);
      setJobs(q.jobs);
    } catch {
      setPrinter((p) => ({ ...p, online: false }));
    }
  }, []);

  useEffect(() => {
    void loadEvents();
    void loadPrints();
    const timer = window.setInterval(
      () => document.visibilityState === "visible" && void loadPrints(),
      8000
    );
    return () => window.clearInterval(timer);
  }, [loadEvents, loadPrints]);

  const choose = (id: string) => {
    localStorage.setItem("189_event", id);
    setEventId(id);
    setZone("");
    setSent(null);
  };

  if (!events) return null;
  const attention = jobs.filter((j) => j.status === "failed" || j.status === "check").length;
  const view: Tab = !event && role === "owner" ? "events" : tab;
  const go = (t: Tab) => {
    setTab(t);
    setSent(null);
    // Counts and expiry dates may have moved while this screen was open.
    if (t === "events") void loadEvents();
  };
  const tabs: Array<[Tab, string]> = [
    ["photos", "รูป"],
    [
      "sent",
      `ส่งแล้ว${strips.total ? ` ${strips.total}` : ""}${attention ? ` · ตรวจพิมพ์ ${attention}` : ""}`,
    ],
  ];
  if (role === "owner") tabs.push(["events", "งาน"]);

  return (
    <div className="page team">
      <header>
        {open.length > 0 ? (
          <select
            id="event"
            className="which"
            aria-label="งานที่กำลังทำ"
            value={event?.id}
            onChange={(e) => choose(e.target.value)}
          >
            {open.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        ) : (
          <div className="serif which">189 Studio</div>
        )}
        {photos.offline && (
          <span className="bad small" role="status">
            ออฟไลน์ กำลังต่อใหม่
          </span>
        )}
        <nav className="opts" aria-label="หน้าหลัก">
          {tabs.map(([id, label]) => (
            <button key={id} aria-current={view === id ? "page" : undefined} onClick={() => go(id)}>
              {label}
            </button>
          ))}
        </nav>
        <button className="small mute" onClick={props.onTheme}>
          {props.dark ? "จอสว่าง" : "จอมืด"}
        </button>
        <button className="small mute" onClick={props.onSignOut}>
          ออก
        </button>
      </header>

      {sent && event && (
        <QrView
          sent={sent}
          eventId={event.id}
          onNext={() => setSent(null)}
          nextLabel={view === "photos" ? "รูปถัดไป" : "กลับ"}
        />
      )}
      {/* Stays mounted behind the QR so tone, frame and text carry over to the next guest. */}
      {view === "photos" && event && (
        <div style={{ display: sent ? "none" : "contents" }}>
          <PhotosPane
            key={event.id}
            event={event}
            role={role}
            photos={photos}
            zone={zone}
            onZone={setZone}
            printer={printer}
            notify={notify}
            onSent={(s) => {
              setSent(s);
              void strips.refresh();
              if (s.printing) void loadPrints();
            }}
            onEventChanged={loadEvents}
          />
        </div>
      )}
      {view === "photos" && !event && (
        <div className="message" style={{ minHeight: 0 }}>
          <h2>ยังไม่มีงาน</h2>
          <p className="mute">ให้เจ้าของสตูดิโอสร้างงานก่อน</p>
          <button className="txt" onClick={() => void loadEvents()}>
            ตรวจอีกครั้ง
          </button>
        </div>
      )}
      {view === "sent" && !sent && (
        <SentPane
          strips={strips}
          jobs={jobs}
          printer={printer}
          onOpen={setSent}
          onJobsChanged={loadPrints}
          notify={notify}
        />
      )}
      {view === "events" && (
        <EventsPane
          events={events}
          current={event?.id}
          onOpen={(id) => {
            choose(id);
            setTab("photos");
          }}
          onChanged={loadEvents}
          notify={notify}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
