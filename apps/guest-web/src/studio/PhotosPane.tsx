import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  composeStripInBrowser,
  DEFAULT_CLOUD_LAB,
  generateShortUuid,
  previewCard,
  type CloudPhotoFilter,
} from "../lib/canvasComposer";
import { getCloudTemplate } from "../lib/templates";
import {
  api,
  ApiError,
  type Photo,
  type Printer,
  type Role,
  type StudioEvent,
  type useLiveList,
} from "./api";
import { CameraDialog, type CameraFolder } from "./CameraFolder";
import { CardTools } from "./CardTools";
import { EventSign } from "./EventSign";
import { FadeImage } from "./FadeImage";
import { Icon } from "./Icon";
import { usePhotoKeys } from "./keys";
import { LoadMore } from "./LoadMore";
import { PhotoRows } from "./PhotoRows";
import { Progress } from "./Progress";
import type { SlotAdjustment } from "../../../../packages/shared/src/crop";
import type { Sent } from "./QrView";
import { Sections, type SectionChange } from "./Sections";
import { printerText } from "./SentPane";
import { UndoButtons, useUndo } from "./Undo";
import { preparePhoto, uploadPhoto } from "./upload";

/** Which photos are listed, and in what order. */
export interface Look {
  q: string;
  oldest: boolean;
}

/**
 * The frame and colour chosen for the next guest. Kept in this browser per event, so a reload or signing in
 * again does not send the team back to the event's default frame. `base` is the event's own frame when this
 * was saved: if the owner has since given the event a new frame, that one wins.
 */
interface CardLook {
  base: string;
  templateId: string;
  fit: "cover" | "contain";
  tone: CloudPhotoFilter;
  lab: typeof DEFAULT_CLOUD_LAB;
}
const lookKey = (eventId: string) => `189_card_${eventId}`;
function savedLook(event: StudioEvent): CardLook {
  const plain: CardLook = { base: event.templateId, templateId: event.templateId, fit: "cover", tone: "original", lab: DEFAULT_CLOUD_LAB };
  try {
    const was = JSON.parse(localStorage.getItem(lookKey(event.id)) || "null") as Partial<CardLook> | null;
    if (!was || was.base !== event.templateId) return plain;
    return {
      base: event.templateId,
      templateId: was.templateId && getCloudTemplate(was.templateId).id === was.templateId ? was.templateId : event.templateId,
      fit: was.fit === "contain" ? "contain" : "cover",
      tone: typeof was.tone === "string" ? was.tone : "original",
      lab: { ...DEFAULT_CLOUD_LAB, ...(was.lab && typeof was.lab === "object" ? was.lab : {}) },
    };
  } catch {
    return plain;
  }
}

export function PhotosPane(props: {
  event: StudioEvent;
  role: Role;
  photos: ReturnType<typeof useLiveList<Photo>>;
  zone: string;
  onZone: (z: string) => void;
  look: Look;
  onLook: (l: Look) => void;
  printer: Printer;
  camera: CameraFolder;
  /** False while the QR covers this screen. */
  active: boolean;
  notify: (m: string) => void;
  onSent: (s: Sent) => void;
  onEventChanged: () => Promise<void>;
}) {
  const { event, photos, zone, look, notify, printer } = props;
  const [picked, setPicked] = useState<Photo[]>([]);
  const [kept] = useState(() => savedLook(event));
  const [templateId, setTemplateId] = useState(kept.templateId);
  const [fit, setFit] = useState<"cover" | "contain">(kept.fit);
  const [crops, setCrops] = useState<Record<string, SlotAdjustment>>({});
  const [tone, setTone] = useState<CloudPhotoFilter>(kept.tone);
  const [lab, setLab] = useState(kept.lab);
  const [words, setWords] = useState({
    title: event.title || event.name,
    subtitle: event.subtitle || event.dateText,
    footer: event.footerText,
  });
  const [print, setPrint] = useState(false);
  const [copies, setCopies] = useState(1);
  const [preview, setPreview] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [comparing, setComparing] = useState(false);
  const [finding, setFinding] = useState(false);
  const [joining, setJoining] = useState(false);
  const [sign, setSign] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [failed, setFailed] = useState<File[]>([]);
  const [moving, setMoving] = useState<string[] | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // The page opened again mid-event and the camera needs a tap: show that straight away.
  const { popUp, poppedUp } = props.camera;
  useEffect(() => {
    if (!popUp || !window.matchMedia("(pointer: fine)").matches) return;
    setJoining(true);
    poppedUp();
  }, [popUp, poppedUp]);
  const cameraInput = useRef<HTMLInputElement>(null);

  const template = useMemo(() => getCloudTemplate(templateId), [templateId]);
  const need = template.photosRequired;
  const canPrint = printer.online;
  const first = picked[0];
  // The list knows best whether guests see it; the picked copy may be older.
  const last = picked[picked.length - 1];
  const chosen = last && (photos.items.find((p) => p.id === last.id) ?? last);
  const wide = template.plain
    ? (first?.width || 3) > (first?.height || 2)
    : template.layoutMode === "postcard" && template.canvasWidth > template.canvasHeight;

  // Edits made on the events screen reach the card. Only a real change of the event's frame replaces
  // the one chosen here.
  const eventFrame = useRef(event.templateId);
  useEffect(() => {
    if (eventFrame.current !== event.templateId) {
      eventFrame.current = event.templateId;
      setTemplateId(event.templateId);
    }
    setWords({
      title: event.title || event.name,
      subtitle: event.subtitle || event.dateText,
      footer: event.footerText,
    });
  }, [event.templateId, event.title, event.name, event.subtitle, event.dateText, event.footerText]);

  useEffect(() => {
    try {
      const look: CardLook = { base: event.templateId, templateId, fit, tone, lab };
      localStorage.setItem(lookKey(event.id), JSON.stringify(look));
    } catch {}
  }, [event.id, event.templateId, templateId, fit, tone, lab]);

  const history = useUndo({ templateId, fit, crops, tone, lab, words }, (was) => {
    setTemplateId(was.templateId);
    setPicked((p) => p.slice(-getCloudTemplate(was.templateId).photosRequired));
    setFit(was.fit);
    setCrops(was.crops);
    setTone(was.tone);
    setLab(was.lab);
    setWords(was.words);
  });

  // Closing the page now would leave photos behind.
  useEffect(() => {
    if (!progress) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [progress]);

  // Start with the newest photo so a card is ready to send at once.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || photos.items.length === 0) return;
    started.current = true;
    setPicked(photos.items.slice(0, need));
  }, [photos.items, need]);

  const cardInput = useMemo(
    () => ({
      template,
      photoUrls: picked.map((p) => p.url),
      fit,
      crops: picked.map((p) => crops[p.id]),
      filter: tone,
      photoLab: lab,
      branding: {
        showCustomText: true,
        title: words.title,
        subtitle: words.subtitle,
        footerText: words.footer,
        watermarkText: event.watermarkEnabled ? event.studioCredit : "",
        accent: event.themeAccent,
        logoUrl: event.logoCardUrl,
      },
    }),
    [template, picked, fit, crops, tone, lab, words, event.watermarkEnabled, event.studioCredit, event.themeAccent, event.logoCardUrl]
  );

  useEffect(() => {
    setPreviewError("");
    if (cardInput.photoUrls.length === 0) {
      setPreview("");
      return;
    }
    let gone = false;
    const t = window.setTimeout(() => {
      previewCard({
        ...cardInput,
        ...(comparing && { filter: "original" as const, photoLab: DEFAULT_CLOUD_LAB }),
        guestUrl: `${window.location.origin}/p/preview`,
      })
        .then((url) => !gone && setPreview(url))
        .catch(() => !gone && setPreviewError("เปิดรูปนี้ไม่ได้ ลองเลือกรูปอื่น"));
    }, 120);
    return () => {
      gone = true;
      window.clearTimeout(t);
    };
  }, [cardInput, comparing]);

  const refile = (fix: (p: Photo) => Photo) => {
    photos.change(fix);
    setPicked((old) => old.map(fix));
  };

  const changeSections = async (c: SectionChange) => {
    try {
      await api(`/events/${event.id}/sections`, "POST", c);
      if (c.action === "rename" || c.action === "remove") {
        const next = c.action === "rename" ? c.to : "";
        refile((p) => (p.folder === c.name ? { ...p, folder: next } : p));
      }
      await props.onEventChanged();
      if (c.action === "add") notify(`เพิ่ม “${c.name}” แล้ว รูปใหม่จะเข้าช่วงนี้`);
      if (c.action === "into") notify(c.name ? `รูปใหม่จะเข้า “${c.name}”` : "รูปใหม่จะไม่แยกช่วง");
      return true;
    } catch (err) {
      notify((err as Error).message);
      return false;
    }
  };

  const movePhotos = async (ids: string[], to: string) => {
    try {
      await api(`/events/${event.id}/photos/move`, "POST", { ids, folder: to });
      refile((p) => (ids.includes(p.id) ? { ...p, folder: to } : p));
      setMoving(null);
      notify(to ? `ย้าย ${ids.length} รูปไป “${to}” แล้ว` : `ย้าย ${ids.length} รูปออกจากช่วงแล้ว`);
      await refresh();
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const toggle = (p: Photo) => {
    if (moving) {
      setMoving(moving.includes(p.id) ? moving.filter((x) => x !== p.id) : [...moving, p.id]);
      return;
    }
    setPicked((old) => {
      if (need === 1) return [p];
      if (old.some((x) => x.id === p.id)) return old.filter((x) => x.id !== p.id);
      return [...old, p].slice(-need);
    });
  };

  const send = async () => {
    setBusy(true);
    try {
      // A code clash is nearly impossible, but the QR is baked into the card, so retry with a new one.
      for (let attempt = 0; ; attempt++) {
        const uuid = generateShortUuid();
        const card = await composeStripInBrowser({
          ...cardInput,
          guestUrl: `${window.location.origin}/p/${uuid}?openExternalBrowser=1`,
        });
        const fd = new FormData();
        fd.append("uuid", uuid);
        fd.append("templateId", template.id);
        fd.append("folder", picked[0]?.folder || "");
        fd.append("filter", tone);
        fd.append("printNow", String(print && canPrint));
        fd.append("copies", String(copies));
        fd.append("widthPx", String(card.printWidth));
        fd.append("heightPx", String(card.printHeight));
        fd.append("strip", card.stripBlob, `strip_${uuid}.jpg`);
        fd.append("print", card.printBlob, `print_${uuid}.jpg`);
        try {
          const d = await api(`/events/${event.id}/strips`, "POST", fd);
          props.onSent({
            uuid: d.uuid,
            guestUrl: d.guestUrl,
            image: card.stripDataUrl,
            printing: Boolean(d.printQueueId),
          });
          return;
        } catch (err) {
          if (!(err instanceof ApiError && err.code === "UUID_TAKEN") || attempt >= 2) throw err;
        }
      }
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const { refresh } = photos;
  const upload = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const folder = zone || event.activeFolder;
      const bad: File[] = [];
      setFailed([]);
      for (let i = 0; i < files.length; i++) {
        setProgress({ done: i, total: files.length });
        try {
          await uploadPhoto(event.id, await preparePhoto(files[i]), folder);
        } catch {
          bad.push(files[i]);
        }
      }
      setProgress(null);
      setFailed(bad);
      if (bad.length < files.length) {
        notify(`เพิ่ม ${files.length - bad.length} รูป${folder ? `ใน “${folder}”` : ""} แล้ว`);
      }
      await refresh();
    },
    [event.id, event.activeFolder, zone, notify, refresh]
  );

  const onFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    void upload(files);
  };

  const show = async (p: Photo, on: boolean) => {
    setSharing(true);
    try {
      const d = await api(`/photos/${p.id}/share`, "POST", { on });
      refile((x) => (x.id === p.id ? { ...x, share: d.share } : x));
      notify(on ? "แขกเห็นรูปนี้แล้ว" : "ซ่อนแล้ว รูปจะหายจากอัลบั้มภายในราวหนึ่งนาที");
    } catch (err) {
      notify((err as Error).message);
    } finally {
      setSharing(false);
    }
  };

  const ownerAct = async (what: "cover" | "delete", p: Photo) => {
    try {
      if (what === "cover") {
        await api(`/events/${event.id}/cover`, "POST", { photoId: p.id });
        notify("ตั้งเป็นภาพปกอัลบั้มแล้ว");
        await props.onEventChanged();
      } else {
        await api(`/photos/${p.id}`, "DELETE");
        setPicked((old) => old.filter((x) => x.id !== p.id));
        await refresh();
      }
    } catch (err) {
      notify((err as Error).message);
    }
  };

  usePhotoKeys({
    active: props.active && !busy,
    single: need === 1 && !moving,
    onEnter: () => {
      if (!moving && picked.length > 0 && !previewError) void send();
    },
  });

  const missing = need - picked.length;
  return (
    <div className="work">
      <section className="pick" aria-label="รูปจากงาน">
        <Sections
          names={event.folders}
          current={zone}
          onCurrent={(z) => {
            props.onZone(z);
            setMoving((m) => m && []);
          }}
          into={event.activeFolder}
          onChange={changeSections}
          canEdit={props.role === "owner"}
          moving={moving}
          onMoving={setMoving}
          shown={photos.items.map((p) => p.id)}
          onMove={movePhotos}
        >
          <div className="tools">
            {event.shareAll && (
              <button className="ico" onClick={() => setSign(true)}>
                <Icon name="qr" />
                <span className="wordy">QR ทั้งงาน</span>
              </button>
            )}
            {need > 1 && photos.items.length >= need && !look.q && !look.oldest && (
              <button className="ico" onClick={() => setPicked(photos.items.slice(0, need))}>
                <Icon name="latest" />
                <span className="wordy">{need} รูปล่าสุด</span>
              </button>
            )}
            {window.matchMedia("(pointer: fine)").matches && (
              <button
                className={props.camera.trouble || props.camera.before ? "ico bad" : "ico"}
                aria-pressed={Boolean(props.camera.on)}
                onClick={() => setJoining(true)}
              >
                <Icon name="camera" />
                <span className="wordy">
                  {props.camera.trouble
                    ? "กล้องมีปัญหา"
                    : props.camera.on
                      ? `กล้อง ${props.camera.sent} รูป`
                      : props.camera.before
                        ? "ต่อกล้องอีกครั้ง"
                        : "ต่อกล้อง"}
                </span>
              </button>
            )}
            {window.matchMedia("(pointer: coarse)").matches && (
              <button
                className="ico"
                disabled={Boolean(progress)}
                onClick={() => cameraInput.current?.click()}
              >
                <Icon name="camera" />
                <span className="wordy">ถ่ายรูป</span>
              </button>
            )}
            <button
              className="ico add"
              disabled={Boolean(progress)}
              onClick={() => fileInput.current?.click()}
            >
              <Icon name="plus" />
              <span className="wordy">{progress ? "กำลังเพิ่ม" : "เพิ่มรูป"}</span>
            </button>
            <button
              className="ico"
              aria-expanded={finding}
              onClick={() => {
                if (finding) props.onLook({ q: "", oldest: false });
                setFinding(!finding);
              }}
            >
              <Icon name={finding ? "close" : "search"} />
              <span className="wordy">{finding ? "เลิกค้นหา" : "ค้นหา"}</span>
            </button>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            hidden
            onChange={onFiles}
          />
          <input
            ref={cameraInput}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={onFiles}
          />
        </Sections>
        {joining && <CameraDialog camera={props.camera} onClose={() => setJoining(false)} />}
        {sign && <EventSign event={event} onClose={() => setSign(false)} />}
        {finding && (
          <div className="find">
            <input
              id="photo-search"
              type="search"
              autoFocus
              aria-label="ชื่อไฟล์"
              placeholder="ชื่อไฟล์"
              value={look.q}
              onChange={(e) => props.onLook({ ...look, q: e.target.value })}
            />
            <button className="txt" onClick={() => props.onLook({ ...look, oldest: !look.oldest })}>
              {look.oldest ? "เรียงเก่าไปใหม่" : "เรียงใหม่ไปเก่า"}
            </button>
            {look.q.trim() && photos.loaded && (
              <span className="mute small" role="status">
                พบ {photos.total} รูป
              </span>
            )}
          </div>
        )}
        {photos.items.length > 0 && (
          <PhotoRows items={photos.items}>
            {(p, onLoad) => {
              const at = moving
                ? moving.indexOf(p.id)
                : picked.findIndex((x) => x.id === p.id);
              return (
                <button
                  className={p.share === "hidden" ? "hid" : undefined}
                  aria-pressed={at >= 0}
                  aria-label={p.share === "hidden" ? `${p.filename} ซ่อนจากแขก` : p.filename}
                  onClick={() => toggle(p)}
                >
                  <img src={p.thumbUrl} alt="" loading="lazy" decoding="async" onLoad={onLoad} />
                  {p.share === "hidden" && <i className="off">ซ่อน</i>}
                  {at >= 0 && <i className="pin">{!moving && need > 1 ? at + 1 : "✓"}</i>}
                </button>
              );
            }}
          </PhotoRows>
        )}
        {photos.loaded && photos.items.length === 0 && look.q.trim() && (
          <div className="message mute" style={{ minHeight: "30dvh" }}>
            ไม่พบชื่อไฟล์นี้
          </div>
        )}
        {photos.loaded && photos.items.length === 0 && !look.q.trim() && (
          <div className="message" style={{ minHeight: "44dvh" }}>
            <h2>{zone ? `ยังไม่มีรูปใน “${zone}”` : "รูปแรกกำลังจะมา"}</h2>
            <p className="mute">
              {window.matchMedia("(pointer: fine)").matches
                ? "กด “ต่อกล้อง” ให้รูปขึ้นเอง หรือเลือกรูปที่มีในเครื่องนี้"
                : "เพิ่มรูปจากเครื่องนี้ หรือรอรูปจากกล้อง หน้านี้จะแสดงให้เอง"}
            </p>
            <button className="go fit" onClick={() => fileInput.current?.click()}>
              เลือกรูปจากเครื่อง
            </button>
          </div>
        )}
        <LoadMore next={photos.next} onMore={photos.loadMore} />
        {(progress || failed.length > 0) && (
          <div className="sending">
            {progress && <Progress label="กำลังเพิ่มรูป อย่าเพิ่งปิดหน้านี้" {...progress} />}
            {failed.length > 0 && (
              <div className="row bad" role="alert">
                เพิ่มไม่สำเร็จ {failed.length} รูป
                <button className="txt" onClick={() => void upload(failed)}>
                  ลองใหม่
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      <section className={wide ? "make wide" : "make"} aria-label="การ์ด">
        <div className="sheet">
          <UndoButtons {...history} />
          {previewError ? (
            <p className="bad">{previewError}</p>
          ) : preview ? (
            <FadeImage src={preview} alt="ตัวอย่างการ์ด" />
          ) : (
            <p className="mute">{picked.length ? "" : "แตะรูปเพื่อทำการ์ด"}</p>
          )}
        </div>
        <CardTools
          templateId={templateId}
          onTemplate={(id) => {
            setTemplateId(id);
            setPicked((p) => p.slice(-getCloudTemplate(id).photosRequired));
          }}
          fit={fit}
          onFit={setFit}
          picked={picked}
          crops={crops}
          onCrop={(id, at) => setCrops((old) => ({ ...old, [id]: at }))}
          tone={tone}
          onTone={setTone}
          words={words}
          onWords={setWords}
          lab={lab}
          onLab={setLab}
          onCompare={setComparing}
          photo={picked[picked.length - 1]}
          canEditEvent={props.role === "owner"}
          onPhoto={ownerAct}
          accent={event.themeAccent}
          logo={event.logoCardUrl || ""}
        />
        <div className="foot">
          {chosen && (event.shareAll || chosen.share) && (
            <div className="row small">
              <span className="mute" role="status">
                {chosen.share === "shown" ? "แขกเห็นรูปนี้ในอัลบั้มแล้ว" : chosen.share === "hidden" ? "ซ่อนอยู่ แขกไม่เห็นรูปนี้" : "กำลังส่งเข้าอัลบั้ม"}
              </span>
              {chosen.share && (
                <button className="txt small" disabled={sharing} onClick={() => void show(chosen, chosen.share === "hidden")}>
                  {chosen.share === "shown" ? "ซ่อนจากแขก" : "ให้แขกเห็น"}
                </button>
              )}
            </div>
          )}
          {picked.length > 0 && missing > 0 && (
            <p className="small mute">
              เลือกแล้ว {picked.length} จาก {need} รูป ช่องที่เหลือจะใช้รูปซ้ำ
            </p>
          )}
          {canPrint && (
            <div className="row">
              <label className="check">
                <input
                  id="print"
                  type="checkbox"
                  checked={print}
                  onChange={(e) => setPrint(e.target.checked)}
                />
                พิมพ์ด้วย
              </label>
              {print && (
                <div className="count">
                  <button
                    aria-label="ลดจำนวน"
                    onClick={() => setCopies((c) => Math.max(1, c - 1))}
                  >
                    −
                  </button>
                  {copies} แผ่น
                  <button
                    aria-label="เพิ่มจำนวน"
                    onClick={() => setCopies((c) => Math.min(10, c + 1))}
                  >
                    +
                  </button>
                </div>
              )}
            </div>
          )}
          <button
            className="go"
            title="กด Enter ได้"
            disabled={busy || picked.length === 0 || Boolean(previewError)}
            onClick={() => void send()}
          >
            {busy ? "กำลังสร้าง" : print && canPrint ? "สร้าง QR และพิมพ์" : "สร้าง QR"}
          </button>
          {printer.state && !printer.online && (
            <p className="small bad">{printerText(printer)}</p>
          )}
        </div>
      </section>
    </div>
  );
}
