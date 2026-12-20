import React, { useState } from "react";
import type { AuthRole, AuthStatus } from "@backdrop/shared";
import { Split } from "../../../guest-web/src/Split";
import cover from "../../../guest-web/public/cover.jpg";

interface LoginScreenProps {
  engineUrl: string;
  authStatus: AuthStatus | null;
  onLoginSuccess: (token: string, role: AuthRole) => void;
}

const ROLES: Array<[AuthRole, string, string]> = [
  ["operator", "โต๊ะหลัก", "ทำการ์ด พิมพ์ และตั้งค่างาน"],
  ["cowork", "ผู้ช่วย", "ทำการ์ดแล้วส่งให้โต๊ะหลักพิมพ์"],
  ["sharing", "จอแขก", "ให้แขกเปิดรูปและสแกน QR เท่านั้น"],
];

export const LoginScreen: React.FC<LoginScreenProps> = ({ engineUrl, authStatus, onLoginSuccess }) => {
  const [role, setRole] = useState<AuthRole>(() => {
    const path = window.location.pathname;
    return path.startsWith("/gallery") ? "sharing" : path.startsWith("/cowork") ? "cowork" : "operator";
  });
  const [passcode, setPasscode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [, label, description] = ROLES.find(([id]) => id === role)!;
  const ready = authStatus ? authStatus.configured[role] : true;

  const signIn = async (e: React.FormEvent) => {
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
      if (res.ok) onLoginSuccess(data.token, data.role as AuthRole);
      else setError(data?.error || "เข้าใช้งานไม่สำเร็จ");
    } catch {
      setError("ติดต่อโน้ตบุ๊กหน้างานไม่ได้ ตรวจว่าอยู่ Wi-Fi เดียวกัน");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Split image={cover}>
      <h1>189<br />Wedding Studio</h1>
      <div className="opts" role="group" aria-label="เครื่องนี้ใช้ทำอะไร">
        {ROLES.map(([id, name]) => (
          <button
            key={id}
            type="button"
            aria-pressed={role === id}
            onClick={() => {
              setRole(id);
              setError("");
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <p className="mute">{description}</p>
      {ready ? (
        <form onSubmit={signIn}>
          <label className="field">
            รหัส{label}
            <input
              id="passcode"
              type="password"
              value={passcode}
              onChange={(e) => {
                setPasscode(e.target.value);
                setError("");
              }}
              autoFocus
              autoComplete="current-password"
            />
          </label>
          {error && <p className="bad" role="alert">{error}</p>}
          <button className="go" disabled={!passcode.trim() || submitting}>
            {submitting ? "กำลังเข้า" : "เข้าใช้งาน"}
          </button>
        </form>
      ) : (
        <p style={{ maxWidth: "34ch" }}>
          ยังไม่ได้ตั้งรหัส{label} เปิดโน้ตบุ๊กหน้างาน ไปที่ “ตั้งค่า” แล้วเลือก “รหัสและสำรองข้อมูล”
        </p>
      )}
    </Split>
  );
};
