import path from "node:path";
import chokidar from "chokidar";
import sharp from "sharp";
import { v4 as uuidv4 } from "uuid";
import type { RawPhotoRecord } from "@backdrop/shared";
import { config } from "./config.js";
import { insertRawPhoto } from "./db.js";

const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;

export function startWatchFolder(onNewPhoto: (photo: RawPhotoRecord) => void): {
  isReady: () => boolean;
} {
  let ready = false;

  const watcher = chokidar.watch(config.watchDir, {
    ignoreInitial: false,
    depth: 0,
    awaitWriteFinish: {
      stabilityThreshold: 300,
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

      await sharp(filePath)
        .rotate()
        .toColorspace("srgb")
        .resize(480, 480, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toFile(thumbPath);

      const record = insertRawPhoto({
        id,
        filename,
        filePath,
        thumbFile,
        capturedAt: new Date().toISOString(),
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
