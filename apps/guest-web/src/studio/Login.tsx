import { useEffect, useState } from "react";
import { Split } from "../Split";
import { api, type Role } from "./api";

/** `again`: the sign-in ran out while the Studio was open; it waits behind this screen. */
export function Login({ onDone, again }: { onDone: (role: Role) => void; again?: boolean }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState("");

  useEffect(() => {
    api("/health")
      .then((h) => {
        if (!h.dbBound || !h.r2Bound) {
          setSetup("ยังไม่ได้เชื่อมฐานข้อมูลหรือที่เก็บรูปบน Cloudflare ดูขั้นตอนใน CLOUD_STUDIO_SETUP.md");
        } else if (!h.authConfigured) setSetup("ยังไม่ได้ตั้ง OWNER_PIN บน Cloudflare");
      })
      .catch(() => {});
  }, []);

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onDone((await api("/auth/login", "POST", { pin })).role);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Split>
      <h1>189<br />Wedding Studio</h1>
      {setup && <p className="bad">{setup}</p>}
      {again && <p>หมดเวลาเข้าระบบ ใส่รหัสอีกครั้ง กล้องและการ์ดที่ทำไว้ยังอยู่ รูปที่ถ่ายระหว่างนี้จะขึ้นเอง</p>}
      <form onSubmit={signIn}>
        <label className="field">
          รหัสทีมงาน
          <input
            id="pin"
            type="password"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            autoComplete="current-password"
            autoFocus
          />
        </label>
        {error && <p className="bad" role="alert">{error}</p>}
        <button className="go" disabled={busy || pin.length < 4}>
          {busy ? "กำลังเข้า" : "เข้าใช้งาน"}
        </button>
      </form>
      <p className="small mute"><a href="/manual">คู่มือ</a></p>
    </Split>
  );
}
