import React from "react";
import type { HealthStatus } from "@backdrop/shared";
import {
  IconChevronLeft,
  IconChevronRight,
  IconCloud,
  IconFrameMark,
  IconGrid,
  IconPrinter,
  IconSettings,
  IconSparkles,
} from "./Icons";

export type RailAction = "studio" | "sharing" | "frames" | "sync" | "event" | "settings" | "new-event";

interface StudioLeftRailProps {
  activeItem: RailAction;
  collapsed: boolean;
  health: HealthStatus | null;
  connected: boolean;
  awaitingCount: number;
  onToggleCollapse: () => void;
  onSelect: (item: RailAction) => void;
}

const RAIL_ITEMS: Array<{
  id: RailAction;
  label: string;
  sublabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: "studio", label: "Studio", sublabel: "จัดกรอบ & พิมพ์", icon: IconFrameMark },
  { id: "sharing", label: "Sharing", sublabel: "จุดแชร์รูป iPad", icon: IconGrid },
  { id: "frames", label: "Frames & LUT", sublabel: "คลังเฟรม & สี", icon: IconSparkles },
  { id: "sync", label: "Sync & FTP", sublabel: "เครื่องพิมพ์ & กล้อง", icon: IconCloud },
  { id: "event", label: "Event & Album", sublabel: "โซน / ปก / สถิติ", icon: IconPrinter },
  { id: "settings", label: "Settings", sublabel: "Cloud & Login", icon: IconSettings },
];

export const StudioLeftRail: React.FC<StudioLeftRailProps> = ({
  activeItem,
  collapsed,
  health,
  connected,
  awaitingCount,
  onToggleCollapse,
  onSelect,
}) => {
  const usedSheets = health?.totalPrintedSheets ?? 0;
  const capacity = health?.paperCapacity ?? 700;
  const remaining = Math.max(0, capacity - usedSheets);
  const pctRemaining = Math.min(100, Math.round((remaining / Math.max(1, capacity)) * 100));

  const pendingUploads = health?.pendingUploads ?? 0;
  const failedUploads = health?.failedUploads ?? 0;
  const cloudLabel = !health?.cloudEnabled
    ? "Local-Only"
    : failedUploads > 0
    ? `ค้าง ${failedUploads}`
    : pendingUploads > 0
    ? `ซิงก์ ${pendingUploads}`
    : "R2 Synced";

  return (
    <aside
      className={`hidden lg:flex flex-col justify-between shrink-0 sticky top-[82px] h-[calc(100vh-82px)] border-r border-line/75 bg-canvas/70 backdrop-blur-xl transition-all duration-300 ease-studio ${
        collapsed ? "w-[72px] px-2 py-4" : "w-[214px] px-3.5 py-5"
      }`}
    >
      <div className="space-y-1.5">
        <div
          className={`flex items-center mb-3 ${
            collapsed ? "justify-center" : "justify-between px-2"
          }`}
        >
          {!collapsed && (
            <span className="text-[9.5px] uppercase tracking-[0.26em] text-ink-subtle font-medium">
              Atelier Menu
            </span>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            className="w-6 h-6 rounded-lg border border-line/80 bg-surface/80 hover:border-accent/50 text-ink-subtle hover:text-ink flex items-center justify-center transition"
            title={collapsed ? "ขยายเมนูซ้าย" : "ย่อเมนูซ้าย"}
          >
            {collapsed ? (
              <IconChevronRight className="w-3.5 h-3.5" />
            ) : (
              <IconChevronLeft className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        <nav className="space-y-1" aria-label="เมนูหลักสตูดิโอ">
          <button
            type="button"
            onClick={() => onSelect("new-event")}
            title={collapsed ? "สร้างงานใหม่ (30 วิ)" : undefined}
            className={`w-full mb-2 flex items-center rounded-xl border border-accent/40 bg-accent-soft/75 hover:bg-accent-soft text-accent transition ${
              collapsed ? "justify-center h-10" : "justify-center gap-1.5 px-3 py-2 text-xs font-medium"
            }`}
          >
            <IconSparkles className="w-3.5 h-3.5 shrink-0" />
            {!collapsed && <span>สร้างงานใหม่ (Wizard)</span>}
          </button>
          {RAIL_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeItem === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                title={collapsed ? `${item.label} — ${item.sublabel}` : undefined}
                className={`w-full relative flex items-center rounded-xl transition-all duration-200 ${
                  collapsed ? "justify-center h-11" : "gap-3 px-3 py-2.5 text-left"
                } ${
                  active
                    ? "bg-surface text-ink border border-accent/35 shadow-sm"
                    : "text-ink-muted hover:text-ink hover:bg-surface/65 border border-transparent"
                }`}
              >
                {active && (
                  <span className="pointer-events-none absolute left-0 top-2.5 bottom-2.5 w-[2px] rounded-full bg-accent" />
                )}
                <Icon className={`w-[17px] h-[17px] shrink-0 ${active ? "text-accent" : ""}`} />
                {!collapsed && (
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="text-[12.5px] font-medium truncate">{item.label}</div>
                    <div className="text-[10px] text-ink-subtle truncate mt-0.5">
                      {item.sublabel}
                    </div>
                  </div>
                )}
                {item.id === "studio" && awaitingCount > 0 && (
                  <span
                    className={`${
                      collapsed ? "absolute top-2 right-2" : "shrink-0"
                    } w-2 h-2 rounded-full bg-amber-500 animate-pulse`}
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2.5">
        <a
          href="https://189weddingstudio.pages.dev/manual"
          target="_blank"
          rel="noreferrer"
          title={collapsed ? "คู่มือช่างภาพ (เปิดหน้าใหม่)" : undefined}
          className={`w-full flex items-center rounded-xl border border-line/75 bg-surface/60 hover:bg-surface hover:border-accent/45 text-ink-muted hover:text-ink transition ${
            collapsed ? "justify-center h-9" : "justify-center gap-1.5 px-3 py-2 text-[11.5px] font-medium"
          }`}
        >
          <svg
            className="w-3.5 h-3.5 shrink-0 text-accent"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
            <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
          </svg>
          {!collapsed && <span>คู่มือช่างภาพ</span>}
        </a>

        {/* Live Mini Status Card (Cloud R2, Paper Roll, FTP) */}
        <button
        type="button"
        onClick={() => onSelect("sync")}
        className={`w-full rounded-2xl border border-line/85 bg-surface/90 hover:border-accent/45 shadow-sm transition-all text-left ${
          collapsed ? "p-2 flex flex-col items-center gap-2" : "p-3.5 space-y-2.5"
        }`}
        title="คลิกเพื่อดูสถานะ Cloud R2, เครื่องพิมพ์ และ FTP"
      >
        {collapsed ? (
          <>
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                !connected
                  ? "bg-rose-500"
                  : failedUploads > 0
                  ? "bg-amber-500"
                  : health?.cloudEnabled
                  ? "bg-emerald-500"
                  : "bg-ink-subtle"
              }`}
            />
            <span className="text-[9px] font-mono tabular-nums text-ink-muted">
              {remaining}
            </span>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                <span
                  className={`w-2 h-2 rounded-full ${
                    !connected
                      ? "bg-rose-500"
                      : failedUploads > 0
                      ? "bg-amber-500 animate-pulse"
                      : health?.cloudEnabled
                      ? "bg-emerald-500"
                      : "bg-ink-subtle"
                  }`}
                />
                {connected ? cloudLabel : "Offline"}
              </span>
              <span className="text-[10px] font-mono text-ink-subtle">
                {health?.ftpRunning ? `FTP :${health.ftpPort}` : "FTP Off"}
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] text-ink-muted tabular-nums">
                <span>กระดาษคงเหลือ</span>
                <span className={remaining <= 50 ? "text-amber-600 font-semibold" : "font-medium text-ink"}>
                  {remaining} / {capacity}
                </span>
              </div>
              <div className="h-1 rounded-full bg-surface-subtle overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    remaining <= 15
                      ? "bg-rose-500"
                      : remaining <= 50
                      ? "bg-amber-500"
                      : "bg-accent"
                  }`}
                  style={{ width: `${pctRemaining}%` }}
                />
              </div>
            </div>
          </>
        )}
      </button>
      </div>
    </aside>
  );
};
