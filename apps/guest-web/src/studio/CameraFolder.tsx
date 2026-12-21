import { useCallback, useEffect, useRef, useState } from "react";
import type { StudioEvent } from "./api";
import { Dialog } from "./Dialog";
import { preparePhoto, uploadPhoto } from "./upload";

type Dir = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };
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
      const inside = await list(h as Dir, known, depth - 1, `${path}${h.name}/`);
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

/** Watches the folder where the camera program saves, and adds each new photo to the event. */
export function useCameraFolder(event: StudioEvent | undefined, onAdded: () => Promise<unknown>) {
  const [on, setOn] = useState<{ name: string } | null>(null);
  const [sent, setSent] = useState(0);
  const [trouble, setTrouble] = useState("");
  const [ask, setAsk] = useState<{ dir: Dir; pictures: Found[]; raws: string[] } | null>(null);
  const stopRef = useRef<() => void>(() => {});
  const latest = useRef({ into: "", onAdded });
  latest.current = { into: event?.activeFolder || "", onAdded };
  const eventId = event?.id;

  const stop = useCallback(() => stopRef.current(), []);
  // Photos must never slip into another event.
  useEffect(() => {
    setAsk(null);
    return stop;
  }, [eventId, stop]);

  const watch = (dir: Dir, seen: Set<string>, oldRaws: string[]) => {
    if (!eventId) return;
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

    const look = async () => {
      if (busy || over) return;
      busy = true;
      let problem = "";
      try {
        const now = await list(dir, ++round % 10 ? known : undefined);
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
        problem = "เปิดโฟลเดอร์นี้ไม่ได้แล้ว กดเลิกต่อ แล้วเลือกโฟลเดอร์ใหม่";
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
    stopRef.current = () => {
      over = true;
      clock.terminate();
      URL.revokeObjectURL(url);
      window.removeEventListener("beforeunload", stay);
      stopRef.current = () => {};
      setOn(null);
      setTrouble("");
    };
    setSent(0);
    setAsk(null);
    setOn({ name: dir.name });
  };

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
    try {
      const found = await list(dir);
      const before = localStorage.getItem(`189_cam_${eventId}_${dir.name}`);
      // Joined before: photos taken while this page was closed are still new.
      if (before) watch(dir, new Set(JSON.parse(before)), found.raws);
      else if (found.pictures.length) setAsk({ dir, ...found });
      else watch(dir, new Set(), found.raws);
    } catch {
      setTrouble("เปิดโฟลเดอร์นี้ไม่ได้ ลองเลือกใหม่");
    }
  };

  return {
    on,
    sent,
    trouble,
    ask,
    pick,
    stop,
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
