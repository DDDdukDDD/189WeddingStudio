export { smoothSkin } from "./skin.js";
export { DEFAULT_CROP, placePhoto, type SlotAdjustment } from "./crop.js";
import type { PhotoFilter } from "./tone.js";
export { TONES, toneById, applyMatrix, type PhotoFilter } from "./tone.js";
import type { SlotAdjustment } from "./crop.js";

export interface SlotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextAreaRect {
  x: number;
  y: number;
  width: number;
  height: number;
  align?: "left" | "center";
  coverBg?: string;
  /** The frame picture has no sample words of its own, so the names are always drawn. */
  noSample?: boolean;
}

export interface StripLayout {
  photoSlots: SlotRect[];
  qrSlot: SlotRect;
  textArea?: TextAreaRect;
}

export interface PhotoLabSettings {
  brightness: number; // -30 .. 30
  contrast: number; // -30 .. 30
  warmth: number; // -30 .. 30
  saturation: number; // -50 .. 50
  softGlow: number; // 0 .. 40 (subtle wedding skin softness approximation)
  skin: number; // 0 .. 100 (evens skin, keeps eyes, hair and lace sharp)
}

export const DEFAULT_PHOTO_LAB: PhotoLabSettings = {
  brightness: 0,
  contrast: 0,
  warmth: 0,
  saturation: 0,
  softGlow: 0,
  skin: 0,
};

export interface EventBranding {
  title: string;
  subtitle: string;
  footerText: string;
  showCustomText: boolean;
}

export type QualityFlag = "blurry" | "dark" | "overexposed" | "duplicate";

export interface EventProfile {
  id: string;
  name: string;
  dateText: string;
  studioCredit: string;
  watermarkEnabled: boolean;
  themeAccent: string;
  pdpaEnabled: boolean;
  expiresAt: string | null;
  folders: string[];
  activeFolder: string;
  coverUrl: string | null;
  logoUrl: string | null;
  createdAt: string;
}

export interface StudioSettings {
  activeTemplateId: string;
  activeEventId: string;
  activeLutId: string; // "" = none
  branding: EventBranding;
  photoLab: PhotoLabSettings;
  paperCapacity: number;
  sheetsBaseline: number;
  kioskPin: string;
  printerOverride: string; // "" = use .env default, "mock" = force Mock, else OS printer name
  autoPrintCowork: boolean;
  ftpEnabled: boolean;
  ftpPort: number;
  ftpUser: string;
  ftpPass: string;
}

export interface LutInfo {
  id: string;
  name: string;
  size: number;
  type: "3d" | "1d";
  filename: string;
}

export interface TemplateConfig {
  id: string;
  name: string;
  description?: string;
  layoutMode?: "dual-strip" | "postcard";
  canvasWidth: number;
  canvasHeight: number;
  dpi: number;
  photosRequired: number;
  frameFile: string;
  strips: StripLayout[];
}

export interface TemplateSummary extends TemplateConfig {
  frameUrl: string;
}

export interface RawPhotoRecord {
  id: string;
  filename: string;
  filePath: string;
  thumbUrl: string;
  rawUrl: string;
  capturedAt: string;
  hidden: boolean;
  eventId?: string;
  folder?: string;
  usedCount?: number;
  qualityScore?: number | null;
  qualityFlags?: QualityFlag[];
  sharpness?: number | null;
  avgLuma?: number | null;
}

export type PrintStatus =
  | "awaiting_approval"
  | "pending"
  | "printing"
  | "printed"
  | "mock_printed"
  | "failed";
export type UploadStatus = "pending" | "uploading" | "uploaded" | "skipped" | "failed";

export interface PrintJobRecord {
  id: string;
  uuid: string;
  photoIds: string[];
  copies: number;
  printFileUrl: string;
  stripFileUrl: string;
  printPdfUrl?: string;
  guestUrl: string;
  localGuestUrl: string;
  printStatus: PrintStatus;
  uploadStatus: UploadStatus;
  templateId?: string | null;
  eventId?: string | null;
  folder?: string;
  filter?: PhotoFilter;
  retryCount?: number;
  scanCount?: number;
  downloadCount?: number;
  createdBy?: string;
  createdAt: string;
  errorMessage?: string | null;
}

export interface AlbumAnalytics {
  totalStrips: number;
  totalScans: number;
  totalDownloads: number;
  totalSheets: number;
  awaitingApproval: number;
  topJobs: Array<{ uuid: string; scans: number; downloads: number; stripFileUrl: string }>;
}

export interface FtpStatus {
  enabled: boolean;
  running: boolean;
  host: string;
  port: number;
  username: string;
  password: string;
  uploadsReceived: number;
  lastUploadAt: string | null;
  error?: string | null;
}

export interface HealthStatus {
  watchDir: string;
  watcherReady: boolean;
  printerName: string;
  printerMode: "hardware" | "mock";
  cloudEnabled: boolean;
  pendingUploads: number;
  failedUploads: number;
  /** Cards of this event that guests can already open, out of all its cards. */
  cardsUploaded: number;
  cardsTotal: number;
  /** Camera photos of this event sent on to Cloud Studio. */
  relayed: number;
  relayTotal: number;
  relayFailed: number;
  pendingPrints: number;
  awaitingApprovalCount: number;
  totalPrintedSheets: number;
  paperCapacity: number;
  activeTemplateId: string;
  activeEventId: string;
  activeEventName: string;
  ftpRunning: boolean;
  ftpPort: number;
  ftpUploads: number;
  totalScans: number;
  totalDownloads: number;
  freeDiskGb: number | null;
  lanIp: string;
  enginePort: number;
  bridgeEnabled?: boolean;
  bridgeOnline?: boolean;
  bridgePrintedCount?: number;
  bridgeLastError?: string | null;
}

export interface PrinterDeviceInfo {
  name: string;
  deviceId: string;
  paperSizes: string[];
}

export type AuthRole = "operator" | "cowork" | "sharing";

export interface AuthStatus {
  authRequired: boolean;
  authenticated: boolean;
  role: AuthRole | null;
  requireLoginOnLan: boolean;
  isPublicAccess: boolean;
  isLocalHost: boolean;
  configured: {
    operator: boolean;
    cowork: boolean;
    sharing: boolean;
  };
  activeSessions: number;
}

export interface AuthConfigUpdate {
  requireLoginOnLan?: boolean;
  operatorPin?: string | null; // string = set/change, null = clear, undefined = keep
  coworkPin?: string | null;
  sharingPin?: string | null;
}

export function buildGuestPhotoUrl(baseUrl: string, uuid: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return `${cleanBase}/p/${uuid}?openExternalBrowser=1`;
}
