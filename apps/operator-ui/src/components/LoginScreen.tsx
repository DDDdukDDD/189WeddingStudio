import React, { useState } from "react";
import type { AuthRole, AuthStatus } from "@backdrop/shared";
import { IconEye, IconEyeOff, IconLoader, IconLock, IconMoon, IconSun } from "./Icons";

interface LoginScreenProps {
  engineUrl: string;
  authStatus: AuthStatus | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onLoginSuccess: (token: string, role: AuthRole) => void;
}

const ROLE_OPTIONS: Array<{ id: AuthRole; label: string; desc: string }> = [
  { id: "operator", label: "Operator", desc: "เจ้าของงาน / โต๊ะหลัก — เข้าถึงทุกฟีเจอร์และพิมพ์ทันที" },
  { id: "cowork", label: "Cowork", desc: "ผู้ช่วยมือถือ — เลือกรูปและส่งเข้าคิวอนุมัติพิมพ์" },
  { id: "sharing", label: "Sharing", desc: "จุดแชร์รูป iPad — เปิดดูและสแกน QR เท่านั้น" },
];

export const LoginScreen: React.FC<LoginScreenProps> = ({
  engineUrl,
  authStatus,
  darkMode,
  onToggleDarkMode,
  onLoginSuccess,
}) => {
  const [role, setRole] = useState<AuthRole>("operator");
  const [passcode, setPasscode] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const activeMeta = ROLE_OPTIONS.find((r) => r.id === role)!;
  const isConfigured = authStatus ? authStatus.configured[role] : true;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim() || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`${engineUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, passcode: passcode.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "เข้าสู่ระบบไม่สำเร็จ");
        return;
      }
      onLoginSuccess(data.token, data.role as AuthRole);
    } catch {
      setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์สตูดิโอได้");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-canvas text-ink flex flex-col items-center justify-center px-5 py-10 relative">
      <button
        type="button"
        onClick={onToggleDarkMode}
        className="fixed top-5 right-5 w-9 h-9 rounded-full border border-line bg-surface/85 hover:border-accent/50 text-ink-muted hover:text-ink flex items-center justify-center transition"
        aria-label="สลับธีมสี"
      >
        {darkMode ? <IconSun className="w-4 h-4" /> : <IconMoon className="w-4 h-4" />}
      </button>

      <div className="w-full max-w-[420px] rounded-2xl bg-surface border border-line/90 shadow-modal px-7 sm:px-9 py-10 animate-modal-in">
        {/* Monogram Seal & Heading */}
        <div className="flex flex-col items-center text-center">
          <span className="monogram-seal relative w-14 h-14 rounded-2xl bg-gradient-to-br from-surface via-surface to-accent-soft/60 border border-accent/45 text-accent flex items-center justify-center">
            <span className="pointer-events-none absolute inset-[4px] rounded-xl border border-accent/25" />
            <span className="font-display text-[20px] font-medium tracking-[0.04em] leading-none">
              189
            </span>
          </span>
          <div className="mt-4 flex items-baseline gap-1.5">
            <span className="font-display text-[21px] font-medium tracking-[0.08em] text-accent">
              189
            </span>
            <span className="font-serif italic text-[26px] font-medium text-ink">
              Wedding Studio
            </span>
          </div>
          <div className="mt-1 inline-flex items-center gap-2.5 text-[9.5px] font-medium uppercase tracking-[0.28em] text-ink-subtle">
            <span className="h-px w-5 bg-accent/50" />
            <span>Studio Access</span>
            <span className="h-px w-5 bg-accent/50" />
          </div>
          <p className="mt-2.5 text-xs font-light text-ink-muted">
            {authStatus?.isPublicAccess
              ? "กำลังเข้าถึงจากเครือข่ายภายนอก กรุณายืนยันตัวตนก่อนใช้งาน"
              : "เลือกสิทธิ์และกรอกรหัสผ่านเพื่อเข้าสู่ระบบสตูดิโอ"}
          </p>
        </div>

        {/* Role Selector */}
        <div className="mt-7 grid grid-cols-3 rounded-xl bg-surface-subtle/80 border border-line p-1 gap-1">
          {ROLE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setRole(opt.id);
                setError("");
              }}
              className={`rounded-lg py-2 text-[11.5px] font-medium tracking-[0.02em] transition-all ${
                role === opt.id
                  ? "bg-surface text-ink border border-accent/35 shadow-sm"
                  : "text-ink-muted hover:text-ink border border-transparent"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <p className="mt-2.5 text-center text-[11px] text-ink-subtle min-h-[18px]">
          {activeMeta.desc}
        </p>

        {/* Form */}
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {!isConfigured && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-[11.5px] text-amber-800 dark:text-amber-300 leading-relaxed text-center">
              ยังไม่ได้ตั้งรหัสสำหรับโหมด <b>{activeMeta.label}</b> — เปิดจากโน้ตบุ๊กหน้างานเพื่อตั้งรหัสที่ Settings → Cloud &amp; Kiosk ก่อนนะครับ
            </div>
          )}

          <div>
            <label className="block text-[10.5px] font-medium uppercase tracking-[0.18em] text-ink-subtle mb-1.5">
              Passcode / PIN
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-subtle">
                <IconLock className="w-4 h-4" />
              </span>
              <input
                type={showPass ? "text" : "password"}
                value={passcode}
                onChange={(e) => {
                  setPasscode(e.target.value);
                  setError("");
                }}
                autoFocus
                autoComplete="current-password"
                placeholder="กรอกรหัสผ่านของสิทธิ์นี้"
                className="w-full rounded-xl border border-line bg-surface-subtle/50 pl-10 pr-10 py-3 text-sm text-ink tracking-[0.16em] placeholder:tracking-normal placeholder:text-ink-subtle focus:outline-none focus:border-accent/70 focus:bg-surface transition"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-subtle hover:text-ink p-1"
                aria-label="แสดงหรือซ่อนรหัสผ่าน"
              >
                {showPass ? <IconEyeOff className="w-4 h-4" /> : <IconEye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 text-center">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={!passcode.trim() || submitting || !isConfigured}
            className="w-full rounded-xl bg-btn-primary hover:bg-btn-primary-hover disabled:opacity-40 py-3.5 text-[13.5px] font-medium tracking-[0.04em] text-btn-primary-text shadow-card hover:shadow-strip transition-all inline-flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <IconLoader className="w-4 h-4 animate-spin" />
                กำลังตรวจสอบ...
              </>
            ) : (
              `เข้าสู่ระบบ (${activeMeta.label})`
            )}
          </button>
        </form>

        <div className="mt-7 pt-5 border-t border-line/70 flex items-center justify-center gap-2 text-[10px] uppercase tracking-[0.22em] text-ink-subtle">
          <span className="w-1.5 h-1.5 rounded-full bg-accent/70" />
          <span>Protected Session • 24h</span>
        </div>
      </div>
    </div>
  );
};
