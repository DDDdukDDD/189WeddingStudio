import path from "node:path";
import chokidar from "chokidar";
import sharp from "sharp";
import { v4 as uuidv4 } from "uuid";
import type { RawPhotoRecord } from "@backdrop/shared";
import { config } from "./config.js";
import { getActiveEvent, getEventDhashes, insertRawPhoto } from "./db.js";
import { analyzeBufferQuality } from "./pic-guard.js";

/** Photos added by hand know which part of the day they belong to; camera photos use the event's choice. */
export const chosenFolder = new Map<string, string>();

const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;

export function startWatchFolder(onNewPhoto: (photo: RawPhotoRecord) => void): {
  isReady: () => boolean;
} {
  let ready = false;

  const watcher = chokidar.watch(config.watchDir, {
    ignoreInitial: false,
    // Some camera programs make a folder per day inside the one they are given.
    depth: 2,
    awaitWriteFinish: {
      stabilityThreshold: 450,
      pollInterval: 100,
    },
  });

  watcher.on("ready", () => {
    ready = true;
    console.log(`[Watcher] Ready and monitoring: ${config.watchDir}`);
  });

  watcher.on("add", async (filePath) => {
    if (!IMAGE_EXT.test(filePath)) return;

    try {
      const id = uuidv4();
      const filename = path.basename(filePath);
      const thumbFile = `${id}.jpg`;
      const thumbPath = path.join(config.dataDir, "thumbs", thumbFile);

      // Single-decode pass: decode huge camera file ONCE into a 512px working buffer
      const workBuf = await sharp(filePath)
        .rotate()
        .toColorspace("srgb")
        .resize(512, 512, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 88 })
        .toBuffer();

      await sharp(workBuf)
        .resize(480, 480, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 82, mozjpeg: true })
        .toFile(thumbPath);

      const activeEvent = getActiveEvent();
      const chosen = chosenFolder.get(filename);
      chosenFolder.delete(filename);
      let guard: Awaited<ReturnType<typeof analyzeBufferQuality>> | null = null;
      try {
        guard = await analyzeBufferQuality(workBuf, getEventDhashes(activeEvent.id));
      } catch (qErr) {
        console.warn(`[PicGuard] Skip quality check for ${filename}:`, qErr);
      }

      const record = insertRawPhoto({
        id,
        filename,
        filePath,
        thumbFile,
        capturedAt: new Date().toISOString(),
        folder:
          chosen !== undefined && (!chosen || activeEvent.folders.includes(chosen))
            ? chosen
            : activeEvent.activeFolder || "",
        qualityScore: guard?.qualityScore ?? null,
        qualityFlags: guard?.qualityFlags ?? [],
        sharpness: guard?.sharpness ?? null,
        avgLuma: guard?.avgLuma ?? null,
        dhash: guard?.dhash ?? "",
      });

      if (record) {
        console.log(`[Watcher] Captured: ${filename}`);
        onNewPhoto(record);
      }
    } catch (err) {
      console.error(`[Watcher] Failed processing ${filePath}:`, err);
    }
  });

  return { isReady: () => ready };
}
