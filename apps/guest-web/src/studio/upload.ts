import { resizeImageForCloud } from "../lib/canvasComposer";
import { api } from "./api";

export type Ready = Awaited<ReturnType<typeof resizeImageForCloud>>;

/** Fails when the file is not a picture this browser can open. */
export const preparePhoto = (file: File): Promise<Ready> => resizeImageForCloud(file, 2400, 0.88);

export async function uploadPhoto(eventId: string, r: Ready, folder: string): Promise<void> {
  const fd = new FormData();
  fd.append("file", r.fullBlob, r.filename);
  fd.append("thumb", r.thumbBlob, "thumb.jpg");
  fd.append("filename", r.filename);
  fd.append("folder", folder);
  fd.append("width", String(r.width));
  fd.append("height", String(r.height));
  await api(`/events/${eventId}/photos`, "POST", fd);
}
