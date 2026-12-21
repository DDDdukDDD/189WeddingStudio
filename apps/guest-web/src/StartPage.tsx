import { useEffect } from "react";
import { Setup } from "./studio/Setup";

/** The setup guide without signing in, to send to someone who has never used the system. */
export function StartPage({ files = "/manual" }: { files?: string }) {
  useEffect(() => {
    document.title = "เริ่มใช้ครั้งแรก 189 Wedding Studio";
  }, []);
  return (
    <main className="page manual start">
      <header>
        <h1>เริ่มใช้ครั้งแรก</h1>
        <p className="mute">เลือกแบบงาน แล้วทำตามทีละขั้น ติดตรงไหนถ่ายหน้าจอส่งให้เจ้าของระบบได้เลย</p>
      </header>
      <Setup files={files} />
      <p className="no-print">
        <a href="/manual">คู่มือฉบับเต็ม</a>
      </p>
    </main>
  );
}
