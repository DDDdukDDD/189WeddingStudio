import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

// Kept outside the component so photos already seen do not jump when the list is shown again.
const shapes = new Map<string, number>();
const UPRIGHT_TABLET = "(min-width: 641px) and (orientation: portrait)";

/**
 * Rows of photos in their own shape: every photo in a row is equally tall and nothing is cut off.
 * `children` draws one photo and must call `onLoad` on its image.
 */
export function PhotoRows<T extends { id: string; width?: number; height?: number }>(props: {
  items: T[];
  children: (item: T, onLoad: (e: React.SyntheticEvent<HTMLImageElement>) => void) => ReactNode;
}) {
  const [, redraw] = useState(0);
  const [tablet, setTablet] = useState(() => window.matchMedia(UPRIGHT_TABLET).matches);
  useEffect(() => {
    const m = window.matchMedia(UPRIGHT_TABLET);
    const on = () => setTablet(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  const perRow = tablet ? 4 : 3;

  const shape = (p: T) => {
    const r = shapes.get(p.id) ?? (p.width && p.height ? p.width / p.height : 1.5);
    return Math.min(2.2, Math.max(0.6, r));
  };
  const rows: T[][] = [];
  for (let i = 0; i < props.items.length; i += perRow) rows.push(props.items.slice(i, i + perRow));

  return (
    <div className="shots">
      {rows.map((row) => (
        <div className="shotrow" key={row[0].id}>
          {row.map((p) => (
            <div className="cell" key={p.id} style={{ "--shape": shape(p) } as CSSProperties}>
              {props.children(p, (e) => {
                const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                if (!w || !h || Math.abs((shapes.get(p.id) ?? 0) - w / h) < 0.01) return;
                const known = shape(p);
                shapes.set(p.id, w / h);
                if (Math.abs(known - shape(p)) > 0.01) redraw((n) => n + 1);
              })}
            </div>
          ))}
          {/* Keeps a short last row from being blown up to full width. */}
          {row.length < perRow && <div style={{ flex: `${(perRow - row.length) * shape(row[0])} 1 0` }} />}
        </div>
      ))}
    </div>
  );
}
