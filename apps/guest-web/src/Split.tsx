import type { ReactNode } from "react";

/** First screen: a photo beside (or above) one small form. Replace public/cover.jpg to change the photo. */
export function Split({ image = "/cover.jpg", children }: { image?: string; children: ReactNode }) {
  return (
    <main className="page split">
      <img src={image} alt="" />
      <div>
        <div>{children}</div>
      </div>
    </main>
  );
}
