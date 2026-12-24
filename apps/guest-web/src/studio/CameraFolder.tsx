import { useCallback, useEffect, useRef, useState } from "react";
import type { StudioEvent } from "./api";
import { Dialog } from "./Dialog";
import { preparePhoto, uploadPhoto } from "./upload";

type Dir = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>;
  queryPermission?(o: { mode: "read" }): Promise<PermissionState>;
  requestPermission?(o: { mode: "read" }): Promise<PermissionState>;
};
type Found = { key: string; handle: FileSystemFileHandle; size: number; at: number };

const PICTURE = /\.(jpe?g|png|webp)$/i;
const RAW = /\.(cr[23]|arw|nef|nrw|raf|dng|rw2|orf)$/i;

/** Camera programs often make a folder per day inside the one they are given. */
async function list(dir: Dir, known?: Set<string>, depth = 2, path = ""): Promise<{ pictures: Found[]; raws: string[] }> {
  const pictures: Found[] = [];
  const raws: string[] = [];
  for await (const h of dir.values()) {
    if (h.kind === "directory") {
      if (depth === 0) continue;
      // A folder inside may be made, renamed or removed while we look; the next look finds it.
      const inside = await list(h as Dir, known, depth - 1, `${path}${h.name}/`).catch(() => null);
      if (!inside) continue;
      pictures.push(...inside.pictures);
      raws.push(...inside.raws);
    } else if (PICTURE.test(h.name)) {
      if (known?.has(path + h.name)) continue;
      // The camera program may rename or remove a file while we look.
      const f = await (h as FileSystemFileHandle).getFile().catch(() => null);
      if (f) pictures.push({ key: `${path}${h.name}|${f.lastModified}`, handle: h as FileSystemFileHandle, size: f.size, at: f.lastModified });
    } else if (RAW.test(h.name)) raws.push(path + h.name);
  }
  return { pictures: pictures.sort((a, b) => a.at - b.at), raws };
}

const canWatch = "showDirectoryPicker" in window;

/**
 * The chosen folder is kept in this browser, so a reload, a tab Chrome put to sleep or signing in again
 * needs at most one tap to carry on, not a hunt for the folder.
 */
type Saved = { dir: Dir; eventId: string };
const STORE = "189-camera";
function db(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(STORE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("folder");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function remembered(): Promise<Saved | null> {
  try {
    const d = await db();
    return await new Promise((ok) => {
      const r = d.transaction("folder").objectStore("folder").get("camera");
      r.onsuccess = () => ok((r.result as Saved) || null);
      r.onerror = () => ok(null);
    });
  } catch {
    return null;
  }
}
async function remember(saved: Saved | null) {
  try {
    const d = await db();
    const t = d.transaction("folder", "readwrite").objectStore("folder");
    if (saved) t.put(saved, "camera");
    else t.delete("camera");
  } catch {}
}
const allowed = async (dir: Dir) => (dir.queryPermission ? (await dir.queryPermission({ mode: "read" })) === "granted" : true);

/** Watches the folder where the camera program saves, and adds each new photo to the event. */
export function useCameraFolder(event: StudioEvent | undefined, onAdded: () => Promise<unknown>) {
  const [on, setOn] = useState<{ name: string } | null>(null);
  const [sent, setSent] = useState(0);
  const [trouble, setTrouble] = useState("");
  const [ask, setAsk] = useState<{ dir: Dir; pictures: Found[]; raws: string[] } | null>(null);
  /** The folder used last time, when it is not being watched now. */
  const [before, setBefore] = useState<Dir | null>(null);
  /** The page opened again while this event's camera was on, and the browser wants a tap to carry on. */
  const [cutOff, setCutOff] = useState(false);
  /** The camera box shows itself once per page opening, not every time the Studio comes back. */
  const [shown, setShown] = useState(false);
  const stopRef = useRef<() => void>(() => {});
  const latest = useRef({ into: "", onAdded });
  latest.current = { into: event?.activeFolder || "", onAdded };
  const eventId = event?.id;
  // Counts each event switch, so an answer that arrives late never starts watching for the wrong event.
  const turn = useRef(0);

  // Only one tab of this browser watches the camera, or every photo would be sent twice.
  const hold = useRef<(() => void) | null>(null);
  const watching = useRef(false);
  /** Gives the camera back to other tabs when this one ended up not watching. */
  const letGo = () => {
    if (watching.current) return;
    hold.current?.();
    hold.current = null;
  };
  const claim = (): Promise<boolean> => {
    if (hold.current || !navigator.locks) return Promise.resolve(true);
    return new Promise((ok) => {
      void navigator.locks
        .request("189-camera", { ifAvailable: true }, (lock) => {
          if (!lock) return ok(false);
          ok(true);
          return new Promise<void>((release) => (hold.current = release));
        })
        .catch(() => ok(true));
    });
  };
  const stop = useCallback(() => {
    stopRef.current();
    hold.current?.();
    hold.current = null;
  }, []);

  const watch = (dir: Dir, seen: Set<string>, oldRaws: string[]) => {
    if (!eventId) return;
    stopRef.current();
    void remember({ dir, eventId });
    const key = `189_cam_${eventId}_${dir.name}`;
    const keep = () => {
      try {
        localStorage.setItem(key, JSON.stringify([...seen]));
      } catch {}
    };
    keep();
    const sizes = new Map<string, number>();
    const tries = new Map<string, number>();
    const raws = new Set(oldRaws);
    // Opening thousands of files every time is slow, so photos already sent are skipped by name.
    // Now and then all are opened: a camera may use an old name for a new photo.
    const known = new Set([...seen].map((k) => k.slice(0, k.lastIndexOf("|"))));
    let round = 0;
    let busy = false;
    let over = false;
    let count = 0;
    let misses = 0;

    const look = async () => {
      if (busy || over) return;
      busy = true;
      let problem = "";
      try {
        const now = await list(dir, ++round % 10 ? known : undefined);
        misses = 0;
        for (const p of now.pictures) {
          if (over) return;
          if (seen.has(p.key)) continue;
          // Wait until the camera program has finished writing.
          if (!p.size || sizes.get(p.key) !== p.size) {
            sizes.set(p.key, p.size);
            continue;
          }
          let ready;
          try {
            ready = await preparePhoto(await p.handle.getFile());
          } catch {
            const n = (tries.get(p.key) || 0) + 1;
            tries.set(p.key, n);
            if (n >= 5) problem = `เปิดไฟล์ ${p.handle.name} ไม่ได้`;
            continue;
          }
          if (over) return;
          try {
            await uploadPhoto(eventId, ready, latest.current.into);
          } catch {
            problem = "ส่งรูปขึ้นไม่ได้ กำลังลองใหม่เอง ดูว่าเครื่องนี้มีเน็ต";
            break;
          }
          seen.add(p.key);
          known.add(p.key.slice(0, p.key.lastIndexOf("|")));
          keep();
          setSent(++count);
          await latest.current.onAdded();
        }
        if (!problem && count === 0 && now.raws.some((r) => !raws.has(r)) && now.pictures.every((p) => seen.has(p.key))) {
          problem = "กล้องส่งมาแต่ไฟล์ RAW ตั้งกล้องเป็น RAW+JPG แล้วถ่ายใหม่";
        }
      } catch {
        if (over) return;
        if (!(await allowed(dir).catch(() => true))) {
          // The browser took back its permission: one tap gives it again.
          stopRef.current();
          setBefore(dir);
          setTrouble("เบราว์เซอร์ขออนุญาตโฟลเดอร์อีกครั้ง กด “ต่อกล้อง” แล้วกดอนุญาต");
          return;
        }
        // A camera program busy writing can make one look fail. Only a lasting problem is worth telling.
        if (++misses >= 4) problem = `อ่านโฟลเดอร์ ${dir.name} ไม่ได้ กำลังลองใหม่เอง ถ้ายังไม่หาย ดูว่าโปรแกรมกล้องยังเปิดอยู่`;
      } finally {
        busy = false;
        if (!over) setTrouble(problem);
      }
    };

    // The camera program usually covers this window, and browsers slow down timers of covered pages.
    // A worker's timer keeps going.
    const url = URL.createObjectURL(new Blob(["setInterval(()=>postMessage(0),1500)"], { type: "text/javascript" }));
    const clock = new Worker(url);
    clock.onmessage = () => void look();
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    watching.current = true;
    stopRef.current = () => {
      over = true;
      watching.current = false;
      clock.terminate();
      URL.revokeObjectURL(url);
      window.removeEventListener("beforeunload", stay);
      stopRef.current = () => {};
      setOn(null);
      setTrouble("");
    };
    setSent(0);
    setAsk(null);
    setBefore(null);
    setCutOff(false);
    setTrouble("");
    setOn({ name: dir.name });
    void look();
  };

  const start = async (dir: Dir, at: number) => {
    if (!(await claim())) {
      if (at !== turn.current) return;
      setBefore(dir);
      setTrouble("กล้องต่ออยู่ในอีกแท็บหนึ่งแล้ว ใช้แท็บนั้น หรือปิดแท็บนั้นก่อนแล้วกดต่อที่นี่");
      return;
    }
    try {
      const found = await list(dir);
      if (at !== turn.current) return letGo();
      const old = localStorage.getItem(`189_cam_${eventId}_${dir.name}`);
      // Joined before: photos taken while this page was closed are still new.
      if (old) watch(dir, new Set(JSON.parse(old)), found.raws);
      else if (found.pictures.length) setAsk({ dir, ...found });
      else watch(dir, new Set(), found.raws);
    } catch {
      letGo();
      if (at !== turn.current) return;
      setBefore(dir);
      setTrouble("เปิดโฟลเดอร์นี้ไม่ได้ ดูว่าโปรแกรมกล้องยังเปิดอยู่ หรือเลือกโฟลเดอร์ใหม่");
    }
  };

  // Photos must never slip into another event. On opening the page, the folder used for this event
  // carries on by itself when the browser still allows it; otherwise it waits for one tap.
  useEffect(() => {
    const at = ++turn.current;
    setAsk(null);
    setBefore(null);
    setCutOff(false);
    if (eventId && canWatch) {
      void remembered().then(async (saved) => {
        if (!saved || at !== turn.current) return;
        if (saved.eventId === eventId && (await allowed(saved.dir).catch(() => false))) {
          if (at === turn.current) await start(saved.dir, at);
        } else if (at === turn.current) {
          setBefore(saved.dir);
          setCutOff(saved.eventId === eventId);
        }
      });
    }
    return () => {
      turn.current++;
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, stop]);

  const pick = async () => {
    let dir: Dir;
    try {
      dir = await (window as unknown as { showDirectoryPicker(o: object): Promise<Dir> }).showDirectoryPicker({
        id: "camera",
        mode: "read",
      });
    } catch {
      return; // Closed without choosing.
    }
    await start(dir, turn.current);
  };

  /** Carries on with the folder used last time, asking the browser again if it needs to. */
  const resume = async () => {
    const dir = before;
    if (!dir) return;
    const at = turn.current;
    try {
      const ok = (await allowed(dir)) || (dir.requestPermission && (await dir.requestPermission({ mode: "read" })) === "granted");
      if (!ok) {
        setTrouble("ยังไม่ได้อนุญาต กดอีกครั้งแล้วเลือก “อนุญาต”");
        return;
      }
    } catch {
      setTrouble("หาโฟลเดอร์เดิมไม่เจอ กดเลือกโฟลเดอร์ใหม่");
      return;
    }
    await start(dir, at);
  };

  return {
    on,
    sent,
    trouble,
    ask,
    before: before && !on ? before.name : "",
    cutOff: cutOff && Boolean(before) && !on,
    popUp: cutOff && !shown && Boolean(before) && !on,
    poppedUp: () => setShown(true),
    pick,
    resume,
    /** The person chose to stop: the folder is forgotten too, so it does not join again by itself. */
    stop: () => {
      stop();
      setBefore(null);
      void remember(null);
    },
    answer: (all: boolean) =>
      ask && watch(ask.dir, new Set(all ? [] : ask.pictures.map((p) => p.key)), ask.raws),
  };
}

export type CameraFolder = ReturnType<typeof useCameraFolder>;

export function CameraDialog({ camera, onClose }: { camera: CameraFolder; onClose: () => void }) {
  const { on, ask, trouble } = camera;
  return (
    <Dialog title={on ? "กล้องต่ออยู่" : "ต่อกล้อง"} onClose={onClose}>
      <div className="stack cam">
        {on ? (
          <>
            <p>
              ถ่ายได้เลย รูปใหม่จะขึ้นเอง ย่อหน้านี้ได้ แต่อย่าปิด
            </p>
            <p className="mute">
              โฟลเดอร์ {on.name} · รับแล้ว {camera.sent} รูป
            </p>
          </>
        ) : ask ? (
          <>
            <p>
              ในโฟลเดอร์ {ask.dir.name} มีรูปอยู่แล้ว {ask.pictures.length} รูป จะเอาเข้างานนี้ด้วยไหม
            </p>
            <button className="go" onClick={() => camera.answer(false)}>
              เอาเฉพาะรูปที่ถ่ายใหม่
            </button>
            <button className="txt" onClick={() => camera.answer(true)}>
              เอารูปที่มีอยู่ด้วย
            </button>
          </>
        ) : canWatch && camera.before ? (
          <>
            <p>
              {camera.cutOff ? "หน้านี้เพิ่งเปิดใหม่ กล้องจึงหลุด กดปุ่มด้านล่างเพื่อต่อเหมือนเดิม" : "ต่อโฟลเดอร์เดิมได้เลย"} รูปที่ถ่ายไว้ระหว่างนั้นจะขึ้นมาเอง
              ถ้าเบราว์เซอร์ถาม ให้กดอนุญาต (ถ้ามีให้เลือกแบบอนุญาตทุกครั้ง ครั้งหน้าจะต่อเองเลย)
            </p>
            <button className="go" onClick={() => void camera.resume()}>
              ต่อโฟลเดอร์เดิม “{camera.before}”
            </button>
            <button className="txt" onClick={() => void camera.pick()}>
              เลือกโฟลเดอร์อื่น
            </button>
          </>
        ) : canWatch ? (
          <>
            <p>ต่อครั้งเดียว จากนั้นถ่ายแล้วรูปขึ้นจอนี้เอง ไม่ต้องก๊อปรูป</p>
            <ol>
              <li>เสียบสายกล้องเข้าคอม แล้วเปิดโปรแกรมของกล้อง</li>
              <li>ตั้งให้โปรแกรมนั้นเก็บรูปไว้ในโฟลเดอร์หนึ่งบนคอม เช่น “รูปวันนี้”</li>
              <li>กดปุ่มด้านล่าง เลือกโฟลเดอร์เดียวกัน ถ้าเบราว์เซอร์ถาม ให้กดอนุญาต</li>
            </ol>
            <button className="go" onClick={() => void camera.pick()}>
              เลือกโฟลเดอร์ของกล้อง
            </button>
          </>
        ) : (
          <p>เบราว์เซอร์นี้รับรูปจากกล้องเองไม่ได้ เปิดหน้านี้ใน Chrome หรือ Edge บนคอม แล้วกด “ต่อกล้อง” อีกครั้ง</p>
        )}
        {trouble && (
          <p className="bad" role="alert">
            {trouble}
          </p>
        )}
        <div className="row">
          <a className="txt" href="/start?mode=backdrop&step=3" target="_blank" rel="noreferrer">
            ดูวิธีทีละขั้น
          </a>
          {on && (
            <button className="txt" onClick={camera.stop}>
              เลิกต่อกล้อง
            </button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
