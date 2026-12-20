import { useEffect, useRef } from "react";

/** Loads the next page as it scrolls near, with a button for anyone not scrolling. */
export function LoadMore({ next, onMore }: { next: string | null; onMore: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!next || !ref.current) return;
    const seen = new IntersectionObserver((e) => e[0].isIntersecting && onMore(), {
      rootMargin: "600px",
    });
    seen.observe(ref.current);
    return () => seen.disconnect();
  }, [next, onMore]);
  if (!next) return null;
  return <button ref={ref} className="txt" onClick={onMore}>ดูรูปเพิ่ม</button>;
}
