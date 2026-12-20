import { COLORS, useTheme } from "../lib/theme";

/** Screen colours for this device. Each choice is drawn in its own colours. */
export function ThemePicker() {
  const [theme, change] = useTheme();
  return (
    <div className="themes">
      <div className="swatches" role="group" aria-label="สี">
        {COLORS.map(([id, label]) => (
          <button
            type="button"
            key={id}
            data-color={id}
            data-theme={theme.dark ? "dark" : "light"}
            aria-pressed={theme.color === id}
            onClick={() => change({ ...theme, color: id })}
          >
            <i />
            {label}
          </button>
        ))}
      </div>
      <div className="opts" role="group" aria-label="ความสว่างของจอ">
        <button type="button" aria-pressed={!theme.dark} onClick={() => change({ ...theme, dark: false })}>
          จอสว่าง
        </button>
        <button type="button" aria-pressed={theme.dark} onClick={() => change({ ...theme, dark: true })}>
          จอมืด
        </button>
      </div>
    </div>
  );
}
