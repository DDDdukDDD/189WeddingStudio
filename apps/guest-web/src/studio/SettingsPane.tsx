import { useEffect, useState } from "react";
import { api, type Role } from "./api";
import { ThemePicker } from "./ThemePicker";

const size = (n: number) =>
  n < 1e8 ? `${(n / 1048576).toFixed(0)} MB` : `${(n / 1073741824).toFixed(1)} GB`;

export interface Health {
  privateBucketBound?: boolean;
  bridgeConfigured?: boolean;
}

export function SettingsPane(props: {
  role: Role;
  health: Health | null;
  eventId?: string;
  onDemo: () => Promise<void>;
  onSignOut: () => void;
  notify: (m: string) => void;
}) {
  const { health } = props;
  const owner = props.role === "owner";
  const [stats, setStats] = useState<{ usedBytes: number; quotaBytes: number; quotaPct: number } | null>(null);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    if (owner) api("/admin/stats").then(setStats).catch(() => {});
  }, [owner]);

  const run = async (label: string, job: () => Promise<void>) => {
    setBusy(label);
    try {
      await job();
    } catch (err) {
      props.notify((err as Error).message);
    } finally {
      setBusy("");
    }
  };

  const movePrivate = async () => {
    let after = "";
    let moved = 0;
    for (;;) {
      const d = await api(`/admin/move-private?after=${encodeURIComponent(after)}`, "POST");
      moved += d.moved;
      if (!d.next) break;
      after = d.next;
    }
    props.notify(moved ? `ย้าย ${moved} ไฟล์แล้ว` : "ไม่มีไฟล์ที่ต้องย้าย");
  };

  return (
    <div className="pane">
      <h1>ตั้งค่า</h1>
      <div className="system">
        <section className="wide">
          <h3>สีหน้าจอของเครื่องนี้</h3>
          <ThemePicker />
        </section>
        {owner && health && (
          <section>
            <h3>รูปต้นฉบับ</h3>
            {health.privateBucketBound === false ? (
              <p>
                <span className="bad">ยังไม่เป็นส่วนตัว</span> ใครได้ลิงก์ไฟล์ไปจะเปิดได้ทันที
                สร้างที่เก็บส่วนตัวตามขั้นที่ 5 ใน CLOUD_STUDIO_SETUP.md แล้วกลับมาย้ายไฟล์ที่นี่
              </p>
            ) : (
              <>
                <p>อยู่ในที่เก็บส่วนตัว เปิดได้เฉพาะทีมงาน</p>
                <button className="txt" disabled={Boolean(busy)} onClick={() => void run("move", movePrivate)}>
                  {busy === "move" ? "กำลังย้าย อย่าปิดหน้านี้" : "ย้ายไฟล์เก่าเข้าที่เก็บส่วนตัว"}
                </button>
              </>
            )}
          </section>
        )}
        {stats && (
          <section>
            <h3>พื้นที่เก็บรูป</h3>
            <p className={stats.quotaPct >= 80 ? "bad" : undefined}>
              ใช้ {size(stats.usedBytes)} จากโควตาฟรี {size(stats.quotaBytes)}
            </p>
          </section>
        )}
        <section>
          <h3>ช่วยเหลือ</h3>
          <div className="links">
            <a className="txt" href="/manual" target="_blank" rel="noreferrer">
              คู่มือ
            </a>
            {owner && (
              <button className="txt" disabled={Boolean(busy)} onClick={() => void run("demo", props.onDemo)}>
                {busy === "demo" ? "กำลังเตรียม" : "เปิดงานตัวอย่าง 30 รูป"}
              </button>
            )}
          </div>
        </section>
        {owner && (
          <section className="wide">
            <h3>เครื่องพิมพ์และกล้องที่หน้างาน</h3>
            <p>
              {health?.bridgeConfigured ? "ใส่" : "ตั้ง BRIDGE_KEY บน Cloudflare ก่อน แล้วใส่"} 3
              บรรทัดนี้ในไฟล์ .env บนโน้ตบุ๊กที่ต่อเครื่องพิมพ์ จากนั้นเปิด START_STUDIO.bat
            </p>
            <pre>{`CLOUD_BRIDGE_URL=${window.location.origin}
CLOUD_BRIDGE_KEY=<ค่าเดียวกับ BRIDGE_KEY บน Cloudflare>
CLOUD_BRIDGE_EVENT_ID=${props.eventId || "<รหัสงาน>"}`}</pre>
          </section>
        )}
      </div>
      <div>
        <button className="txt" onClick={props.onSignOut}>
          ออกจากระบบ
        </button>
      </div>
    </div>
  );
}
