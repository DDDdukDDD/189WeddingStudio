import { useEffect, useRef } from "react";

/**
 * Keyboard shortcuts while choosing photos: arrows move between photos, Enter presses the main button.
 * Works on what is on screen, so the website and the laptop share it.
 */
export function usePhotoKeys(props: {
  active: boolean;
  /** One photo per card: moving to a photo also chooses it. */
  single: boolean;
  onEnter: () => void;
}) {
  const now = useRef(props);
  now.current = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { active, single, onEnter } = now.current;
      const from = e.target as HTMLElement;
      if (!active || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (from.closest?.("input, select, textarea, dialog, [role=dialog], .status-box, .over")) return;
      const inPhotos = Boolean(from.closest?.(".shots"));
      if (e.key === "Enter") {
        // Holding the key down must not make a second card, and other buttons keep their own Enter.
        // A tone or frame that is already chosen has nothing left to do, so Enter there goes on to the card.
        const other = !inPhotos && from.closest?.("button, a, summary");
        if (e.repeat || (other && other.getAttribute("aria-pressed") !== "true")) return;
        e.preventDefault();
        onEnter();
        return;
      }
      const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 0, ArrowUp: 0 }[e.key];
      if (step === undefined) return;
      const tiles = [...document.querySelectorAll<HTMLButtonElement>(".shots button[aria-pressed]")];
      if (!tiles.length) return;
      const here = tiles.indexOf(from as HTMLButtonElement);
      const i = here >= 0 ? here : tiles.findIndex((t) => t.getAttribute("aria-pressed") === "true");
      const perRow = document.querySelector(".shotrow")?.querySelectorAll("button[aria-pressed]").length || 3;
      const move = step || (e.key === "ArrowDown" ? perRow : -perRow);
      const next = tiles[i < 0 ? 0 : i + move];
      e.preventDefault();
      if (!next) return;
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: "nearest" });
      if (single && next.getAttribute("aria-pressed") !== "true") next.click();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
