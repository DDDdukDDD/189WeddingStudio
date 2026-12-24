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
import { EventSign } from "./EventSign";
import { Login } from "./Login";
import { PhotosPane, type Look } from "./PhotosPane";
import { prepSteps } from "./prep";
import { PrepPane } from "./PrepPane";
import { QrView, type Sent } from "./QrView";
import { Rail, type RailItem } from "./Rail";
import { SentPane } from "./SentPane";
import { SettingsPane, type Health } from "./SettingsPane";
import { ToneFilters } from "./ToneFilters";
import { CameraDialog, useCameraFolder } from "./CameraFolder";
import { Setup } from "./Setup";
import { TopBar } from "./TopBar";

export function StudioPage() {
  const [role, setRole] = useState<Role | null | undefined>(undefined);
  // When the sign-in runs out mid-event, the PIN is asked over the Studio rather than in its place,
  // so the camera keeps its folder and the card keeps its frame. Signing out on purpose clears it.
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    document.title = "189 Wedding Studio";
    api("/auth/me")
      .then((d) => setRole(d.authenticated ? d.role : null))
      .catch(() => setRole(null));
    const out = () => setExpired(true);
    window.addEventListener(SIGNED_OUT, out);
    return () => window.removeEventListener(SIGNED_OUT, out);
  }, []);

  if (role === undefined) return null;
  if (!role) return <Login onDone={setRole} />;
  return (
    <>
      <div style={{ display: expired ? "none" : "contents" }}>
        <Workspace
          role={role}
          onSignOut={() =>
            void api("/auth/logout", "POST")
              .catch(() => {})
              .finally(() => {
                setExpired(false);
                setRole(null);
              })
          }
        />
      </div>
      {expired && (
        <Login
          again
          onDone={(r) => {
            setRole(r);
            setExpired(false);
          }}
        />
      )}
    </>
  );
}

type Tab = "photos" | "sent" | "events" | "prep" | "settings";

function Workspace(props: {
  role: Role;
  onSignOut: () => void;
}) {
  const { role } = props;
  const [tab, setTab] = useState<Tab>("photos");
  const [events, setEvents] = useState<StudioEvent[] | null>(null);
  const [eventId, setEventId] = useState(() => localStorage.getItem("189_event") || "");
  const [zone, setZone] = useState("");
  const [look, setLook] = useState<Look>({ q: "", oldest: false });
  const [find, setFind] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setFind(look.q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [look.q]);
  const [printer, setPrinter] = useState<Printer>({ online: false, state: null });
  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [sent, setSent] = useState<Sent | null>(null);
  const [toast, setToast] = useState("");
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    if (role === "owner") api("/health").then(setHealth).catch(() => {});
  }, [role]);

  const notify = useCallback((msg: string) => setToast(msg), []);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(""), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const open = (events || []).filter((e) => !e.archivedAt);
  const event = open.find((e) => e.id === eventId) || open[0] || null;
  const query = new URLSearchParams({
    ...(zone && { folder: zone }),
    ...(find && { q: find }),
    ...(look.oldest && { sort: "old" }),
  }).toString();
  const photos = useLiveList<Photo>(
    event ? `/events/${event.id}/photos${query ? `?${query}` : ""}` : null,
    "photos"
  );
  const strips = useLiveList<Strip>(event ? `/events/${event.id}/strips` : null, "strips");

  const loadEvents = useCallback(async (quiet = false) => {
    try {
      setEvents((await api("/events")).events);
    } catch (err) {
      if (!quiet) notify((err as Error).message);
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
    // Parts of the day added on another device show up here too.
    const slow = window.setInterval(
      () => document.visibilityState === "visible" && void loadEvents(true),
      30000
    );
    return () => {
      window.clearInterval(timer);
      window.clearInterval(slow);
    };
  }, [loadEvents, loadPrints]);

  // The part being viewed may be renamed or removed on another device.
  const gone = Boolean(zone && event && !event.folders.includes(zone));
  useEffect(() => {
    if (gone) setZone("");
  }, [gone]);

  const choose = (id: string) => {
    localStorage.setItem("189_event", id);
    setEventId(id);
    setZone("");
    setLook({ q: "", oldest: false });
    setSent(null);
  };

  const camera = useCameraFolder(event, photos.refresh);
  const [joining, setJoining] = useState(false);
  const [sign, setSign] = useState(false);

  // New photos are shared as they arrive; this sends the ones taken before the choice was made, or cut off.
  const shareId = event?.shareAll ? event.id : "";
  const waiting = Boolean(shareId) && photos.items.some((p) => !p.share);
  const { change: changePhotos } = photos;
  const { refresh: refreshStrips } = strips;
  useEffect(() => {
    if (!shareId) return;
    let gone = false;
    let timer = 0;
    const send = async () => {
      let next: string | null = null;
      let count = 0;
      try {
        do {
          const d: { shared: number; next: string | null } = await api(
            `/events/${shareId}/share${next ? `?after=${encodeURIComponent(next)}` : ""}`,
            "POST"
          );
          count += d.shared;
          next = d.next;
          if (!gone && count > 12) notify(`ส่งเข้าอัลบั้มแล้ว ${count} รูป`);
        } while (next && !gone);
        if (gone || !count) return;
        changePhotos((p) => (p.share ? p : { ...p, share: "shown" }));
        void refreshStrips();
      } catch {
        if (!gone) timer = window.setTimeout(() => void send(), 30_000);
      }
    };
    void send();
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [shareId, waiting, changePhotos, refreshStrips, notify]);

  const shareAll = async () => {
    if (!event) return;
    try {
      await api(`/events/${event.id}`, "PATCH", { shareAll: true });
      notify("เปิดแล้ว ทุกรูปที่ถ่ายจะขึ้นอัลบั้มเอง");
      await loadEvents();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  if (!events) return null;
  const attention = jobs.filter((j) => j.status === "failed" || j.status === "check").length;
  const view: Tab = !event && role === "owner" && tab !== "settings" && tab !== "prep" ? "events" : tab;
  const go = (t: Tab) => {
    setTab(t);
    setSent(null);
    // Counts and expiry dates may have moved while this screen was open.
    if (t === "events" || t === "prep") void loadEvents();
  };
  const menu: RailItem[] = [
    { id: "photos", icon: "studio", label: "Studio" },
    {
      id: "sent",
      icon: "sent",
      label: `ส่งแล้ว${strips.total ? ` ${strips.total}` : ""}`,
      alert: attention ? `ตรวจพิมพ์ ${attention}` : undefined,
    },
  ];
  if (role === "owner") {
    menu.push({ id: "events", icon: "events", label: "งาน" });
  }
  menu.push({ id: "prep", icon: "prep", label: "เตรียมงาน" });

  const loadDemo = async () => {
    const d = await api("/admin/seed-demo", "POST");
    await loadEvents();
    choose(d.eventId);
    setTab("photos");
  };

  const albumLink = `${window.location.origin}/album/${event?.id}`;
  const copyAlbum = () =>
    navigator.clipboard.writeText(albumLink).then(
      () => notify("คัดลอกลิงก์อัลบั้มแล้ว"),
      () => notify(albumLink)
    );

  return (
    <div className="page team">
      <TopBar
        role={role === "owner" ? "เจ้าของ" : "ผู้ช่วย"}
        settings={
          role === "owner"
            ? {
                current: view === "settings",
                alert: health?.privateBucketBound === false ? "รูปไม่ส่วนตัว" : undefined,
                onOpen: () => go("settings"),
              }
            : undefined
        }
        onSignOut={props.onSignOut}
      >
        {event ? (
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
          <span className="serif which">189 Wedding Studio</span>
        )}
        {photos.offline && (
          <span className="bad small" role="status">
            ออฟไลน์ กำลังต่อใหม่
          </span>
        )}
      </TopBar>
      <Rail items={menu} current={view} onGo={(id) => go(id as Tab)} />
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
            look={look}
            onLook={setLook}
            printer={printer}
            camera={camera}
            active={!sent}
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
          onDemo={loadDemo}
          onChanged={loadEvents}
          notify={notify}
        />
      )}
      {view === "prep" && event && (
        <PrepPane
          eventId={event.id}
          eventName={event.name}
          groups={
            role === "owner"
              ? prepSteps(
                  event,
                  { isPrivate: health?.privateBucketBound !== false, printer, albumLink },
                  go,
                  () => void copyAlbum()
                )
              : []
          }
        >
          <Setup
            live={{
              eventId: event.id,
              eventName: event.name,
              cameraOn: Boolean(camera.on),
              fromCamera: camera.sent,
              photos: photos.total,
              cards: strips.total,
              shareAll: event.shareAll,
              onShareAll: role === "owner" ? () => void shareAll() : undefined,
              onSign: () => setSign(true),
              onCamera: () => setJoining(true),
              onStudio: () => go("photos"),
            }}
          />
          {sign && <EventSign event={event} onClose={() => setSign(false)} />}
          {joining && <CameraDialog camera={camera} onClose={() => setJoining(false)} />}
        </PrepPane>
      )}
      {view === "prep" && !event && (
        <div className="message" style={{ minHeight: 0 }}>
          <h2>สร้างงานแรกก่อน</h2>
          <button className="go fit" onClick={() => go("events")}>
            ไปหน้างาน
          </button>
        </div>
      )}
      {view === "settings" && (
        <SettingsPane
          health={health}
          eventId={event?.id}
          onDemo={loadDemo}
          notify={notify}
        />
      )}
      <ToneFilters />
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
