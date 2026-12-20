import React, { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { HealthStatus } from "@backdrop/shared";
import {
  IconCheck,
  IconCloud,
  IconCopy,
  IconFolder,
  IconPrinter,
  IconRefresh,
  IconSettings,
  IconWifi,
} from "./Icons";

interface HealthPopoverProps {
  health: HealthStatus | null;
  connected: boolean;
  onCopyUrl: (url: string) => void;
  onOpenSettings: () => void;
  onRetrySync: () => void;
}

export const HealthPopover: React.FC<HealthPopoverProps> = ({
  health,
  connected,
  onCopyUrl,
  onOpenSettings,
  onRetrySync,
}) => {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const isHealthy = Boolean(connected && health?.watcherReady);
  const ipadUrl = health
    ? `http://${health.lanIp}:${window.location.port || "5173"}/gallery?kiosk=1`
    : "";
  const coworkUrl = health
    ? `http://${health.lanIp}:${window.location.port || "5173"}/cowork`
    : "";
  const albumUrl = health
    ? `http://${health.lanIp}:${health.enginePort}/album`
    : "";
  const lowDisk = health?.freeDiskGb !== null && health?.freeDiskGb !== undefined && health.freeDiskGb < 2;

  const remaining = health
    ? Math.max(0, health.paperCapacity - health.totalPrintedSheets)
    : null;
  const lowPaper = remaining !== null && remaining <= 50;

  const handleCopyIpad = () => {
    if (!ipadUrl) return;
    onCopyUrl(ipadUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
          open
            ? "bg-surface border-line-strong text-ink shadow-sm"
            : "bg-surface/80 border-line text-ink-muted hover:text-ink hover:border-line-strong"
        }`}
      >
        <span className="relative flex h-2 w-2">
          {isHealthy && (
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
          )}
          <span
            className={`relative inline-flex rounded-full h-2 w-2 ${
              !connected
                ? "bg-rose-500"
                : lowPaper || (health?.failedUploads ?? 0) > 0
                ? "bg-amber-500"
                : isHealthy
                ? "bg-emerald-500"
                : "bg-amber-500"
            }`}
          />
        </span>
        <span className="hidden sm:inline">
          {!connected
            ? "ขาดการเชื่อมต่อ"
            : health?.printerMode === "mock"
            ? "Mock Ready"
            : "พร้อมพิมพ์"}
        </span>
        {remaining !== null && (
          <span
            className={`hidden md:inline text-[10px] tabular-nums pl-1.5 border-l border-line ${
              lowPaper ? "text-amber-600 dark:text-amber-400 font-semibold" : "text-ink-subtle"
            }`}
          >
            {remaining} แผ่น
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2.5 w-80 rounded-2xl bg-surface-elevated border border-line shadow-modal p-4 z-50 animate-modal-in">
          <div className="flex items-center justify-between pb-3 border-b border-line">
            <div>
              <div className="text-xs font-semibold text-ink">สถานะระบบหน้างาน</div>
              <div className="text-[11px] text-ink-muted">
                {connected ? "เชื่อมต่อ Local Engine แบบเรียลไทม์" : "กำลังรอการเชื่อมต่อ..."}
              </div>
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                connected
                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                  : "bg-rose-500/10 text-rose-600"
              }`}
            >
              {connected ? "LIVE" : "OFFLINE"}
            </span>
          </div>

          {health && (
            <div className="py-3 space-y-2.5 text-xs">
              <div className="flex items-start gap-2.5">
                <IconFolder className="w-4 h-4 text-ink-muted mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between">
                    <span className="text-ink font-medium">Watch Folder</span>
                    <span
                      className={
                        health.watcherReady
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-amber-600"
                      }
                    >
                      {health.watcherReady ? "Active" : "Starting"}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-ink-subtle truncate mt-0.5">
                    {health.watchDir}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <IconPrinter className="w-4 h-4 text-ink-muted shrink-0" />
                <div className="flex-1 flex items-center justify-between">
                  <span className="text-ink font-medium">กระดาษคงเหลือ</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      lowPaper ? "text-amber-600 font-semibold" : "text-ink-muted"
                    }`}
                  >
                    {remaining} / {health.paperCapacity}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <IconCloud className="w-4 h-4 text-ink-muted shrink-0" />
                <div className="flex-1 flex items-center justify-between gap-2">
                  <span className="text-ink font-medium">Cloud Sync</span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-ink-muted">
                      {health.cloudEnabled
                        ? health.failedUploads > 0
                          ? `ล้มเหลว ${health.failedUploads}`
                          : `คิว ${health.pendingUploads}`
                        : "Local-Only"}
                    </span>
                    {health.cloudEnabled && health.failedUploads > 0 && (
                      <button
                        type="button"
                        onClick={onRetrySync}
                        className="inline-flex items-center gap-0.5 text-[10px] text-accent hover:underline"
                      >
                        <IconRefresh className="w-3 h-3" />
                        Retry
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <IconWifi className="w-4 h-4 text-ink-muted shrink-0" />
                <div className="flex-1 flex items-center justify-between">
                  <span className="text-ink font-medium">Camera FTP</span>
                  <span
                    className={`font-mono text-[11px] ${
                      health.ftpRunning
                        ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                        : "text-ink-muted"
                    }`}
                  >
                    {health.ftpRunning
                      ? `:${health.ftpPort} (${health.ftpUploads})`
                      : "ปิดอยู่"}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <IconWifi className="w-4 h-4 text-ink-muted shrink-0" />
                <div className="flex-1 flex items-center justify-between">
                  <span className="text-ink font-medium">LAN Engine</span>
                  <span className="font-mono text-[11px] text-ink-muted">
                    {health.lanIp}:{health.enginePort}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="rounded-xl bg-surface-subtle border border-line px-2.5 py-1.5 text-center">
                  <div className="text-[10px] text-ink-subtle">สแกน QR</div>
                  <div className="text-xs font-semibold text-ink tabular-nums">
                    {health.totalScans}
                  </div>
                </div>
                <div className="rounded-xl bg-surface-subtle border border-line px-2.5 py-1.5 text-center">
                  <div className="text-[10px] text-ink-subtle">ดาวน์โหลด</div>
                  <div className="text-xs font-semibold text-ink tabular-nums">
                    {health.totalDownloads}
                  </div>
                </div>
              </div>

              {health.freeDiskGb !== null && health.freeDiskGb !== undefined && (
                <div className="flex items-center gap-2.5">
                  <span className="w-4 text-center text-[11px] text-ink-muted">SSD</span>
                  <div className="flex-1 flex items-center justify-between">
                    <span className="text-ink font-medium">พื้นที่ว่างในเครื่อง</span>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        lowDisk ? "text-rose-600 font-semibold" : "text-ink-muted"
                      }`}
                    >
                      {health.freeDiskGb} GB
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {ipadUrl && (
            <div className="pt-3 border-t border-line">
              <div className="text-[11px] font-medium text-ink mb-2">
                iPad Kiosk (ซ่อนปุ่ม Operator &amp; พิมพ์ซ้ำ)
              </div>
              <div className="flex items-center gap-3 rounded-xl bg-surface-subtle border border-line p-2.5">
                <div className="bg-white p-1.5 rounded-lg shrink-0 border border-[#E4DFD5]">
                  <QRCodeSVG value={ipadUrl} size={56} fgColor="#1A1917" bgColor="#FFFFFF" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-mono text-ink-muted break-all leading-snug">
                    {ipadUrl}
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyIpad}
                    className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-surface border border-line hover:border-line-strong px-2 py-1 text-[10px] font-medium text-ink transition"
                  >
                    {copied ? (
                      <>
                        <IconCheck className="w-3 h-3 text-emerald-600" />
                        คัดลอกแล้ว
                      </>
                    ) : (
                      <>
                        <IconCopy className="w-3 h-3" />
                        คัดลอกลิงก์ Kiosk
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {albumUrl && (
            <div className="mt-2.5 space-y-1.5">
              <div className="flex items-center justify-between rounded-xl border border-line bg-surface-subtle/60 px-3 py-2 text-[11px]">
                <a
                  href={albumUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-ink hover:text-accent transition"
                >
                  อัลบั้มรวมภาพคืนนี้ (/album)
                </a>
                <button
                  type="button"
                  onClick={() => onCopyUrl(albumUrl)}
                  className="text-accent hover:underline font-medium"
                >
                  คัดลอก
                </button>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-line bg-surface-subtle/60 px-3 py-2 text-[11px]">
                <a
                  href={coworkUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-ink hover:text-accent transition"
                >
                  มือถือผู้ช่วย (/cowork)
                </a>
                <button
                  type="button"
                  onClick={() => onCopyUrl(coworkUrl)}
                  className="text-accent hover:underline font-medium"
                >
                  คัดลอก
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenSettings();
            }}
            className="mt-3 w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface hover:bg-surface-subtle py-2 text-xs font-medium text-ink transition"
          >
            <IconSettings className="w-3.5 h-3.5" />
            ตั้งค่ากรอบ / ข้อความ / กระดาษ
          </button>
        </div>
      )}
    </div>
  );
};
