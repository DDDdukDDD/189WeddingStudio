import { TONES } from "../../../../packages/shared/src/tone";

/** Lets CSS show a tone with the exact numbers the finished card uses: `filter: url(#tone-…)`. Render once per app. */
export function ToneFilters() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      {TONES.map((t) => (
        <filter key={t.id} id={`tone-${t.id}`} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
          <feColorMatrix
            values={[0, 4, 8]
              .map((r) => `${t.matrix[r]} ${t.matrix[r + 1]} ${t.matrix[r + 2]} 0 ${t.matrix[r + 3] / 255}`)
              .concat("0 0 0 1 0")
              .join(" ")}
          />
        </filter>
      ))}
    </svg>
  );
}

export const toneCss = (id: string) => (id === "original" ? "none" : `url(#tone-${id})`);
