import fs from "node:fs";
import path from "node:path";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import type { UploadStatus } from "@backdrop/shared";
import { cloudEnabled, config } from "./config.js";
import {
  getActiveEvent,
  getEventById,
  getEventMediaFilename,
  getPendingUploadJobs,
  getPrintJobById,
  getStudioSettings,
  listPrintJobs,
  recoverStuckUploads,
  updateUploadStatus,
} from "./db.js";

let s3Client: S3Client | null = null;
const backoffUntil = new Map<string, number>();

if (cloudEnabled) {
  s3Client = new S3Client({
    region: "auto",
    endpoint: config.r2.endpoint,
    credentials: {
      accessKeyId: config.r2.accessKeyId,
      secretAccessKey: config.r2.secretAccessKey,
    },
  });
}

function nextBackoffMs(retryCount: number): number {
  const schedule = [3_000, 6_000, 15_000, 30_000, 60_000, 120_000, 300_000];
  return schedule[Math.min(retryCount, schedule.length - 1)];
}

let triggerFn: (() => void) | null = null;

export function triggerImmediateSync(): void {
  backoffUntil.clear();
  if (triggerFn) triggerFn();
}

export async function syncCloudAlbumSnapshot(
  eventId?: string
): Promise<{ ok: boolean; key?: string; count?: number; reason?: string }> {
  if (!cloudEnabled || !s3Client || !config.r2.publicUrl) {
    return { ok: false, reason: "R2 not enabled" };
  }
  const pubBase = config.r2.publicUrl.replace(/\/+$/, "");
  const evt = (eventId ? getEventById(eventId) : null) || getActiveEvent();
  const settings = getStudioSettings();
  const jobs = listPrintJobs(500, evt.id).filter((j) => j.uploadStatus === "uploaded");

  // Upload cover banner & logo PNG if present locally
  let coverUrl: string | null = null;
  const coverFile = getEventMediaFilename(evt.id, "cover");
  if (coverFile) {
    const localCover = path.join(config.dataDir, "events", path.basename(coverFile));
    if (fs.existsSync(localCover)) {
      const key = `events/${evt.id}/${path.basename(coverFile)}`;
      await s3Client.send(
        new PutObjectCommand({
          Bucket: config.r2.bucket,
          Key: key,
          Body: await fs.promises.readFile(localCover),
          ContentType: "image/jpeg",
          CacheControl: "public, max-age=86400",
        })
      );
      coverUrl = `${pubBase}/${key}`;
    }
  }

  let logoUrl: string | null = null;
  const logoFile = getEventMediaFilename(evt.id, "logo");
  if (logoFile) {
    const localLogo = path.join(config.dataDir, "events", path.basename(logoFile));
    if (fs.existsSync(localLogo)) {
      const key = `events/${evt.id}/${path.basename(logoFile)}`;
      await s3Client.send(
        new PutObjectCommand({
          Bucket: config.r2.bucket,
          Key: key,
          Body: await fs.promises.readFile(localLogo),
          ContentType: "image/png",
          CacheControl: "public, max-age=86400",
        })
      );
      logoUrl = `${pubBase}/${key}`;
    }
  }

  const folders = Array.from(
    new Set([...(evt.folders || []), ...jobs.map((j) => j.folder || "").filter(Boolean)])
  );

  const payload = {
    id: evt.id,
    title:
      settings.branding.showCustomText && settings.branding.title
        ? settings.branding.title
        : evt.name,
    dateText: evt.dateText || "",
    studioCredit: evt.studioCredit || "189 Wedding Studio",
    themeAccent: /^#[0-9a-fA-F]{6}$/.test(evt.themeAccent) ? evt.themeAccent : "#9E7C44",
    pdpaEnabled: Boolean(evt.pdpaEnabled),
    expiresAt: evt.expiresAt || null,
    coverUrl,
    logoUrl,
    folders,
    updatedAt: new Date().toISOString(),
    items: jobs.map((j) => ({
      uuid: j.uuid,
      stripUrl: `${pubBase}/strips/${j.uuid}.jpg`,
      folder: j.folder || "",
      createdAt: j.createdAt,
    })),
  };

  const jsonBody = JSON.stringify(payload);
  await s3Client.send(
    new PutObjectCommand({
      Bucket: config.r2.bucket,
      Key: `albums/${evt.id}.json`,
      Body: jsonBody,
      ContentType: "application/json; charset=utf-8",
      CacheControl: "public, max-age=30",
    })
  );
  await s3Client.send(
    new PutObjectCommand({
      Bucket: config.r2.bucket,
      Key: "albums/latest.json",
      Body: jsonBody,
      ContentType: "application/json; charset=utf-8",
      CacheControl: "public, max-age=30",
    })
  );
  console.log(`[CloudSync] Updated albums/${evt.id}.json & albums/latest.json (${jobs.length} items)`);
  return { ok: true, key: `albums/${evt.id}.json`, count: jobs.length };
}

export function startCloudSyncWorker(
  onStatusChange: (jobId: string, status: UploadStatus) => void
): void {
  const recovered = recoverStuckUploads();
  if (recovered > 0) {
    console.log(`[CloudSync] Recovered ${recovered} interrupted upload(s).`);
  }

  if (!cloudEnabled || !s3Client) {
    console.log("[CloudSync] R2 credentials not set — running in Local-Only mode.");
    return;
  }

  console.log(`[CloudSync] Enabled -> bucket: ${config.r2.bucket}`);
  let busy = false;

  const tick = async () => {
    if (busy || !s3Client) return;
    const jobs = getPendingUploadJobs(5);
    if (jobs.length === 0) return;

    const now = Date.now();
    const dueJobs = jobs.filter((j) => (backoffUntil.get(j.id) ?? 0) <= now);
    if (dueJobs.length === 0) return;

    busy = true;
    try {
      for (const job of dueJobs) {
        if (!fs.existsSync(job.strip_file)) {
          updateUploadStatus(job.id, "failed", true);
          backoffUntil.set(job.id, Date.now() + nextBackoffMs(job.retry_count));
          continue;
        }

        updateUploadStatus(job.id, "uploading");
        onStatusChange(job.id, "uploading");

        try {
          const body = await fs.promises.readFile(job.strip_file);
          await s3Client.send(
            new PutObjectCommand({
              Bucket: config.r2.bucket,
              Key: `strips/${job.uuid}.jpg`,
              Body: body,
              ContentType: "image/jpeg",
              CacheControl: "public, max-age=2592000",
            })
          );
          backoffUntil.delete(job.id);
          updateUploadStatus(job.id, "uploaded");
          onStatusChange(job.id, "uploaded");
          console.log(`[CloudSync] Uploaded strips/${job.uuid}.jpg`);

          // Best-effort metadata JSON (+ optional PNG logo) so Cloudflare Pages renders full event branding
          try {
            const fullJob = getPrintJobById(job.id);
            const evt =
              (fullJob?.eventId ? getEventById(fullJob.eventId) : null) ||
              getActiveEvent();
            const settings = getStudioSettings();
            let logoPathKey: string | null = null;
            const logoFile = getEventMediaFilename(evt.id, "logo");
            if (logoFile) {
              const localLogo = path.join(config.dataDir, "events", path.basename(logoFile));
              if (fs.existsSync(localLogo)) {
                logoPathKey = `events/${evt.id}/${path.basename(logoFile)}`;
                const logoBuf = await fs.promises.readFile(localLogo);
                await s3Client.send(
                  new PutObjectCommand({
                    Bucket: config.r2.bucket,
                    Key: logoPathKey,
                    Body: logoBuf,
                    ContentType: "image/png",
                    CacheControl: "public, max-age=86400",
                  })
                );
              }
            }
            const metaPayload = {
              uuid: job.uuid,
              title:
                settings.branding.showCustomText && settings.branding.title
                  ? settings.branding.title
                  : evt.name,
              dateText: evt.dateText || "",
              studioCredit: evt.studioCredit || "189 Wedding Studio",
              themeAccent: /^#[0-9a-fA-F]{6}$/.test(evt.themeAccent)
                ? evt.themeAccent
                : "#9E7C44",
              logoUrl:
                logoPathKey && config.r2.publicUrl
                  ? `${config.r2.publicUrl.replace(/\/+$/, "")}/${logoPathKey}`
                  : null,
              pdpaEnabled: Boolean(evt.pdpaEnabled),
              expiresAt: evt.expiresAt || null,
              folder: fullJob?.folder || "",
            };
            await s3Client.send(
              new PutObjectCommand({
                Bucket: config.r2.bucket,
                Key: `meta/${job.uuid}.json`,
                Body: JSON.stringify(metaPayload),
                ContentType: "application/json; charset=utf-8",
                CacheControl: "public, max-age=3600",
              })
            );
          } catch (metaErr) {
            console.warn(`[CloudSync] Meta JSON skipped for ${job.uuid}:`, metaErr);
          }

          // Update cloud album snapshot in background (best effort)
          try {
            const fullJob = getPrintJobById(job.id);
            await syncCloudAlbumSnapshot(fullJob?.eventId || undefined);
          } catch (albErr) {
            console.warn("[CloudSync] Album snapshot skipped:", albErr);
          }
        } catch (err) {
          const delayMs = nextBackoffMs(job.retry_count);
          backoffUntil.set(job.id, Date.now() + delayMs);
          console.warn(
            `[CloudSync] Upload failed for ${job.uuid} (retry in ${Math.round(delayMs / 1000)}s):`,
            err
          );
          updateUploadStatus(job.id, "failed", true);
          onStatusChange(job.id, "failed");
        }
      }
    } finally {
      busy = false;
    }
  };

  triggerFn = () => {
    void tick();
  };

  setInterval(() => {
    void tick();
  }, 3000);
}
