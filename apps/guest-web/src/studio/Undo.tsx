import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Steps back through edits. A drag or a burst of typing counts as one step.
 * Changing `card` (the next guest's card) starts a fresh history.
 */
export function useUndo<T>(now: T, apply: (was: T) => void, card: unknown = null) {
  const past = useRef<T[]>([]);
  const future = useRef<T[]>([]);
  const settled = useRef(now);
  const live = useRef({ now, apply });
  live.current = { now, apply };
  const [, redraw] = useState(0);
  const key = JSON.stringify(now);

  const settle = useCallback(() => {
    if (JSON.stringify(settled.current) === JSON.stringify(live.current.now)) return;
    past.current = [...past.current.slice(-49), settled.current];
    future.current = [];
    settled.current = live.current.now;
    redraw((n) => n + 1);
  }, []);

  useEffect(() => {
    past.current = [];
    future.current = [];
    settled.current = live.current.now;
    redraw((n) => n + 1);
  }, [card]);

  useEffect(() => {
    const t = window.setTimeout(settle, 350);
    return () => window.clearTimeout(t);
  }, [key, settle]);

  const step = useCallback(
    (from: React.MutableRefObject<T[]>, to: React.MutableRefObject<T[]>) => {
      settle();
      const was = from.current.pop();
      if (was === undefined) return;
      to.current.push(settled.current);
      settled.current = was;
      live.current.apply(was);
      redraw((n) => n + 1);
    },
    [settle]
  );
  const undo = useCallback(() => step(past, future), [step]);
  const redo = useCallback(() => step(future, past), [step]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z") return;
      const el = e.target as HTMLElement | null;
      // Text boxes have their own undo.
      if (el?.matches?.("textarea, input:not([type=range]):not([type=checkbox])")) return;
      e.preventDefault();
      (e.shiftKey ? redo : undo)();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  const changed = key !== JSON.stringify(settled.current);
  return {
    undo,
    redo,
    canUndo: changed || past.current.length > 0,
    canRedo: !changed && future.current.length > 0,
  };
}

export function UndoButtons(props: ReturnType<typeof useUndo>) {
  if (!props.canUndo && !props.canRedo) return null;
  return (
    <div className="undo">
      <button type="button" aria-label="ย้อนกลับ" title="ย้อนกลับ (Ctrl+Z)" disabled={!props.canUndo} onClick={props.undo}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
        </svg>
      </button>
      {props.canRedo && (
        <button type="button" aria-label="ทำซ้ำ" title="ทำซ้ำ (Ctrl+Shift+Z)" onClick={props.redo}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />
          </svg>
        </button>
      )}
    </div>
  );
}
