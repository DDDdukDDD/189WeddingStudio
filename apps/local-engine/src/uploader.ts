import fs from "node:fs";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import type { UploadStatus } from "@backdrop/shared";
import { cloudEnabled, config } from "./config.js";
import {
  getPendingUploadJobs,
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
