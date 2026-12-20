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

export const accentStyle = (hex?: string) =>
  (hex && /^#[0-9a-fA-F]{6}$/.test(hex) ? { "--acc": hex } : {}) as React.CSSProperties;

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
