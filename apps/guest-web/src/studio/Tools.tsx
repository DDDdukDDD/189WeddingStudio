import { useEffect, useState, type ReactNode } from "react";
import { TONES, type PhotoFilter } from "../../../../packages/shared/src/tone";
import { toneCss } from "./ToneFilters";

/** Wide enough for tools beside the card as well as under it. The same line is drawn in styles.css. */
const ROOMY = "(min-width: 1100px) and (min-height: 600px) and (orientation: landscape)";

function useRoomy() {
  const [roomy, setRoomy] = useState(() => window.matchMedia(ROOMY).matches);
  useEffect(() => {
    const m = window.matchMedia(ROOMY);
    const on = () => setRoomy(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return roomy;
}

/**
 * Card tools. With room, the `first` tab stays open beside the card and the others go under it;
 * otherwise all share one box, and tapping the open tab folds it away.
 */
export function Tools(props: { tabs: Array<[id: string, label: string, body: ReactNode]>; first: string }) {
  const roomy = useRoomy();
  const [open, setOpen] = useState<string | null>(() =>
    window.matchMedia("(max-width: 640px)").matches ? null : props.first
  );
  const beside = roomy ? props.tabs.find(([id]) => id === props.first) : undefined;
  const tabs = props.tabs.filter((t) => t !== beside);
  // What was open may have moved beside the card.
  const shown = beside && open === props.first ? tabs[0]?.[0] : open;
  const body = tabs.find(([id]) => id === shown)?.[2];
  return (
    <>
      {beside && (
        <section className="panel side" aria-label={beside[1]}>
          <h3>{beside[1]}</h3>
          <div className="body">{beside[2]}</div>
        </section>
      )}
      <div className="panel">
        <div className="tabs">
          {tabs.map(([id, label]) => (
            <button
              type="button"
              key={id}
              aria-expanded={id === shown}
              onClick={() => setOpen(id === shown ? null : id)}
            >
              {label}
            </button>
          ))}
        </div>
        {body && <div className="body">{body}</div>}
      </div>
    </>
  );
}

export function TonePicker(props: { photo?: string; value: string; onChange: (t: PhotoFilter) => void }) {
  return (
    <div className="tones" role="group" aria-label="โทนสี">
      {TONES.map(({ id, label }) => (
        <button
          type="button"
          key={id}
          aria-pressed={props.value === id}
          onClick={() => props.onChange(id)}
        >
          <span>{props.photo && <img src={props.photo} alt="" style={{ filter: toneCss(id) }} />}</span>
          {label}
        </button>
      ))}
    </div>
  );
}
