import { Fragment, type CSSProperties } from "react";
import { DEFAULT_CROP, type SlotAdjustment } from "../../../../packages/shared/src/crop";
import { inkOn } from "../lib/canvasComposer";
import { toneCss } from "./ToneFilters";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface FrameChoice {
  id: string;
  name: string;
  canvasWidth: number;
  canvasHeight: number;
  strips: Array<{ photoSlots: Box[]; qrSlot?: Box; textArea?: Box & { coverBg?: string }; logoSlot?: Box }>;
  /** Drawn in the event's colour with its logo. */
  brand?: boolean;
  /** The frame picture, see-through where photos go. Empty when there is no frame. */
  art: string;
}

/** Each frame is shown as the card it would make, with the photos and names in use now. */
export function FrameChoices(props: {
  frames: FrameChoice[];
  value: string;
  onChange: (id: string) => void;
  photos: Array<{ src: string; at?: SlotAdjustment }>;
  tone: string;
  title: string;
  accent?: string;
  logo?: string;
}) {
  const { photos } = props;
  return (
    <div className="frames" role="group" aria-label="กรอบ">
      {props.frames.map((f) => {
        const place = (b: Box): CSSProperties => ({
          left: `${(b.x / f.canvasWidth) * 100}%`,
          top: `${(b.y / f.canvasHeight) * 100}%`,
          width: `${(b.width / f.canvasWidth) * 100}%`,
          height: `${(b.height / f.canvasHeight) * 100}%`,
        });
        return (
          <button type="button" key={f.id} aria-pressed={f.id === props.value} onClick={() => props.onChange(f.id)}>
            <span className="box">
              <span
                className={f.brand ? "mini brand" : "mini"}
                style={{
                  "--ratio": f.canvasWidth / f.canvasHeight,
                  ...(f.brand && props.accent && { background: props.accent, color: inkOn(props.accent) }),
                } as CSSProperties}
              >
                {f.strips.map((s, n) =>
                  s.photoSlots.map((b, i) => {
                    const p = photos[i % photos.length];
                    const at = p?.at || DEFAULT_CROP;
                    return (
                      <span key={`${n}-${i}`} className="hole" style={place(b)}>
                        {p && (
                          <img
                            src={p.src}
                            alt=""
                            style={{
                              objectPosition: `${50 + at.offsetX * 50}% ${50 + at.offsetY * 50}%`,
                              filter: toneCss(props.tone),
                            }}
                          />
                        )}
                      </span>
                    );
                  })
                )}
                {f.art && <img className="art" src={f.art} alt="" />}
                {f.strips.map((s, n) => (
                  <Fragment key={n}>
                    {f.brand && props.logo && s.logoSlot && (
                      <img className="logo" src={props.logo} alt="" style={place(s.logoSlot)} />
                    )}
                    {s.textArea && (
                      <span
                        className="names"
                        style={{
                          ...place(s.textArea),
                          background: s.textArea.coverBg,
                          fontSize: `${(Math.min(s.textArea.height * 0.3, (s.textArea.width / Math.max(8, props.title.length)) * 1.7) / f.canvasWidth) * 100}cqw`,
                        }}
                      >
                        {props.title}
                      </span>
                    )}
                    {s.qrSlot && <span className="code" style={place(s.qrSlot)} />}
                  </Fragment>
                ))}
              </span>
            </span>
            {f.name}
          </button>
        );
      })}
    </div>
  );
}
