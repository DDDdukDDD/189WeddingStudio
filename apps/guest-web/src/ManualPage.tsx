import React, { useEffect, useMemo, useState } from "react";

const serifFont = '"Cormorant Garamond", Georgia, "Times New Roman", serif';
const displayFont = '"Cinzel", "Cormorant Garamond", Georgia, serif';

const FLOW_STEPS = [
  { num: "01", title: "กล้อง / มือถือ / FTP", desc: "ส่งไฟล์ภาพเข้า Watch Folder อัตโนมัติ (หรือกดถ่ายจากมือถือ)" },
  { num: "02", title: "Local Engine", desc: "รับไฟล์ในโน้ตบุ๊ก ย่อ Thumb 512px ครั้งเดียว + คัดภาพด้วย Pic Guard" },
  { num: "03", title: "Operator / Cowork", desc: "เลือกรูป, ดูป้ายเตือน เบลอ?/ซ้ำ?, ปรับโทนสีใน Photo Lab" },
  { num: "04", title: "พรีวิวก่อนพิมพ์", desc: "เช็กขอบตัด 4×6 / 2×6 / 6×4, ข้อความไทย และตำแหน่งหน้า" },
  { num: "05", title: "พิมพ์ Dye-Sub", desc: "พิมพ์ไฟล์ PDF 300 DPI แท้ (ใบพิมพ์จริงสะอาดไม่มีลายน้ำ)" },
  { num: "06", title: "Cloudflare R2", desc: "อัปโหลดสติ๊กเกอร์ + metadata + อัลบั้มรวมแบบ $0 Egress" },
  { num: "07", title: "แขกสแกน QR", desc: "เปิดผ่าน LINE / กล้องมือถือ โหลดรูปและแชร์ต่อได้ทันที" },
  { num: "08", title: "ส่งมอบอัลบั้ม", desc: "บ่าวสาวเปิดดูแยกโซนผ่านลิงก์ /album ได้ตลอดแม้ปิดคอมแล้ว" },
];

const TIMELINE = [
  { when: "ก่อนวันงาน 1–2 วัน", title: "เตรียมโปรเจกต์ & กรอบ", detail: "สร้างงานด้วย Wizard, ใส่ชื่อบ่าวสาว/โซน/ปก/โลโก้ PNG, ทำกรอบ Canva ถ้ามี, ลองพิมพ์ Calibration 1 แผ่น" },
  { when: "หน้างาน T–60 นาที", title: "ติดตั้ง & ซ้อมจริง 1 ช็อต", detail: "รัน PREFLIGHT_CHECK.bat → START_STUDIO.bat → เช็กเครื่องพิมพ์, กล้อง, iPad Sharing และลองสแกน QR ด้วย 4G" },
  { when: "ระหว่างงาน (Rush Hour)", title: "ถ่าย → เลือก → พิมพ์ 2 วิ", detail: "Operator อยู่โต๊ะพิมพ์, Cowork ช่วยเลือกจากมือถือ, แขกกดดูรูปที่ iPad Kiosk ไม่ต้องต่อคิวถาม" },
  { when: "หลังจบงาน T+15 นาที", title: "สำรอง & ส่งมอบลิงก์", detail: "รอ R2 Synced ครบ, กดสำรองข้อมูล + โหลด .zip เก็บลง SSD, ส่งลิงก์ Cloud /album ให้บ่าวสาวทาง LINE" },
];

const CHECKLIST_GROUPS = [
  {
    group: "ก่อนออกจากบ้าน",
    items: [
      { id: "c1", text: "ชาร์จแบตโน้ตบุ๊ก / iPad / กล้อง / Power Bank เต็ม 100%" },
      { id: "c2", text: "เช็กกระดาษ & Ribbon Dye-Sub พอสำหรับจำนวนแขก (เผื่อ +30%)" },
      { id: "c3", text: "ทดสอบเปิด START_STUDIO.bat และ PREFLIGHT_CHECK.bat บนโน้ตบุ๊กตัวจริง" },
      { id: "c4", text: "ตรวจไฟล์ .env: PUBLIC_BASE_URL, R2_BUCKET, R2_PUBLIC_URL ครบ" },
      { id: "c5", text: "พก Router Wi-Fi, สาย USB Printer สำรอง, ปลั๊กพ่วง และ External SSD" },
    ],
  },
  {
    group: "หน้างานก่อนแขกมา 60 นาที",
    items: [
      { id: "c6", text: "ปิด Sleep Mode ของโน้ตบุ๊ก และพัก Windows Update ชั่วคราว" },
      { id: "c7", text: "ต่อสาย USB เครื่องพิมพ์ตรงเข้าโน้ตบุ๊ก (เลี่ยง USB Hub ราคาถูก)" },
      { id: "c8", text: "ตั้งไดรเวอร์เครื่องพิมพ์เป็น 4×6 Borderless (หรือ 6×4 แนวนอน)" },
      { id: "c9", text: "ต่อกล้อง (USB Tether หรือ FTP :2121) แล้วยิงทดสอบ 1 ภาพ" },
      { id: "c10", text: "รัน PREFLIGHT_CHECK.bat ผ่าน → เปิด START_STUDIO.bat" },
      { id: "c11", text: "สร้างงานด้วยปุ่ม “สร้างงานใหม่ (Wizard)” ครบชื่อ กรอบ โซน ปก" },
      { id: "c12", text: "กด “พิมพ์ทดสอบ 1 แผ่น” เช็กเส้นตัด 2×6 สีผิว ภาษาไทย และ QR" },
      { id: "c13", text: "ลองพิมพ์จริง 1 ใบ แล้วปิด Wi-Fi มือถือสแกน QR ผ่าน 4G/5G ให้ชัวร์" },
      { id: "c14", text: "เปิด iPad ที่ /gallery?kiosk=1 พร้อมตั้งรหัส Kiosk PIN" },
      { id: "c15", text: "ตั้งรหัส Login (Operator/Cowork/Sharing) หากจะใช้ผ่าน Tunnel" },
    ],
  },
  {
    group: "หลังจบงาน",
    items: [
      { id: "c16", text: "รอแถบสถานะซ้ายล่างขึ้น R2 Synced (0 ค้าง / 0 ล้มเหลว)" },
      { id: "c17", text: "เปิดตรวจ https://189weddingstudio.pages.dev/album บนมือถือ 4G" },
      { id: "c18", text: "กด “สำรองข้อมูลตอนนี้” และโหลดไฟล์ .zip เก็บลง SSD สำรอง" },
      { id: "c19", text: "คัดลอกข้อความส่งมอบลิงก์อัลบั้มส่งให้บ่าวสาวทาง LINE" },
      { id: "c20", text: "กด “ล้างไฟล์กำพร้า” ก่อนเริ่มเตรียมโปรเจกต์งานถัดไป" },
    ],
  },
];

const TROUBLESHOOT = [
  { symptom: "กดพิมพ์แล้วกระดาษไม่ออก", cause: "สาย USB หลุด / ยังเลือก Mock Mode / กระดาษหมด", fix: "เข้าเมนู Sync & FTP → เลือกเครื่องพิมพ์จริง → ดูแถบจำนวนกระดาษ & Windows Print Queue" },
  { symptom: "ขอบตัด 2×6 เบี้ยว หรือรูปเอียง", cause: "ไดรเวอร์เครื่องพิมพ์ไม่ได้ตั้ง 4×6 Borderless", fix: "ตั้ง Printer Preferences เป็น 4×6 Borderless แล้วกด “พิมพ์ทดสอบ 1 แผ่น” เช็กเส้นกึ่งกลาง" },
  { symptom: "รูปจากกล้องไม่ขึ้นหน้า Studio", cause: "Lightroom/FTP ส่งผิดโฟลเดอร์ หรือค้างเขียนไฟล์", fix: "เช็กโฟลเดอร์ runtime\\watch_in และไฟ FTP มุมซ้ายล่าง (ระหว่างแก้ใช้ปุ่ม “เพิ่มรูป” แทนได้)" },
  { symptom: "แขกสแกน QR แล้วยังไม่เห็นรูป", cause: "เน็ตหลุดชั่วคราว / อัปโหลด R2 ยังไม่เสร็จ", fix: "หน้าเว็บรอและรีโหลดให้อัตโนมัติ 12 รอบ; เช็ก Hotspot มือถือ แล้วกด “ซิงก์ใหม่” ใน Settings" },
  { symptom: "โรงแรมไม่มีสัญญาณเน็ตเลย", cause: "อับสัญญาณ 4G/5G และไม่มี Wi-Fi โรงแรม", fix: "ใช้ Router LAN ส่วนตัวให้แขกเข้า http://<LAN-IP>:3001/album จบงานแล้วต่อเน็ตกดซิงก์ทีหลังได้ครบ" },
  { symptom: "แขกกดออกจาก iPad ไม่ได้ / จะสลับออก", cause: "อยู่ในโหมด Kiosk Lock", fix: "แตะไอคอนกุญแจ Kiosk มุมขวาบน → กรอก Kiosk PIN ที่ตั้งไว้เพื่อปลดล็อก" },
  { symptom: "รูปใน Lightbox ดูไม่เต็มพิกเซล", cause: "ระบบโหลดพรีวิวไว 1600px เพื่อให้เปิดทันใจ 3 ms", fix: "กดข้อความ “โหลดต้นฉบับ” ด้านบนรูปเพื่อดูไฟล์ดิบเต็ม (งานพิมพ์ดึงจากไฟล์กล้องจริง 100%)" },
  { symptom: "ลืมรหัส Login หน้างาน", cause: "จำ PIN ที่ตั้งไว้ไม่ได้", fix: "ใช้โน้ตบุ๊กตั้งค่า STUDIO_OWNER_PIN ในไฟล์ .env หรือให้ทีมดูแลระบบช่วยรีเซ็ตจากเครื่องหลัก" },
];

const HANDOVER_TEXT = `ขอบคุณที่ไว้วางใจให้ 189 Wedding Studio เก็บความทรงจำในวันสำคัญของคุณครับ ✨

สามารถเปิดชมและดาวน์โหลดภาพทั้งหมดแยกตามโซนได้ทางลิงก์นี้เลยครับ:
📸 อัลบั้มรวมทั้งงาน: https://189weddingstudio.pages.dev/album

(หากมีใบสติ๊กเกอร์ สามารถสแกน QR Code หรือเข้าหน้าเว็บด้านบนแล้วกรอกรหัสใต้รูปเพื่อโหลดรายใบได้ตลอดครับ)
อัลบั้มเปิดให้ดาวน์โหลดถึงวันที่: [ระบุวันที่]`;

const CHECK_KEY = "189_manual_checklist_v1";

export const ManualPage: React.FC = () => {
  const [setupTab, setSetupTab] = useState<"tether" | "ftp" | "mobile">("tether");
  const [roleTab, setRoleTab] = useState<"operator" | "cowork" | "sharing">("operator");
  const [zoomSrc, setZoomSrc] = useState<{ src: string; caption: string } | null>(null);
  const [troubleQuery, setTroubleQuery] = useState("");
  const [copiedHandover, setCopiedHandover] = useState(false);
  const [checked, setChecked] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(CHECK_KEY) || "{}");
    } catch {
      return {};
    }
  });

  useEffect(() => {
    document.title = "189 Wedding Studio — คู่มือปฏิบัติการช่างภาพ";
    try {
      localStorage.setItem(CHECK_KEY, JSON.stringify(checked));
    } catch {}
  }, [checked]);

  const totalItems = CHECKLIST_GROUPS.reduce((s, g) => s + g.items.length, 0);
  const doneItems = CHECKLIST_GROUPS.reduce(
    (s, g) => s + g.items.filter((i) => checked[i.id]).length,
    0
  );
  const pctDone = Math.round((doneItems / Math.max(1, totalItems)) * 100);

  const filteredTrouble = useMemo(() => {
    const q = troubleQuery.trim().toLowerCase();
    if (!q) return TROUBLESHOOT;
    return TROUBLESHOOT.filter(
      (t) =>
        t.symptom.toLowerCase().includes(q) ||
        t.cause.toLowerCase().includes(q) ||
        t.fix.toLowerCase().includes(q)
    );
  }, [troubleQuery]);

  const copyHandover = async () => {
    try {
      await navigator.clipboard.writeText(HANDOVER_TEXT);
      setCopiedHandover(true);
      window.setTimeout(() => setCopiedHandover(false), 2200);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = HANDOVER_TEXT;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopiedHandover(true);
      window.setTimeout(() => setCopiedHandover(false), 2200);
    }
  };

  const Figure: React.FC<{ file: string; caption: string; narrow?: boolean }> = ({
    file,
    caption,
    narrow,
  }) => (
    <figure style={{ margin: 0 }}>
      <button
        type="button"
        onClick={() => setZoomSrc({ src: `/manual/${file}`, caption })}
        style={{
          display: "block",
          width: "100%",
          maxWidth: narrow ? 300 : "100%",
          margin: narrow ? "0 auto" : 0,
          padding: 8,
          borderRadius: 16,
          border: "1px solid #E8E2D7",
          background: "#FFFFFF",
          boxShadow: "0 12px 32px rgba(23,21,18,0.06)",
          cursor: "zoom-in",
        }}
      >
        <img
          src={`/manual/${file}`}
          alt={caption}
          loading="lazy"
          style={{ width: "100%", height: "auto", display: "block", borderRadius: 10 }}
        />
      </button>
      <figcaption
        style={{
          marginTop: 8,
          fontSize: 12,
          color: "#6A645B",
          textAlign: "center",
          fontWeight: 300,
        }}
      >
        {caption} <span style={{ color: "#9E7C44" }}>(แตะเพื่อขยาย)</span>
      </figcaption>
    </figure>
  );

  const cardStyle: React.CSSProperties = {
    background: "#FFFFFF",
    border: "1px solid #E8E2D7",
    borderRadius: 20,
    padding: "22px",
    boxShadow: "0 16px 40px rgba(23,21,18,0.04)",
  };

  const sectionTitle = (eyebrow: string, title: string, desc?: string) => (
    <div style={{ marginBottom: 22 }}>
      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 10,
          fontSize: 10,
          letterSpacing: "0.26em",
          textTransform: "uppercase",
          color: "#9E7C44",
          fontWeight: 600,
        }}
      >
        <span style={{ width: 18, height: 1, background: "rgba(158,124,68,0.5)" }} />
        <span>{eyebrow}</span>
      </div>
      <h2
        style={{
          fontFamily: serifFont,
          fontSize: "clamp(28px, 4vw, 38px)",
          fontWeight: 500,
          margin: "6px 0 4px",
          lineHeight: 1.15,
          color: "#171512",
        }}
      >
        {title}
      </h2>
      {desc && (
        <p style={{ margin: 0, fontSize: 13.5, color: "#6A645B", fontWeight: 300, lineHeight: 1.6 }}>
          {desc}
        </p>
      )}
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", color: "#171512", paddingBottom: 72 }}>
      {/* Hero Masthead */}
      <header
        style={{
          maxWidth: 1060,
          margin: "0 auto",
          padding: "44px 20px 28px",
          textAlign: "center",
        }}
      >
        <div
          style={{
            width: 52,
            height: 52,
            margin: "0 auto 14px",
            borderRadius: 16,
            border: "1px solid rgba(158,124,68,0.5)",
            background: "linear-gradient(135deg, #FFFFFF, #F5EFE3)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontFamily: displayFont,
            fontSize: 19,
            fontWeight: 500,
            color: "#9E7C44",
            boxShadow: "0 10px 28px rgba(158,124,68,0.12)",
          }}
        >
          189
        </div>
        <div style={{ display: "inline-flex", alignItems: "baseline", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
          <span style={{ fontFamily: displayFont, fontSize: 22, color: "#9E7C44", letterSpacing: "0.08em" }}>
            189
          </span>
          <span style={{ fontFamily: serifFont, fontStyle: "italic", fontSize: 32, color: "#171512", lineHeight: 1.2, paddingBottom: 2 }}>
            Wedding Studio
          </span>
        </div>
        <h1
          style={{
            fontFamily: serifFont,
            fontSize: "clamp(26px, 5vw, 44px)",
            fontWeight: 400,
            margin: "12px 0 8px",
            lineHeight: 1.2,
          }}
        >
          คู่มือปฏิบัติการช่างภาพ{" "}
          <span style={{ whiteSpace: "nowrap" }}>&amp; ทีมงาน</span>
        </h1>
        <p style={{ margin: "0 auto", maxWidth: 620, fontSize: 14, color: "#6A645B", lineHeight: 1.65, fontWeight: 300 }}>
          อ่านง่ายจากมือถือหรือ iPad หน้างาน — ครบตั้งแต่การวาง Flow, ต่อกล้องและเครื่องพิมพ์, วิธีใช้ทุกฟีเจอร์แยกตามบทบาท, คู่มือแขก จนถึง Checklist 20 ข้อและวิธีแก้ปัญหาเฉพาะหน้า
        </p>

        <div className="no-print" style={{ marginTop: 20, display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10 }}>
          <a
            href="/studio"
            style={{
              padding: "10px 18px",
              borderRadius: 12,
              background: "#9E7C44",
              color: "#FFFFFF",
              fontSize: 13,
              fontWeight: 500,
              textDecoration: "none",
            }}
          >
            เปิด Cloud Studio (ไม่ต้องติดตั้ง)
          </a>
          <a
            href="/album"
            style={{
              padding: "10px 18px",
              borderRadius: 12,
              background: "#171512",
              color: "#FAF8F4",
              fontSize: 13,
              fontWeight: 500,
              textDecoration: "none",
            }}
          >
            ดูตัวอย่างอัลบั้มงานจริง (/album)
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="ghost-btn"
            style={{
              padding: "10px 18px",
              borderRadius: 12,
              border: "1px solid #DFD7C8",
              background: "#FFFFFF",
              color: "#171512",
              fontSize: 13,
              fontWeight: 500,
              fontFamily: "inherit",
              cursor: "pointer",
            }}
          >
            พิมพ์ / บันทึกเป็น PDF
          </button>
        </div>
      </header>

      {/* Sticky Quick Jump Nav */}
      <nav
        className="no-print"
        style={{
          position: "sticky",
          top: 0,
          zIndex: 30,
          background: "rgba(249, 247, 243, 0.92)",
          backdropFilter: "blur(14px)",
          borderTop: "1px solid #E8E2D7",
          borderBottom: "1px solid #E8E2D7",
          padding: "10px 14px",
        }}
      >
        <div
          className="no-scrollbar"
          style={{
            maxWidth: 1060,
            margin: "0 auto",
            display: "flex",
            gap: 8,
            overflowX: "auto",
            justifyContent: "flex-start",
          }}
        >
          {[
            ["#flow", "1. Flow การทำงาน"],
            ["#setup", "2. ติดตั้งอุปกรณ์"],
            ["#roles", "3. คู่มือตามบทบาท"],
            ["#guest", "4. แขก & บ่าวสาว"],
            ["#checklist", `5. Checklist (${doneItems}/${totalItems})`],
            ["#fix", "6. แก้ปัญหา"],
          ].map(([href, label]) => (
            <a
              key={href}
              href={href}
              style={{
                flexShrink: 0,
                padding: "7px 14px",
                borderRadius: 999,
                border: "1px solid #E4DDD0",
                background: "#FFFFFF",
                color: "#171512",
                fontSize: 12,
                fontWeight: 500,
                textDecoration: "none",
                whiteSpace: "nowrap",
              }}
            >
              {label}
            </a>
          ))}
        </div>
      </nav>

      <main style={{ maxWidth: 1060, margin: "0 auto", padding: "36px 18px 0", display: "flex", flexDirection: "column", gap: 56 }}>
        {/* SECTION 1: FLOW */}
        <section id="flow" style={{ scrollMarginTop: 72 }}>
          {sectionTitle(
            "Section 01 • Workflow",
            "การวาง Flow การทำงานตั้งแต่ต้นจนจบ",
            "ออกแบบให้หน้างานจริงทำงานไวที่สุด: กดรูป → เช็กพรีวิว → พิมพ์ออกจริง + QR ออนไลน์ ภายในไม่กี่วินาที"
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 14 }}>
            {FLOW_STEPS.map((st) => (
              <div key={st.num} style={{ ...cardStyle, padding: 18 }}>
                <div style={{ fontFamily: displayFont, fontSize: 18, color: "#9E7C44", fontWeight: 500 }}>
                  {st.num}
                </div>
                <div style={{ fontSize: 14.5, fontWeight: 600, marginTop: 4 }}>{st.title}</div>
                <p style={{ margin: "6px 0 0", fontSize: 12.5, color: "#6A645B", lineHeight: 1.55, fontWeight: 300 }}>
                  {st.desc}
                </p>
              </div>
            ))}
          </div>

          <div style={{ ...cardStyle, marginTop: 18 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 14 }}>
              ไทม์ไลน์มาตรฐาน 1 งานแต่ง
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
              {TIMELINE.map((t) => (
                <div key={t.when} style={{ borderLeft: "2px solid rgba(158,124,68,0.45)", paddingLeft: 12 }}>
                  <div style={{ fontSize: 11, color: "#9E7C44", fontWeight: 600 }}>{t.when}</div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, marginTop: 2 }}>{t.title}</div>
                  <div style={{ fontSize: 12, color: "#6A645B", marginTop: 4, lineHeight: 1.55, fontWeight: 300 }}>
                    {t.detail}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 2: SETUP */}
        <section id="setup" style={{ scrollMarginTop: 72 }}>
          {sectionTitle(
            "Section 02 • Hardware Setup",
            "การติดตั้งอุปกรณ์ และเปิดระบบหน้างาน",
            "เลือกวิธีรับรูปจากกล้องที่ถนัดที่สุด ระบบรองรับทั้งสาย USB, ไร้สาย FTP และมือถือในตัว"
          )}

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
            {([
              ["tether", "1) สาย USB Tether (เสถียรสุด)"],
              ["ftp", "2) Wi-Fi Camera FTP (:2121)"],
              ["mobile", "3) มือถือ / แท็บเล็ต"],
            ] as const).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSetupTab(k)}
                style={{
                  padding: "9px 16px",
                  borderRadius: 999,
                  border: setupTab === k ? "1px solid #171512" : "1px solid #E4DDD0",
                  background: setupTab === k ? "#171512" : "#FFFFFF",
                  color: setupTab === k ? "#FAF8F4" : "#6A645B",
                  fontSize: 12.5,
                  fontWeight: 500,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div style={{ ...cardStyle, marginBottom: 20 }}>
            {setupTab === "tether" && (
              <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13.5, lineHeight: 1.85, color: "#2C2822" }}>
                <li>ต่อสาย USB จากกล้อง (Sony / Canon / Nikon / Fuji) เข้าโน้ตบุ๊กหลัก</li>
                <li>ตั้ง Lightroom / Capture One / Sony Imaging Edge ให้ <b>Auto-Export ไฟล์ JPG</b> ลงโฟลเดอร์ <code>runtime\watch_in</code></li>
                <li>เก็บต้นฉบับ 100% ไว้ที่ <code>watch_in</code> — ระบบจะสร้าง Thumbnail และเช็ก <b>Pic Guard</b> ให้อัตโนมัติใน ~0.04 วิ/ใบ</li>
              </ol>
            )}
            {setupTab === "ftp" && (
              <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13.5, lineHeight: 1.85, color: "#2C2822" }}>
                <li>เชื่อมกล้องและโน้ตบุ๊กเข้า <b>Router Wi-Fi ส่วนตัว</b> ตัวเดียวกัน (แนะนำพกติดรถ ไม่ต้องง้อเน็ตโรงแรม)</li>
                <li>ในเว็บโต๊ะหลัก เปิดเมนูซ้าย <b>Sync &amp; FTP</b> → เปิดสวิตช์ <b>Built-in Camera FTP Hub</b></li>
                <li>กรอก Host <code>ftp://&lt;LAN-IP&gt;:2121</code> และ User/Password ตามที่แสดงลงในเมนู FTP ของกล้อง (เลือกโหมดส่งเฉพาะ JPG)</li>
              </ol>
            )}
            {setupTab === "mobile" && (
              <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13.5, lineHeight: 1.85, color: "#2C2822" }}>
                <li>ต่อมือถือเข้า Wi-Fi เดียวกัน แล้วเปิด <code>http://&lt;LAN-IP&gt;:5173/cowork</code></li>
                <li>กดปุ่ม <b>ถ่ายรูป</b> หรือ <b>เพิ่มรูป</b> ได้ทันที — ระบบจะย่อไฟล์บนมือถือไม่เกิน <code>2400px q88</code> ให้ส่งไวกว่าเดิม ~10 เท่า แต่ยังคมกว่างานพิมพ์ 4×6 ถึง 2 เท่า</li>
              </ol>
            )}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 18, alignItems: "start" }}>
            <div style={cardStyle}>
              <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>
                เปิดระบบหน้างานแค่ 2 ดับเบิ้ลคลิก
              </div>
              <div style={{ fontSize: 12, color: "#6A645B", marginBottom: 12, lineHeight: 1.55 }}>
                สำหรับเครื่องใหม่หรือไฟล์เปิดระบบหาย สามารถกดดาวน์โหลดจากตรงนี้ได้ทันที (ปลอดภัย ไม่มีคีย์ลับปนในไฟล์)
              </div>

              <div className="no-print" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                <a
                  href="https://github.com/DDDdukDDD/189WeddingStudio/archive/refs/heads/main.zip"
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    flex: "1 1 210px",
                    textAlign: "center",
                    padding: "10px 14px",
                    borderRadius: 11,
                    background: "#171512",
                    color: "#FAF8F4",
                    fontSize: 12.5,
                    fontWeight: 500,
                    textDecoration: "none",
                  }}
                >
                  ↓ ดาวน์โหลดชุดโปรแกรมทั้งหมด (.zip)
                </a>
                <a
                  href="/manual/downloads/189-launchers.zip"
                  download="189-launchers.zip"
                  className="ghost-btn"
                  style={{
                    flex: "1 1 180px",
                    textAlign: "center",
                    padding: "10px 12px",
                    borderRadius: 11,
                    border: "1px solid #DFD7C8",
                    background: "#FAF8F4",
                    color: "#171512",
                    fontSize: 12,
                    fontWeight: 500,
                    textDecoration: "none",
                  }}
                >
                  ↓ โหลดเฉพาะ 2 ไฟล์ .bat (.zip)
                </a>
                <a
                  href="https://nodejs.org/"
                  target="_blank"
                  rel="noreferrer"
                  className="ghost-btn"
                  style={{
                    flex: "1 1 150px",
                    textAlign: "center",
                    padding: "10px 12px",
                    borderRadius: 11,
                    border: "1px solid #E8E2D7",
                    background: "#FFFFFF",
                    color: "#6A645B",
                    fontSize: 12,
                    fontWeight: 500,
                    textDecoration: "none",
                  }}
                >
                  ติดตั้ง Node.js LTS (เครื่องใหม่)
                </a>
              </div>

              <div
                style={{
                  padding: "10px 12px",
                  borderRadius: 11,
                  background: "#F9F7F3",
                  border: "1px solid #ECE6DA",
                  fontSize: 12,
                  color: "#443F37",
                  lineHeight: 1.65,
                  marginBottom: 12,
                }}
              >
                <div style={{ fontWeight: 600, color: "#171512", marginBottom: 4 }}>
                  ติดตั้งครั้งแรกบนคอมใหม่ (ทำครั้งเดียวจบ)
                </div>
                <ol style={{ margin: 0, paddingLeft: 18 }}>
                  <li>กดปุ่ม <b>ติดตั้ง Node.js LTS</b> แล้วกด Next จนเสร็จ</li>
                  <li>กด <b>ดาวน์โหลดชุดโปรแกรมทั้งหมด (.zip)</b> → คลิกขวา <b>Extract All</b> ไว้ที่ Desktop หรือ <code>D:\189WeddingStudio</code></li>
                  <li>ขอไฟล์ <b><code>.env</code></b> จากเจ้าของระบบ (ทาง USB/แชทส่วนตัว) มาวางข้างๆ <code>START_STUDIO.bat</code> <i>(ถ้ายังไม่วาง จะเปิดขึ้นคลาวด์ R2 ไม่ได้)</i></li>
                </ol>
                <div style={{ fontSize: 11.5, color: "#8A8479", marginTop: 6 }}>
                  * ไฟล์ <code>.bat</code> อยู่ใน <code>.zip</code> เพื่อป้องกัน Chrome/Edge บล็อก — <b>ห้ามรันในโฟลเดอร์ Downloads โดยตรง</b> ต้องวางในโฟลเดอร์โปรแกรมก่อนครับ
                </div>
              </div>

              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.8, color: "#443F37" }}>
                <li><b><code>PREFLIGHT_CHECK.bat</code></b> — ตรวจ Node.js, <code>.env</code>, เครื่องพิมพ์, R2 Cloud และ IP วง LAN</li>
                <li><b><code>START_STUDIO.bat</code></b> — เปิด Local Engine (<code>:3001</code>) และ Operator UI (<code>:5173</code>) <i>(ครั้งแรกจะติดตั้งให้อัตโนมัติ ~1–2 นาที แล้วเปิดเว็บให้เอง)</i></li>
                <li><b>โหมดสแกน QR (ยังไม่พิมพ์):</b> ปิดสวิตช์ <b>สั่งพิมพ์ออกเครื่องทันที</b> → ปุ่มหลักจะเป็น <b>สร้าง QR เท่านั้น</b> ใช้งานได้เลยไม่ต้องต่อเครื่องพิมพ์</li>
                <li><b>เมื่อพร้อมพิมพ์จริง:</b> ไปที่ <b>Sync &amp; FTP</b> → เลือก Dye-Sub (<b>4×6 Borderless</b>) → พิมพ์ทดสอบ 1 แผ่น เช็กเส้นตัด 2×6 และสระภาษาไทย</li>
              </ol>

              <div style={{ marginTop: 14, padding: "12px 14px", borderRadius: 12, background: "#F8F3E8", border: "1px solid #E7D9BD", fontSize: 12, color: "#6C5326", lineHeight: 1.6 }}>
                <b>อุปกรณ์สำรองที่ควรพก:</b> Pocket Wi-Fi/Hotspot คนละค่าย (สำคัญมากสำหรับโหมด QR-Only), สาย USB Printer สำรอง 1 เส้น, ปลั๊กพ่วงกันไฟกระชาก, กระดาษ/Ribbon สำรอง 1 ม้วน และ SSD สำรองข้อมูล
              </div>
            </div>

            <Figure file="settings-printer.jpg" caption="หน้า Sync & FTP — เลือกเครื่องพิมพ์, ตัวนับกระดาษ, Calibration Test และ Camera FTP Hub" />
          </div>
        </section>

        {/* SECTION 3: ROLES */}
        <section id="roles" style={{ scrollMarginTop: 72 }}>
          {sectionTitle(
            "Section 03 • Features by Role",
            "คู่มือการใช้งานแต่ละ Feature แยกตามบทบาท",
            "แตะเลือกบทบาทเพื่อดูเฉพาะหน้าที่ของตัวเอง — และแตะที่รูปภาพใดก็ได้เพื่อขยายเต็มจอ"
          )}

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 20 }}>
            {([
              ["operator", "Operator (โต๊ะหลัก / เจ้าของงาน)"],
              ["cowork", "Cowork (ผู้ช่วยมือถือ)"],
              ["sharing", "Sharing / Kiosk (iPad แขก)"],
            ] as const).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setRoleTab(k)}
                style={{
                  padding: "10px 18px",
                  borderRadius: 999,
                  border: roleTab === k ? "1px solid #9E7C44" : "1px solid #E4DDD0",
                  background: roleTab === k ? "#F4EFE4" : "#FFFFFF",
                  color: roleTab === k ? "#7C5E2D" : "#6A645B",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {roleTab === "operator" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 18, alignItems: "center" }}>
                <div style={cardStyle}>
                  <h3 style={{ margin: "0 0 8px", fontSize: 17 }}>1. สร้างงานใหม่ใน 30 วิ (Wizard)</h3>
                  <p style={{ margin: 0, fontSize: 13, color: "#6A645B", lineHeight: 1.7 }}>
                    กดปุ่ม <b>สร้างงานใหม่ (Wizard)</b> บนสุดของเมนูซ้าย → กรอกชื่องาน, วันที่, เครดิตสตูดิโอ, เลือกกรอบเริ่มต้น, ติ๊กโซน (<code>พิธีเช้า / Backdrop / ฉลองเย็น / After-Party</code>), ข้อความบนกรอบ และอัปโหลดรูปปก Hero Banner จบในหน้าต่างเดียว
                  </p>
                </div>
                <Figure file="wizard.jpg" caption="New Event Wizard — ตั้งค่างาน กรอบ โซน ปก และ PDPA ในครั้งเดียว" />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 18, alignItems: "center" }}>
                <Figure file="studio-light.jpg" caption="โต๊ะทำงานหลัก Studio — เมนูซ้าย 6 ห้อง + คลังรูป 3 คอลัมน์ + Hero Output ขวา" />
                <div style={cardStyle}>
                  <h3 style={{ margin: "0 0 8px", fontSize: 17 }}>2. เลือกรูป &amp; Pic Guard (โต๊ะหลัก Studio)</h3>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "#6A645B", lineHeight: 1.8 }}>
                    <li><b>เมนูซ้าย (Atelier Menu):</b> ย่อ/ขยายเป็นไอคอนได้ มุมล่างโชว์สถานะสด <code>R2 Synced</code>, <code>FTP</code> และ <code>กระดาษคงเหลือ</code></li>
                    <li><b>ฟิลเตอร์ &amp; โซน:</b> กรอง <code>ยังไม่พิมพ์ / พิมพ์แล้ว / ควรตรวจ</code> และแยกโซนได้ทันที</li>
                    <li><b>Pic Guard ($0 ค่า AI):</b> เตือนป้ายสีอำพัน <code>เบลอ? / ซ้ำ? / มืด? / จ้า?</code> (ไม่ลบรูปเอง ช่างภาพตัดสินใจเสมอ)</li>
                    <li><b>จัดตำแหน่ง:</b> กด <code>เต็มกรอบ (Fill)</code> / <code>เห็นครบ (Fit)</code> / <code>จัดตำแหน่ง-ซูม</code> ลากสลับช่องได้</li>
                  </ul>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 18, alignItems: "center" }}>
                <div style={cardStyle}>
                  <h3 style={{ margin: "0 0 8px", fontSize: 17 }}>3. Photo Lab + กดค้างเทียบก่อน-หลัง</h3>
                  <p style={{ margin: 0, fontSize: 13, color: "#6A645B", lineHeight: 1.7 }}>
                    เปิดแผง <b>Photo Lab</b> ใต้กรอบ Preview เลือก 4 Preset งานแต่ง (<b>Natural, Korean Glow, Soft Bright, Film Warm</b>) หรือปรับแสง/โทนอุ่น/Soft Glow แล้ว <b>กดค้างปุ่ม “กดค้างเทียบก่อน-หลัง”</b> เพื่อเทียบต้นฉบับจริงทันที — กด <b>จำค่า</b> เพื่อใช้ทั้งงาน
                  </p>
                </div>
                <Figure file="studio-dark-lab.jpg" caption="Photo Lab โหมดมืด — 4 Preset งานแต่ง + Hold-to-Compare" />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 18 }}>
                <Figure file="preprint.jpg" caption="Pre-Print Check — พรีวิวก่อนพิมพ์จริง เช็กขอบและตัวหนังสือไทย" />
                <Figure file="qr-modal.jpg" caption="QR Scan to Save — ให้แขกสแกนหรือกดพิมพ์เพิ่ม 1 แผ่น" />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 18 }}>
                <Figure file="frame-builder.jpg" caption="Visual Frame Builder — อัปโหลดกรอบ PNG จาก Canva แล้วตีช่องรูป/QR ได้เอง" />
                <Figure file="settings-event.jpg" caption="Event & Album — ดูสถิติ QR/ดาวน์โหลด โหลด .zip ปก และโลโก้ PNG" />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 18 }}>
                <Figure file="settings-system.jpg" caption="Cloud R2, Backup, ล้างไฟล์กำพร้า และตั้งรหัส Login แยกสิทธิ์" />
                <Figure file="login-light.jpg" caption="หน้า Studio Access — บังคับ Login เสมอเมื่อเข้าผ่านลิงก์สาธารณะ (Tunnel)" />
              </div>
            </div>
          )}

          {roleTab === "cowork" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 22, alignItems: "center" }}>
              <div style={cardStyle}>
                <h3 style={{ margin: "0 0 10px", fontSize: 18 }}>หน้าที่ของทีม Cowork (มือถือ)</h3>
                <p style={{ margin: "0 0 12px", fontSize: 13.5, color: "#6A645B", lineHeight: 1.7 }}>
                  เหมาะสำหรับผู้ช่วยที่ถือมือถือเดินรับแขกหน้า Backdrop หรือโต๊ะลงทะเบียน:
                </p>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "#443F37", lineHeight: 1.85 }}>
                  <li>เข้าลิงก์ <code>http://&lt;LAN-IP&gt;:5173/cowork</code> (หรือเลือกสิทธิ์ <b>Cowork</b> หน้าล็อกอิน)</li>
                  <li>เลือกภาพจากกล้องที่ถ่ายเสร็จ หรือกดปุ่ม <b>ถ่ายรูป</b> ถ่ายตรงจากมือถือเข้าคิว</li>
                  <li>จัดลงกรอบแล้วกด <b>ส่งอนุมัติพิมพ์</b> — งานจะเด้งไปรอที่โต๊ะหลักให้ Operator กดพิมพ์ (กันแขก/มือลั่นสั่งพิมพ์ซ้ำ)</li>
                  <li><b>ความปลอดภัย:</b> ระบบบล็อกเมนู Settings, เครื่องพิมพ์, รหัส FTP, ลบ/ซ่อนรูป และสถิติทั้งหน้าเว็บและฝั่ง Server</li>
                </ul>
              </div>
              <Figure file="mobile-cowork.jpg" caption="หน้าจอ Cowork ออกแบบรองรับมือถือ 390px พร้อมปุ่มล่าง 4 แท็บ" narrow />
            </div>
          )}

          {roleTab === "sharing" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 22, alignItems: "center" }}>
              <Figure file="sharing-masonry.jpg" caption="หน้าจุดแชร์ iPad (Sharing Station) — เรียงแบบ Masonry ไม่มีช่องว่าง" />
              <div style={cardStyle}>
                <h3 style={{ margin: "0 0 10px", fontSize: 18 }}>หน้าที่ของ iPad Sharing / Kiosk</h3>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: "#443F37", lineHeight: 1.85 }}>
                  <li>เปิด Safari บน iPad ที่ <code>http://&lt;LAN-IP&gt;:5173/gallery?kiosk=1</code> (หรือล็อกอินสิทธิ์ <b>Sharing</b>)</li>
                  <li>แขกแตะที่ภาพของตัวเองเพื่อเปิด QR Code ขนาดใหญ่สแกนเข้ามือถือได้เอง ลดคนต่อคิวที่โต๊ะพิมพ์</li>
                  <li>กด <b>โหมดตั้งโชว์</b> สำหรับขึ้นจอทีวี/iPad ข้างโต๊ะสติ๊กเกอร์</li>
                  <li>กด <b>ล็อก Kiosk</b> เพื่อให้แขกแอบสลับไปหน้า Operator ไม่ได้ (ปลดล็อกด้วย <b>Kiosk PIN</b>)</li>
                </ul>
              </div>
            </div>
          )}
        </section>

        {/* SECTION 4: GUEST & CLIENT */}
        <section id="guest" style={{ scrollMarginTop: 72 }}>
          {sectionTitle(
            "Section 04 • Guest & Client Guide",
            "คู่มือสำหรับแขกในงาน & ผู้ว่าจ้าง (บ่าวสาว)",
            "แขกไม่ต้องสมัครสมาชิกหรือโหลดแอป — สแกน QR แล้วบันทึกภาพได้ทันทีทั้ง iOS, Android และ LINE"
          )}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 20, alignItems: "start" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={cardStyle}>
                <h3 style={{ margin: "0 0 10px", fontSize: 16.5 }}>3 ขั้นตอนสำหรับแขก</h3>
                <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: "#443F37", lineHeight: 1.85 }}>
                  <li><b>สแกน QR Code</b> มุมล่างขวาของสติ๊กเกอร์ หรือหน้าจอ iPad (หรือเข้า <code>189weddingstudio.pages.dev</code> แล้วพิมพ์รหัสใต้รูป)</li>
                  <li>กดปุ่ม <b>บันทึกรูปลงมือถือ</b> (หากเปิดผ่าน LINE สามารถแตะค้างที่รูปเลือก “บันทึกรูปภาพ” หรือกด <b>แชร์เข้า LINE</b> ส่งให้เพื่อนได้ทันที)</li>
                  <li>หากมีป้าย <b>PDPA</b> แสดงครั้งแรก กด “รับทราบ” แล้วใช้งานต่อได้เลย</li>
                </ol>
              </div>

              <div style={cardStyle}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 15.5 }}>ข้อความส่งมอบงานให้บ่าวสาวทาง LINE</h3>
                  <button
                    type="button"
                    onClick={() => void copyHandover()}
                    style={{
                      padding: "6px 14px",
                      borderRadius: 999,
                      border: "none",
                      background: copiedHandover ? "#15803D" : "#171512",
                      color: "#FAF8F4",
                      fontSize: 11.5,
                      fontWeight: 500,
                      cursor: "pointer",
                      fontFamily: "inherit",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {copiedHandover ? "✓ คัดลอกแล้ว!" : "คัดลอกข้อความ"}
                  </button>
                </div>
                <pre
                  style={{
                    margin: 0,
                    whiteSpace: "pre-wrap",
                    fontFamily: "inherit",
                    fontSize: 12.5,
                    lineHeight: 1.65,
                    color: "#443F37",
                    background: "#F9F7F3",
                    border: "1px solid #E8E2D7",
                    borderRadius: 12,
                    padding: 14,
                  }}
                >
                  {HANDOVER_TEXT}
                </pre>
              </div>
            </div>

            <Figure file="guest-strip.jpg" caption="หน้าดาวน์โหลดสำหรับแขกบนมือถือ พร้อมปุ่มบันทึก แชร์ LINE และ PDPA" narrow />
          </div>

          <div style={{ marginTop: 22 }}>
            <Figure file="album-hero.jpg" caption="หน้าอัลบั้มรวมทั้งงาน /album — เปิดได้ทั้งใน LAN และบน Cloud (https://189weddingstudio.pages.dev/album) แยกโซนได้ตลอดแม้ปิดคอมแล้ว" />
          </div>
        </section>

        {/* SECTION 5: INTERACTIVE CHECKLIST */}
        <section id="checklist" style={{ scrollMarginTop: 72 }}>
          {sectionTitle(
            "Section 05 • Interactive Checklist",
            "Checklist 20 ข้อก่อน–หลังออกงาน",
            "ติ๊กเช็กบนมือถือได้เลยขณะเตรียมของ (ระบบจำสถานะไว้ในเครื่องนี้ให้อัตโนมัติ)"
          )}

          <div style={{ ...cardStyle, marginBottom: 16 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
              <div>
                <span style={{ fontSize: 15, fontWeight: 600 }}>ความคืบหน้า: {doneItems} / {totalItems} ข้อ</span>
                <span style={{ marginLeft: 10, fontSize: 12, color: pctDone === 100 ? "#15803D" : "#9E7C44", fontWeight: 600 }}>
                  {pctDone === 100 ? "พร้อมลุยงานแล้ว!" : `${pctDone}%`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setChecked({})}
                className="ghost-btn"
                style={{
                  padding: "6px 12px",
                  borderRadius: 999,
                  border: "1px solid #DFD7C8",
                  background: "#FAF8F4",
                  fontSize: 11.5,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                รีเซ็ตเช็กลิสต์
              </button>
            </div>
            <div style={{ height: 8, borderRadius: 999, background: "#EFECE5", overflow: "hidden" }}>
              <div style={{ height: "100%", width: `${pctDone}%`, background: pctDone === 100 ? "#15803D" : "#9E7C44", transition: "width 0.25s ease" }} />
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
            {CHECKLIST_GROUPS.map((grp) => (
              <div key={grp.group} style={cardStyle}>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: "#9E7C44", marginBottom: 12 }}>
                  {grp.group}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {grp.items.map((item) => {
                    const isDone = Boolean(checked[item.id]);
                    return (
                      <label
                        key={item.id}
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: 10,
                          cursor: "pointer",
                          fontSize: 12.5,
                          lineHeight: 1.5,
                          color: isDone ? "#9A9286" : "#2C2822",
                          textDecoration: isDone ? "line-through" : "none",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isDone}
                          onChange={() =>
                            setChecked((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                          }
                          style={{ marginTop: 3, accentColor: "#9E7C44", width: 15, height: 15, flexShrink: 0 }}
                        />
                        <span>{item.text}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* SECTION 6: TROUBLESHOOTING */}
        <section id="fix" style={{ scrollMarginTop: 72 }}>
          {sectionTitle(
            "Section 06 • Troubleshooting",
            "แก้ปัญหาเฉพาะหน้าภายใน 10 วินาที",
            "พิมพ์อาการที่เจอเพื่อค้นหาวิธีแก้แบบเร็ว เช่น “พิมพ์”, “QR”, “Wi-Fi”, “Kiosk”"
          )}

          <input
            type="text"
            value={troubleQuery}
            onChange={(e) => setTroubleQuery(e.target.value)}
            placeholder="ค้นหาอาการ... เช่น เครื่องพิมพ์, QR, เน็ต, Kiosk"
            style={{
              width: "100%",
              maxWidth: 420,
              padding: "11px 16px",
              borderRadius: 12,
              border: "1px solid #DFD7C8",
              background: "#FFFFFF",
              fontSize: 13.5,
              fontFamily: "inherit",
              marginBottom: 16,
              outline: "none",
            }}
          />

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: 14 }}>
            {filteredTrouble.map((t) => (
              <div key={t.symptom} style={cardStyle}>
                <div style={{ fontSize: 14, fontWeight: 600, color: "#171512" }}>{t.symptom}</div>
                <div style={{ fontSize: 12, color: "#9E7C44", marginTop: 6 }}>
                  <b>สาเหตุ:</b> {t.cause}
                </div>
                <div style={{ fontSize: 12.5, color: "#443F37", marginTop: 6, lineHeight: 1.55 }}>
                  <b>วิธีแก้:</b> {t.fix}
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer style={{ textAlign: "center", marginTop: 64, fontSize: 10.5, letterSpacing: "0.24em", textTransform: "uppercase", color: "#9A9286" }}>
        189 Wedding Studio • Field Operations Manual
      </footer>

      {/* Image Zoom Lightbox */}
      {zoomSrc && (
        <div
          onClick={() => setZoomSrc(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
            background: "rgba(15,13,10,0.92)",
            backdropFilter: "blur(8px)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            cursor: "zoom-out",
          }}
        >
          <img
            src={zoomSrc.src}
            alt={zoomSrc.caption}
            style={{ maxWidth: "94vw", maxHeight: "84vh", borderRadius: 12, boxShadow: "0 24px 60px rgba(0,0,0,0.5)" }}
          />
          <p style={{ color: "rgba(250,248,244,0.85)", fontSize: 13, marginTop: 12, textAlign: "center" }}>
            {zoomSrc.caption}
          </p>
        </div>
      )}
    </div>
  );
};
