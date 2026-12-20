import { useState } from "react";
import { Split } from "./Split";

export function Home({ fromAlbum = false, title, note }: { fromAlbum?: boolean; title?: string; note?: string }) {
  const [code, setCode] = useState("");
  const clean = code.trim().replace(/^#/, "").replace(/[^a-zA-Z0-9-]/g, "");
  return (
    <Split>
      <h1>{title || (fromAlbum ? "เปิดอัลบั้มจากการ์ดของคุณ" : "รับรูปของคุณ")}</h1>
      <p className="mute">
        {note ||
          (fromAlbum
            ? "สแกน QR บนการ์ด แล้วแตะ “ทั้งอัลบั้ม” หรือกรอกรหัสใต้รูป"
            : "สแกน QR บนการ์ด หรือกรอกรหัสใต้รูป")}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (clean) window.location.href = `/p/${clean}`;
        }}
      >
        <label className="field">
          รหัสรูป
          <input id="code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="7f3e925e-62c1" autoCapitalize="none" autoComplete="off" spellCheck={false} />
        </label>
        <button className="go" disabled={!clean}>เปิดรูป</button>
      </form>
      <p className="small mute">189 Wedding Studio · <a href="/studio">ทีมงาน</a></p>
    </Split>
  );
}
