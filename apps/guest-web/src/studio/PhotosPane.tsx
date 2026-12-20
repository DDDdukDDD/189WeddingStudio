import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { AdjustDialog } from "./AdjustDialog";
import { LoadMore } from "./LoadMore";
import type { Sent } from "./QrView";
import { printerText } from "./SentPane";

const TONES: Array<[CloudPhotoFilter, string]> = [
  ["original", "ธรรมชาติ"],
  ["warm", "อุ่น"],
  ["bw", "ขาวดำ"],
  ["fade", "ฟิล์ม"],
];

export function PhotosPane(props: {
  event: StudioEvent;
  role: Role;
  photos: ReturnType<typeof useLiveList<Photo>>;
  zone: string;
  onZone: (z: string) => void;
  printer: Printer;
  notify: (m: string) => void;
  onSent: (s: Sent) => void;
  onEventChanged: () => Promise<void>;
}) {
  const { event, photos, zone, notify, printer } = props;
  const [picked, setPicked] = useState<Photo[]>([]);
  const [templateId, setTemplateId] = useState(event.templateId);
  const [fit, setFit] = useState<"cover" | "contain">("cover");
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
  const [adjust, setAdjust] = useState(false);
  const [progress, setProgress] = useState("");
  const [failed, setFailed] = useState<File[]>([]);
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
    [template, picked, fit, tone, lab, words, event.watermarkEnabled, event.studioCredit]
  );

  useEffect(() => {
    setPreviewError("");
    if (cardInput.photoUrls.length === 0) {
      setPreview("");
      return;
    }
    let gone = false;
    const t = window.setTimeout(() => {
      composeStripInBrowser({ ...cardInput, guestUrl: `${window.location.origin}/p/preview` })
        .then((r) => !gone && setPreview(r.stripDataUrl))
        .catch(() => !gone && setPreviewError("เปิดรูปนี้ไม่ได้ ลองเลือกรูปอื่น"));
    }, 120);
    return () => {
      gone = true;
      window.clearTimeout(t);
    };
  }, [cardInput]);

  const toggle = (p: Photo) =>
    setPicked((old) => {
      if (need === 1) return [p];
      if (old.some((x) => x.id === p.id)) return old.filter((x) => x.id !== p.id);
      return [...old, p].slice(-need);
    });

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
        fd.append("folder", picked[0]?.folder || zone);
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
      const folder = zone || event.folders[0] || "";
      const bad: File[] = [];
      setFailed([]);
      for (let i = 0; i < files.length; i++) {
        setProgress(`เพิ่มรูป ${i + 1} จาก ${files.length}`);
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
      setProgress("");
      setFailed(bad);
      if (bad.length < files.length) {
        notify(`เพิ่ม ${files.length - bad.length} รูป${folder ? `ใน “${folder}”` : ""} แล้ว`);
      }
      await refresh();
    },
    [event.id, event.folders, zone, notify, refresh]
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
      setAdjust(false);
    } catch (err) {
      notify((err as Error).message);
    }
  };

  const missing = need - picked.length;
  return (
    <div className="work">
      <section className="pick" aria-label="รูปจากงาน">
        <div className="bar">
          <div className="opts" role="group" aria-label="ช่วงของงาน">
            {["", ...event.folders].map((z) => (
              <button key={z} aria-pressed={zone === z} onClick={() => props.onZone(z)}>
                {z || "ทั้งหมด"}
              </button>
            ))}
          </div>
          <div className="tools">
            {need > 1 && photos.items.length >= need && (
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
              {progress || "เพิ่มรูป"}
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
        </div>
        {failed.length > 0 && (
          <div className="row bad" role="alert">
            เพิ่มไม่สำเร็จ {failed.length} รูป
            <button className="txt" onClick={() => void upload(failed)}>
              ลองใหม่
            </button>
          </div>
        )}
        {photos.items.length > 0 && (
          <div className="shots">
            {photos.items.map((p) => {
              const at = picked.findIndex((x) => x.id === p.id);
              return (
                <button
                  key={p.id}
                  aria-pressed={at >= 0}
                  aria-label={p.filename}
                  onClick={() => toggle(p)}
                >
                  <img src={p.thumbUrl} alt="" loading="lazy" decoding="async" />
                  {at >= 0 && <i>{need > 1 ? `รูปที่ ${at + 1}` : "เลือกแล้ว"}</i>}
                </button>
              );
            })}
          </div>
        )}
        {photos.loaded && photos.items.length === 0 && (
          <div className="message" style={{ minHeight: "44dvh" }}>
            <h2>{zone ? `ยังไม่มีรูปใน “${zone}”` : "รูปแรกกำลังจะมา"}</h2>
            <p className="mute">เพิ่มรูปจากเครื่องนี้ หรือรอรูปจากกล้อง หน้านี้จะแสดงให้เอง</p>
            <button className="go fit" onClick={() => fileInput.current?.click()}>
              เลือกรูปจากเครื่อง
            </button>
          </div>
        )}
        <LoadMore next={photos.next} onMore={photos.loadMore} />
      </section>

      <section className="make" aria-label="การ์ด">
        <div className="sheet">
          {previewError ? (
            <p className="bad">{previewError}</p>
          ) : preview ? (
            <img src={preview} alt="ตัวอย่างการ์ด" />
          ) : (
            <p className="mute">{picked.length ? "" : "แตะรูปเพื่อทำการ์ด"}</p>
          )}
        </div>
        <div className="ctl">
          <div className="opts" role="group" aria-label="โทนสี">
            {TONES.map(([id, label]) => (
              <button key={id} aria-pressed={tone === id} onClick={() => setTone(id)}>
                {label}
              </button>
            ))}
          </div>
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
          <div className="links">
            <button className="txt" onClick={() => setAdjust(true)}>
              ปรับการ์ด
            </button>
          </div>
          {printer.state && !printer.online && (
            <p className="small bad">{printerText(printer)}</p>
          )}
        </div>
      </section>

      {adjust && (
        <AdjustDialog
          templateId={templateId}
          onTemplate={(id) => {
            setTemplateId(id);
            setPicked((p) => p.slice(-getCloudTemplate(id).photosRequired));
          }}
          fit={fit}
          onFit={setFit}
          words={words}
          onWords={setWords}
          lab={lab}
          onLab={setLab}
          presets={LAB_PRESETS}
          photo={props.role === "owner" ? picked[picked.length - 1] : undefined}
          onPhoto={ownerAct}
          onClose={() => setAdjust(false)}
        />
      )}
    </div>
  );
}
