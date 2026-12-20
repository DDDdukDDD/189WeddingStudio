import { useState } from "react";

export const COLORS = [
  ["gold", "ทองอ่อน"],
  ["rose", "ชมพู"],
  ["mix", "ชมพูทอง"],
] as const;
export type Color = (typeof COLORS)[number][0];
export interface Theme {
  color: Color;
  dark: boolean;
}

export function readTheme(): Theme {
  let color: string | null = null;
  let mode: string | null = null;
  try {
    color = localStorage.getItem("189_color");
    mode = localStorage.getItem("189_theme");
  } catch {}
  // Light gold until someone chooses otherwise on this device.
  return { color: COLORS.find(([id]) => id === color)?.[0] ?? "gold", dark: mode === "dark" };
}

/** The colours themselves are in styles.css. */
export function applyTheme({ color, dark }: Theme) {
  const root = document.documentElement;
  root.dataset.color = color;
  root.dataset.theme = dark ? "dark" : "light";
  root.classList.toggle("dark", dark);
}

export function useTheme() {
  const [theme, setTheme] = useState(readTheme);
  const change = (next: Theme) => {
    try {
      localStorage.setItem("189_color", next.color);
      localStorage.setItem("189_theme", next.dark ? "dark" : "light");
    } catch {}
    applyTheme(next);
    setTheme(next);
  };
  return [theme, change] as const;
}
