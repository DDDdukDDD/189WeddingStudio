import type { SyntheticEvent } from "react";

/** On a phone a wide card takes the whole row instead of half of it. */
export const markWide = ({ currentTarget: img }: SyntheticEvent<HTMLImageElement>) =>
  void (img.naturalWidth > img.naturalHeight && img.parentElement?.classList.add("wide"));
