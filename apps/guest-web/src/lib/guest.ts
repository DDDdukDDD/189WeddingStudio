export interface EventLook {
  eventId?: string;
  title?: string;
  dateText?: string;
  studioCredit?: string;
  themeAccent?: string;
  logoUrl?: string | null;
  pdpaEnabled?: boolean;
  expiresAt?: string | null;
}

export const isPast = (iso?: string | null) => Boolean(iso) && new Date(iso!).getTime() < Date.now();

export const thaiDate = (iso: string) =>
  new Date(iso).toLocaleDateString("th-TH-u-ca-gregory", { day: "numeric", month: "long", year: "numeric" });

const CREAM = [255, 250, 240];
const mix = (hex: string, other: number[], share: number) =>
  "#" +
  [1, 3, 5]
    .map((i, c) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - share) + other[c] * share))
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");

/** Guest pages take their paper, button and highlight from the colour chosen for the event. */
export const accentStyle = (hex?: string) =>
  (hex && /^#[0-9a-fA-F]{6}$/.test(hex)
    ? { "--acc": hex, "--btn": mix(hex, [0, 0, 0], 0.16), "--btn-ink": "#fff", "--bg": mix(hex, CREAM, 0.94), "--wall": mix(hex, CREAM, 0.84) }
    : {}) as React.CSSProperties;

/** Which couple a photo belongs to. "closed" means its keeping period is over. */
export async function loadPhotoLook(r2: string, uuid: string): Promise<EventLook | "closed" | null> {
  try {
    const res = await fetch(`/api/public/photo/${encodeURIComponent(uuid)}`);
    if (res.status === 410) return "closed";
    const data = res.ok ? await res.json() : null;
    if (data?.known) return data;
  } catch {}
  // Photos uploaded by the on-site laptop are described by a file beside the photo.
  try {
    const res = await fetch(`${r2}/meta/${encodeURIComponent(uuid)}.json`);
    const data: EventLook | null = res.ok ? await res.json() : null;
    return isPast(data?.expiresAt) ? "closed" : data;
  } catch {
    return null;
  }
}
