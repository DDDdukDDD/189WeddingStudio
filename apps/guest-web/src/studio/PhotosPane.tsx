import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  composeStripInBrowser,
  DEFAULT_CLOUD_LAB,
  generateShortUuid,
  LAB_PRESETS,
  resizeImageForCloud,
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
import { CardTools } from "./CardTools";
import { LoadMore } from "./LoadMore";
import { Progress } from "./Progress";
import type { SlotAdjustment } from "../../../../packages/shared/src/crop";
import type { Sent } from "./QrView";
import { Sections, type SectionChange } from "./Sections";
import { printerText } from "./SentPane";
import { UndoButtons, useUndo } from "./Undo";

/** Which photos are listed, and in what order. */
export interface Look {
  q: string;
  oldest: boolean;
}

export function PhotosPane(props: {
  /** Which event is open; shown above the photos. */
  head: ReactNode;
  event: StudioEvent;
  role: Role;
  photos: ReturnType<typeof useLiveList<Photo>>;
  zone: string;
  onZone: (z: string) => void;
  look: Look;
  onLook: (l: Look) => void;
  printer: Printer;
  notify: (m: string) => void;
  onSent: (s: Sent) => void;
  onEventChanged: () => Promise<void>;
}) {
  const { event, photos, zone, look, notify, printer } = props;
  const [picked, setPicked] = useState<Photo[]>([]);
  const [templateId, setTemplateId] = useState(event.templateId);
  const [fit, setFit] = useState<"cover" | "contain">("cover");
  const [crops, setCrops] = useState<Record<string, SlotAdjustment>>({});
  const [tone, setTone] = useState<CloudPhotoFilter>("original");
  const [lab, setLab] = useState(DEFAULT_CLOUD_LAB);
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
  const [failed, setFailed] = useState<File[]>([]);
  const [moving, setMoving] = useState<string[] | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);

  const template = useMemo(() => getCloudTemplate(templateId), [templateId]);
  const need = template.photosRequired;
  const canPrint = printer.online;

  // Edits made on the events screen reach the card.
  useEffect(() => {
    setTemplateId(event.templateId);
    setWords({
      title: event.title || event.name,
      subtitle: event.subtitle || event.dateText,
      footer: event.footerText,
    });
  }, [event.templateId, event.title, event.name, event.subtitle, event.dateText, event.footerText]);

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
      },
    }),
    [template, picked, fit, crops, tone, lab, words, event.watermarkEnabled, event.studioCredit]
  );

  useEffect(() => {
    setPreviewError("");
    if (cardInput.photoUrls.length === 0) {
      setPreview("");
      return;
    }
    let gone = false;
    const t = window.setTimeout(() => {
      composeStripInBrowser({
        ...cardInput,
        ...(comparing && { filter: "original" as const, photoLab: DEFAULT_CLOUD_LAB }),
        guestUrl: `${window.location.origin}/p/preview`,
      })
        .then((r) => !gone && setPreview(r.stripDataUrl))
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
        fd.append("widthPx", String(template.canvasWidth));
        fd.append("heightPx", String(template.canvasHeight));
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
          const r = await resizeImageForCloud(files[i], 2400, 0.88);
          const fd = new FormData();
          fd.append("file", r.fullBlob, r.filename);
          fd.append("thumb", r.thumbBlob, "thumb.jpg");
          fd.append("filename", r.filename);
          fd.append("folder", folder);
          fd.append("width", String(r.width));
          fd.append("height", String(r.height));
          await api(`/events/${event.id}/photos`, "POST", fd);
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

  const missing = need - picked.length;
  return (
    <div className="work">
      <section className="pick" aria-label="รูปจากงาน">
        <div className="top">
          {props.head}
          <div className="tools">
            {need > 1 && photos.items.length >= need && !look.q && !look.oldest && (
              <button className="txt" onClick={() => setPicked(photos.items.slice(0, need))}>
                {need} รูปล่าสุด
              </button>
            )}
            {window.matchMedia("(pointer: coarse)").matches && (
              <button
                className="txt"
                disabled={Boolean(progress)}
                onClick={() => cameraInput.current?.click()}
              >
                ถ่ายรูป
              </button>
            )}
            <button
              className="txt"
              disabled={Boolean(progress)}
              onClick={() => fileInput.current?.click()}
            >
              {progress ? "กำลังเพิ่ม" : "เพิ่มรูป"}
            </button>
            <button
              className="txt"
              aria-expanded={finding}
              onClick={() => {
                if (finding) props.onLook({ q: "", oldest: false });
                setFinding(!finding);
              }}
            >
              {finding ? "เลิกค้นหา" : "ค้นหา"}
            </button>
          </div>
        </div>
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
          <div className="shots">
            {photos.items.map((p) => {
              const at = moving
                ? moving.indexOf(p.id)
                : picked.findIndex((x) => x.id === p.id);
              return (
                <button
                  key={p.id}
                  aria-pressed={at >= 0}
                  aria-label={p.filename}
                  onClick={() => toggle(p)}
                >
                  <img src={p.thumbUrl} alt="" loading="lazy" decoding="async" />
                  {at >= 0 && <i>{!moving && need > 1 ? `รูปที่ ${at + 1}` : "เลือกแล้ว"}</i>}
                </button>
              );
            })}
          </div>
        )}
        {photos.loaded && photos.items.length === 0 && look.q.trim() && (
          <div className="message mute" style={{ minHeight: "30dvh" }}>
            ไม่พบชื่อไฟล์นี้
          </div>
        )}
        {photos.loaded && photos.items.length === 0 && !look.q.trim() && (
          <div className="message" style={{ minHeight: "44dvh" }}>
            <h2>{zone ? `ยังไม่มีรูปใน “${zone}”` : "รูปแรกกำลังจะมา"}</h2>
            <p className="mute">เพิ่มรูปจากเครื่องนี้ หรือรอรูปจากกล้อง หน้านี้จะแสดงให้เอง</p>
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

      <section className={template.layoutMode === "postcard" && template.canvasWidth > template.canvasHeight ? "make wide" : "make"} aria-label="การ์ด">
        <div className="sheet">
          <UndoButtons {...history} />
          {previewError ? (
            <p className="bad">{previewError}</p>
          ) : preview ? (
            <img src={preview} alt="ตัวอย่างการ์ด" />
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
          presets={LAB_PRESETS}
          onCompare={setComparing}
          photo={picked[picked.length - 1]}
          canEditEvent={props.role === "owner"}
          onPhoto={ownerAct}
        />
        <div className="foot">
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
