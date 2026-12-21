import { useEffect, useState } from "react";

/** The new picture fades in over the old one, so changing a tone never flashes empty. */
export function FadeImage({ src, alt }: { src: string; alt: string }) {
  const [shown, setShown] = useState(src);
  useEffect(() => {
    if (shown === src) return;
    const t = window.setTimeout(() => setShown(src), 260);
    return () => window.clearTimeout(t);
  }, [src, shown]);
  return (
    <>
      <img src={src} alt={alt} />
      {shown !== src && <img key={shown} className="leaving" src={shown} alt="" aria-hidden="true" />}
    </>
  );
}
