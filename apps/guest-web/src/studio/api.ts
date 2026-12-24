import { useCallback, useEffect, useRef, useState } from "react";

export type Role = "owner" | "staff";

export interface StudioEvent {
  id: string;
  name: string;
  dateText: string;
  studioCredit: string;
  themeAccent: string;
  templateId: string;
  folders: string[];
  /** The part of the day new photos are filed under; empty when they are not. */
  activeFolder: string;
  /** Every photo taken goes to the guest album by itself. */
  shareAll: boolean;
  title: string;
  subtitle: string;
  footerText: string;
  watermarkEnabled: boolean;
  retentionDays: number;
  expiresAt: string | null;
  archivedAt: string | null;
  coverUrl: string | null;
  /** The company or studio logo for brand cards, read from this site so the card can be drawn with it. */
  logoCardUrl?: string | null;
  photoCount?: number;
  stripCount?: number;
  /** Newest photo and newest card, shown when no cover is chosen. */
  photoUrl?: string | null;
  cardUrl?: string | null;
}

export interface Photo {
  id: string;
  folder: string;
  filename: string;
  url: string;
  thumbUrl: string;
  width?: number;
  height?: number;
  /** Whether guests see this photo as taken: in the album, hidden by the team, or never shared. */
  share: "shown" | "hidden" | "";
}

export interface Strip {
  id: string;
  uuid: string;
  stripUrl: string;
  /** A small copy, for photos shared as taken. */
  thumbUrl?: string;
  guestUrl: string;
  printStatus: string;
}

export interface Printer {
  online: boolean;
  state: { printerName: string; printerMode: string; paperRemaining: number; paperCapacity: number } | null;
}

export interface PrintJob {
  id: string;
  event_id: string;
  event_name?: string;
  strip_uuid: string;
  copies: number;
  status: string;
  error_msg?: string | null;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}

export const SIGNED_OUT = "studio:signed-out";

export async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body && !form ? { "Content-Type": "application/json" } : undefined,
      body: body ? (form ? (body as FormData) : JSON.stringify(body)) : undefined,
    });
  } catch {
    throw new ApiError("เชื่อมต่ออินเทอร์เน็ตไม่ได้", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event(SIGNED_OUT));
  if (!res.ok) throw new ApiError(data.error || "ทำรายการไม่สำเร็จ ลองอีกครั้ง", res.status, data.code);
  return data;
}

interface Paged<T> {
  items: T[];
  total: number;
  next: string | null;
}
const EMPTY = { items: [], total: 0, next: null };

/** Joins a freshly fetched first page onto what is already shown. Null means the list must restart. */
export function mergeFirstPage<T extends { id: string }>(old: Paged<T>, page: Paged<T>): Paged<T> | null {
  if (old.items.length === 0) return page;
  const fresh = new Map(page.items.map((x) => [x.id, x]));
  const overlaps = old.items.some((x) => fresh.has(x.id));
  const merged = [...page.items, ...old.items.filter((x) => !fresh.has(x.id))];
  const complete = old.next === null;
  if (!overlaps || merged.length > page.total || (complete && merged.length !== page.total)) return null;
  return { items: merged, total: page.total, next: old.next };
}

/** A list that loads page by page and picks up new items from other devices every few seconds. */
export function useLiveList<T extends { id: string }>(path: string | null, field: "photos" | "strips") {
  // Remembers which path the items belong to, so one couple's photos never show under another event,
  // not even for the single render between switching and the effect below.
  const [held, setHeld] = useState<{ path: string | null; list: Paged<T>; loaded: boolean }>({ path, list: EMPTY, loaded: false });
  const own = held.path === path;
  const list: Paged<T> = own ? held.list : EMPTY;
  const loaded = own && held.loaded;
  const update = useCallback(
    (next: (old: Paged<T>) => Paged<T>) =>
      setHeld((h) => ({ path, list: next(h.path === path ? h.list : EMPTY), loaded: true })),
    [path]
  );
  const [offline, setOffline] = useState(false);
  const current = useRef(path);
  current.current = path;

  const fetchPage = useCallback(
    async (before?: string | null): Promise<Paged<T> | null> => {
      if (!path) return null;
      const q = before ? `${path.includes("?") ? "&" : "?"}before=${encodeURIComponent(before)}` : "";
      const d = await api(path + q);
      return current.current === path ? { items: d[field], total: d.total, next: d.next } : null;
    },
    [path, field]
  );

  const refresh = useCallback(async () => {
    try {
      const page = await fetchPage();
      if (!page) return;
      update((old) => mergeFirstPage(old, page) ?? page);
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, [fetchPage, update]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => document.visibilityState === "visible" && void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const busy = useRef(false);
  const loadMore = useCallback(async () => {
    if (busy.current || !list.next) return;
    busy.current = true;
    try {
      const page = await fetchPage(list.next);
      if (page) {
        update((old) => {
          const have = new Set(old.items.map((x) => x.id));
          return { items: [...old.items, ...page.items.filter((x) => !have.has(x.id))], total: page.total, next: page.next };
        });
      }
    } catch {
      setOffline(true);
    } finally {
      busy.current = false;
    }
  }, [fetchPage, list.next, update]);

  /** Corrects items already on screen, including those beyond the first page. */
  const change = useCallback(
    (fix: (item: T) => T) => update((old) => ({ ...old, items: old.items.map(fix) })),
    [update]
  );

  return { ...list, offline, loaded, refresh, loadMore, change };
}
