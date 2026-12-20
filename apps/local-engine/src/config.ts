import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import type { TemplateConfig, TemplateSummary } from "@backdrop/shared";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, "../../..");

dotenv.config({ path: path.join(ROOT_DIR, ".env") });

function resolveFromRoot(p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(ROOT_DIR, p);
}

const VIRTUAL_ADAPTER_RE =
  /vethernet|wsl|docker|vmware|virtualbox|vbox|hyper-v|loopback|tailscale|zerotier|hamachi|tun|tap|bluetooth/i;

export function getLanIp(): string {
  const forcedIp = (process.env.HOST_IP || "").trim();
  if (forcedIp) return forcedIp;

  const nets = os.networkInterfaces();
  const candidates: Array<{ address: string; score: number }> = [];

  for (const [name, list] of Object.entries(nets)) {
    for (const net of list ?? []) {
      if (net.family !== "IPv4" || net.internal) continue;
      if (net.address.startsWith("169.254.")) continue; // APIPA link-local

      let score = 0;
      if (VIRTUAL_ADAPTER_RE.test(name)) score -= 100;
      if (/wi-?fi|wlan|wireless/i.test(name)) score += 40;
      else if (/ethernet|eth\d|en\d/i.test(name)) score += 30;

      if (net.address.startsWith("192.168.")) score += 25;
      else if (net.address.startsWith("10.")) score += 15;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(net.address)) score += 5;

      candidates.push({ address: net.address, score });
    }
  }

  if (candidates.length === 0) return "127.0.0.1";
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].address;
}

export const config = {
  port: Number(process.env.PORT || 3001),
  eventName: process.env.EVENT_NAME || "Wedding Reception",
  templateId: process.env.TEMPLATE_ID || "wedding-classic",
  watchDir: resolveFromRoot(process.env.WATCH_DIR || "./runtime/watch_in"),
  outputDir: resolveFromRoot(process.env.OUTPUT_DIR || "./runtime/print_out"),
  dataDir: resolveFromRoot(process.env.DATA_DIR || "./runtime/data"),
  templatesDir: path.join(ROOT_DIR, "templates"),
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || "").trim(),
  printerName: (process.env.PRINTER_NAME || "").trim(),
  paperSize: (process.env.PAPER_SIZE || "").trim(),
  paperCapacity: Math.max(10, Number(process.env.PAPER_CAPACITY || 700)),
  autoPrint: process.env.AUTO_PRINT === "true",
  r2: {
    endpoint: (process.env.R2_ENDPOINT || "").trim(),
    accessKeyId: (process.env.R2_ACCESS_KEY_ID || "").trim(),
    secretAccessKey: (process.env.R2_SECRET_ACCESS_KEY || "").trim(),
    bucket: (process.env.R2_BUCKET || "backdrop-photos").trim(),
    publicUrl: (process.env.R2_PUBLIC_URL || "").trim(),
  },
  bridge: {
    url: (process.env.CLOUD_BRIDGE_URL || "").trim().replace(/\/+$/, ""),
    key: (process.env.CLOUD_BRIDGE_KEY || "").trim(),
    eventId: (process.env.CLOUD_BRIDGE_EVENT_ID || "").trim(),
  },
};

export const bridgeEnabled = Boolean(config.bridge.url && config.bridge.key);

export const cloudEnabled = Boolean(
  config.r2.endpoint && config.r2.accessKeyId && config.r2.secretAccessKey && config.r2.bucket
);

export function ensureRuntimeDirs(): void {
  fs.mkdirSync(config.watchDir, { recursive: true });
  fs.mkdirSync(config.outputDir, { recursive: true });
  fs.mkdirSync(config.templatesDir, { recursive: true });
  fs.mkdirSync(path.join(config.dataDir, "thumbs"), { recursive: true });
  fs.mkdirSync(path.join(config.dataDir, "previews"), { recursive: true });
  fs.mkdirSync(path.join(config.dataDir, "strips"), { recursive: true });
  fs.mkdirSync(path.join(config.dataDir, "events"), { recursive: true });
}

export function listTemplates(): TemplateSummary[] {
  if (!fs.existsSync(config.templatesDir)) return [];
  const dirs = fs
    .readdirSync(config.templatesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const out: TemplateSummary[] = [];
  for (const dir of dirs) {
    const jsonPath = path.join(config.templatesDir, dir, "template.json");
    if (!fs.existsSync(jsonPath)) continue;
    try {
      const tpl = JSON.parse(fs.readFileSync(jsonPath, "utf-8")) as TemplateConfig;
      const framePath = path.join(config.templatesDir, dir, tpl.frameFile);
      if (!fs.existsSync(framePath)) continue;
      out.push({
        ...tpl,
        id: tpl.id || dir,
        layoutMode: tpl.layoutMode || (tpl.strips.length > 1 ? "dual-strip" : "postcard"),
        frameUrl: `/media/templates/${encodeURIComponent(dir)}/frame`,
      });
    } catch (err) {
      console.warn(`[Config] Failed loading template ${dir}:`, err);
    }
  }
  return out;
}

export function loadTemplate(templateId = config.templateId): {
  template: TemplateConfig;
  framePath: string;
} {
  const safeId = path.basename(templateId);
  let tplDir = path.join(config.templatesDir, safeId);
  let jsonPath = path.join(tplDir, "template.json");

  if (!fs.existsSync(jsonPath)) {
    const fallback = listTemplates()[0];
    if (!fallback) {
      throw new Error(`No valid templates found in ${config.templatesDir}`);
    }
    tplDir = path.join(config.templatesDir, fallback.id);
    jsonPath = path.join(tplDir, "template.json");
  }

  const raw = fs.readFileSync(jsonPath, "utf-8");
  const template = JSON.parse(raw) as TemplateConfig;
  template.layoutMode =
    template.layoutMode || (template.strips.length > 1 ? "dual-strip" : "postcard");
  const framePath = path.join(tplDir, template.frameFile);
  return { template, framePath };
}
