import React, { useEffect, useState } from "react";
import { CloudAlbum } from "./CloudAlbum";
import { ManualPage } from "./ManualPage";
import { StudioPage } from "./StudioPage";

const R2_PUBLIC_URL = (import.meta.env.VITE_R2_PUBLIC_URL || "").replace(/\/+$/, "");

const serifFont = '"Cormorant Garamond", Georgia, "Times New Roman", serif';
const MAX_AUTO_RETRIES = 12;

export default function App() {
  const albumMatch = window.location.pathname.match(/^\/album(?:\/([^/?#]+))?/);
  const match = window.location.pathname.match(/\/p\/([^/?#]+)/);
  const uuid = match?.[1] || "";
  const baseImageUrl = R2_PUBLIC_URL ? `${R2_PUBLIC_URL}/strips/${uuid}.jpg` : "";
  const isLineBrowser = /Line\//i.test(navigator.userAgent);
  const lineShareUrl = `https://line.me/R/msg/text/?${encodeURIComponent(
    `ภาพที่ระลึกจากงานของเรา: ${window.location.href}`
  )}`;

  const [status, setStatus] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [lookupCode, setLookupCode] = useState("");
  const [pdpaAccepted, setPdpaAccepted] = useState(() => {
    try {
      return localStorage.getItem("189_pdpa_ok") === "1";
    } catch {
      return false;
    }
  });
  const [meta, setMeta] = useState<{
    title?: string;
    dateText?: string;
    studioCredit?: string;
    themeAccent?: string;
    logoUrl?: string | null;
    pdpaEnabled?: boolean;
    folder?: string;
  } | null>(null);

  useEffect(() => {
    if (!R2_PUBLIC_URL || !uuid) return;
    fetch(`${R2_PUBLIC_URL}/meta/${uuid}.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => data && setMeta(data))
      .catch(() => {});
  }, [uuid]);

  const accent =
    meta?.themeAccent && /^#[0-9a-fA-F]{6}$/.test(meta.themeAccent)
      ? meta.themeAccent
      : "#9E7C44";

  // Auto-retry image loading while Cloud Sync finishes uploading right after print
  const [retryCount, setRetryCount] = useState(0);
  const [imgState, setImgState] = useState<"loading" | "ready" | "retrying" | "failed">(
    baseImageUrl ? "loading" : "failed"
  );
  const imageUrl = baseImageUrl
    ? retryCount === 0
      ? baseImageUrl
      : `${baseImageUrl}?r=${retryCount}`
    : "";

  useEffect(() => {
    if (imgState !== "retrying") return;
    const timer = window.setTimeout(() => {
      setRetryCount((c) => c + 1);
      setImgState("loading");
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [imgState]);

  const handleImgError = () => {
    if (!baseImageUrl) return;
    if (retryCount < MAX_AUTO_RETRIES) {
      setImgState("retrying");
    } else {
      setImgState("failed");
    }
  };

  const handleManualRetry = () => {
    setRetryCount((c) => c + 1);
    setImgState("loading");
  };

  const handleSave = async () => {
    if (!baseImageUrl || saving) return;
    setSaving(true);
    setStatus("กำลังเตรียมไฟล์ภาพ...");
    try {
      const res = await fetch(imageUrl);
      const blob = await res.blob();
      const file = new File([blob], `photo_strip_${uuid}.jpg`, { type: "image/jpeg" });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "ภาพที่ระลึกงานแต่ง" });
        setStatus("แชร์หรือบันทึกรูปเรียบร้อยแล้ว");
        return;
      }

      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = `photo_strip_${uuid}.jpg`;
      a.click();
      URL.revokeObjectURL(objUrl);
      setStatus("เริ่มดาวน์โหลดภาพลงเครื่องแล้ว");
    } catch {
      setStatus("กรุณาแตะค้างที่รูป แล้วเลือก “บันทึกรูปภาพ”");
    } finally {
      setSaving(false);
    }
  };

  if (/^\/(studio|admin)(\/|$)/.test(window.location.pathname)) {
    return <StudioPage />;
  }

  if (/^\/(manual|guide)(\/|$)/.test(window.location.pathname)) {
    return <ManualPage />;
  }

  if (albumMatch) {
    return <CloudAlbum r2PublicUrl={R2_PUBLIC_URL} eventId={albumMatch[1]} />;
  }

  if (!uuid) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
        }}
      >
        <div
          className="rise-in"
          style={{
            maxWidth: 390,
            width: "100%",
            background: "#FFFFFF",
            border: "1px solid #E8E2D7",
            borderRadius: 20,
            padding: "42px 28px 38px",
            textAlign: "center",
            boxShadow: "0 28px 70px rgba(23, 21, 18, 0.06), 0 4px 14px rgba(23, 21, 18, 0.02)",
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              margin: "0 auto 16px",
              borderRadius: 12,
              border: "1px solid rgba(158, 124, 68, 0.4)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: serifFont,
              fontSize: 20,
              fontWeight: 600,
              color: "#9E7C44",
              background: "#FBF8F2",
            }}
          >
            189
          </div>
          <div
            style={{
              fontSize: 10,
              letterSpacing: "0.28em",
              textTransform: "uppercase",
              color: "#9E7C44",
              fontWeight: 500,
              marginBottom: 8,
            }}
          >
            189 Wedding Studio
          </div>
          <h1 style={{ fontFamily: serifFont, fontSize: 32, fontWeight: 400, margin: "0 0 10px", letterSpacing: "0.01em" }}>
            Memories to Keep
          </h1>
          <div style={{ width: 32, height: 1, background: "#D7C9B0", margin: "0 auto 14px" }} />
          <p style={{ color: "#6A645B", fontSize: 13.5, fontWeight: 300, lineHeight: 1.65, margin: 0 }}>
            กรุณาสแกน QR Code จากแผ่นสติ๊กเกอร์หรือกรอกรหัสภาพด้านล่างเพื่อดาวน์โหลดรูปของคุณ
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = lookupCode.trim().replace(/^#/, "").replace(/[^a-zA-Z0-9-]/g, "");
              if (!clean) return;
              window.location.href = `/p/${encodeURIComponent(clean)}`;
            }}
            style={{ marginTop: 22, display: "flex", flexDirection: "column", gap: 10 }}
          >
            <input
              type="text"
              value={lookupCode}
              onChange={(e) => setLookupCode(e.target.value)}
              placeholder="กรอกรหัสภาพ เช่น 7f3e925e-62c"
              style={{
                width: "100%",
                padding: "12px 14px",
                borderRadius: 12,
                border: "1px solid #DFD7C8",
                background: "#FAF8F4",
                color: "#171512",
                fontSize: 13.5,
                textAlign: "center",
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                outline: "none",
              }}
            />
            <button
              type="submit"
              className="primary-btn"
              disabled={!lookupCode.trim()}
              style={{
                width: "100%",
                padding: "12px 16px",
                borderRadius: 12,
                border: "none",
                background: "#171512",
                color: "#FAF8F4",
                fontSize: 14,
                fontWeight: 500,
                fontFamily: "inherit",
                letterSpacing: "0.02em",
                cursor: lookupCode.trim() ? "pointer" : "not-allowed",
                opacity: lookupCode.trim() ? 1 : 0.4,
              }}
            >
              เปิดดูรูปภาพ
            </button>
          </form>

          <a
            href="/album"
            className="ghost-btn"
            style={{
              marginTop: 12,
              display: "block",
              width: "100%",
              padding: "11px 14px",
              borderRadius: 12,
              border: "1px solid #E8E2D7",
              background: "#FAF8F4",
              color: "#6A645B",
              fontSize: 12.5,
              fontWeight: 500,
              textDecoration: "none",
            }}
          >
            ดูอัลบั้มภาพรวมงานล่าสุด
          </a>
          <div style={{ marginTop: 16, display: "flex", justifyContent: "center", gap: 16 }}>
            <a
              href="/studio"
              style={{
                fontSize: 11.5,
                color: "#9E7C44",
                fontWeight: 500,
                textDecoration: "none",
                borderBottom: "1px solid #DFD2B8",
                paddingBottom: 1,
              }}
            >
              Cloud Studio (ทีมงาน)
            </a>
            <a
              href="/manual"
              style={{
                fontSize: 11.5,
                color: "#8A8479",
                textDecoration: "none",
                borderBottom: "1px solid #E2D9C9",
                paddingBottom: 1,
              }}
            >
              คู่มือปฏิบัติการ
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "28px 16px 44px",
      }}
    >
      {meta?.logoUrl && (
        <img
          src={meta.logoUrl}
          alt={meta.studioCredit || "Studio Logo"}
          style={{
            maxHeight: 40,
            maxWidth: 160,
            objectFit: "contain",
            marginBottom: 8,
          }}
        />
      )}
      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 10,
          fontSize: 10,
          letterSpacing: "0.28em",
          textTransform: "uppercase",
          color: accent,
          fontWeight: 500,
          marginBottom: 6,
        }}
      >
        <span style={{ width: 20, height: 1, background: accent, opacity: 0.5 }} />
        <span>{meta?.studioCredit || "189 Wedding Studio"}</span>
        <span style={{ width: 20, height: 1, background: accent, opacity: 0.5 }} />
      </div>
      <h1
        style={{
          fontFamily: serifFont,
          fontSize: 34,
          fontWeight: 400,
          margin: "0 0 4px",
          letterSpacing: "0.01em",
          textAlign: "center",
          color: "#171512",
        }}
      >
        {meta?.title || "Your Photo Keepsake"}
      </h1>
      <p style={{ margin: "0 0 24px", fontSize: 12.5, fontWeight: 300, color: "#6A645B", textAlign: "center" }}>
        {meta?.dateText ? `${meta.dateText} • ` : ""}ภาพที่ระลึกของคุณพร้อมสำหรับบันทึกแล้ว
      </p>

      <main
        className="rise-in"
        style={{
          maxWidth: 410,
          width: "100%",
          background: "#FFFFFF",
          border: "1px solid #E8E2D7",
          borderRadius: 20,
          padding: "20px 20px 22px",
          boxShadow: "0 28px 70px rgba(23, 21, 18, 0.07), 0 4px 14px rgba(23, 21, 18, 0.025)",
        }}
      >
        {meta?.pdpaEnabled && !pdpaAccepted && (
          <div
            style={{
              background: "#F8F3E8",
              border: "1px solid #E7D9BD",
              color: "#6C5326",
              fontSize: 12,
              lineHeight: 1.5,
              padding: "10px 12px",
              borderRadius: 12,
              marginBottom: 12,
              textAlign: "center",
            }}
          >
            ภาพนี้จัดเก็บเพื่อการดาวน์โหลดส่วนตัวในงานเท่านั้น ตามนโยบายคุ้มครองข้อมูลส่วนบุคคล (PDPA)
            <div style={{ marginTop: 8 }}>
              <button
                type="button"
                onClick={() => {
                  setPdpaAccepted(true);
                  try {
                    localStorage.setItem("189_pdpa_ok", "1");
                  } catch {}
                }}
                style={{
                  background: "#171512",
                  color: "#FFFFFF",
                  border: "none",
                  borderRadius: 999,
                  padding: "6px 14px",
                  fontSize: 11,
                  fontWeight: 500,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                รับทราบ
              </button>
            </div>
          </div>
        )}
        {isLineBrowser && (
          <div
            style={{
              background: "#F6F0E4",
              border: "1px solid #E6D8BC",
              color: "#6C5326",
              fontSize: 12,
              lineHeight: 1.5,
              padding: "10px 12px",
              borderRadius: 14,
              marginBottom: 14,
              textAlign: "center",
            }}
          >
            เปิดผ่าน LINE อยู่ — สามารถกดปุ่มด้านล่าง หรือแตะค้างที่รูปเพื่อบันทึกได้เลย
          </div>
        )}

        <div
          style={{
            background: "#F7F5F0",
            border: "1px solid #EFECE5",
            borderRadius: 18,
            padding: 14,
            marginBottom: 18,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            minHeight: imgState === "ready" ? undefined : 220,
          }}
        >
          {!baseImageUrl ? (
            <div style={{ padding: "40px 16px", textAlign: "center" }}>
              <p style={{ color: "#991B1B", fontSize: 13, margin: 0 }}>
                ยังไม่ได้ตั้งค่า VITE_R2_PUBLIC_URL
              </p>
            </div>
          ) : (
            <>
              {(imgState === "retrying" || imgState === "loading") && (
                <div style={{ padding: "24px 12px", textAlign: "center", color: "#6E6A63" }}>
                  <p style={{ fontSize: 13, fontWeight: 500, margin: "0 0 6px" }}>
                    {imgState === "retrying"
                      ? `กำลังอัปโหลดภาพจากหน้างาน (${retryCount}/${MAX_AUTO_RETRIES})...`
                      : "กำลังโหลดภาพความคมชัดสูง..."}
                  </p>
                  <p style={{ fontSize: 11, color: "#9A948A", margin: 0 }}>
                    หน้านี้จะรีเฟรชให้อัตโนมัติ กรุณารอสักครู่
                  </p>
                </div>
              )}

              {imgState === "failed" && (
                <div style={{ padding: "28px 12px", textAlign: "center" }}>
                  <p style={{ fontSize: 13, color: "#6E6A63", margin: "0 0 12px" }}>
                    ยังไม่พบภาพบนคลาวด์ในขณะนี้ (อาจยังอัปโหลดไม่เสร็จ)
                  </p>
                  <button
                    onClick={handleManualRetry}
                    style={{
                      padding: "10px 18px",
                      borderRadius: 12,
                      border: "1px solid #D1C9BA",
                      background: "#FFFFFF",
                      color: "#1A1917",
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: "pointer",
                      fontFamily: "inherit",
                    }}
                  >
                    ลองโหลดอีกครั้ง
                  </button>
                </div>
              )}

              <img
                className="strip-img"
                src={imageUrl}
                alt="Wedding Photo Strip"
                onLoad={() => setImgState("ready")}
                onError={handleImgError}
                onClick={() => imgState === "ready" && setZoomed(true)}
                style={{
                  width: "100%",
                  maxWidth: 280,
                  height: "auto",
                  display: imgState === "ready" ? "block" : "none",
                  borderRadius: 6,
                  boxShadow: "0 14px 32px rgba(26, 25, 23, 0.14)",
                  cursor: "zoom-in",
                }}
              />
            </>
          )}
        </div>

        <button
          className="primary-btn"
          onClick={handleSave}
          disabled={imgState !== "ready" || saving}
          style={{
            width: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            padding: "15px 18px",
            borderRadius: 12,
            border: "none",
            background: "#171512",
            color: "#FAF8F4",
            fontWeight: 500,
            letterSpacing: "0.02em",
            fontSize: 14.5,
            fontFamily: "inherit",
            cursor: imgState !== "ready" || saving ? "not-allowed" : "pointer",
            opacity: imgState !== "ready" || saving ? 0.5 : 1,
          }}
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3v12" />
            <path d="m7 10 5 5 5-5" />
            <path d="M5 21h14" />
          </svg>
          {saving ? "กำลังเตรียมไฟล์..." : "บันทึกรูปลงมือถือ"}
        </button>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 10 }}>
          <a
            className="ghost-btn"
            href={lineShareUrl}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 7,
              padding: "12px 12px",
              borderRadius: 12,
              border: "1px solid #DFD7C8",
              background: "#FAF8F4",
              color: "#171512",
              fontWeight: 500,
              fontSize: 13,
              textDecoration: "none",
            }}
          >
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: 999,
                background: "#06C755",
                display: "inline-block",
              }}
            />
            แชร์เข้า LINE
          </a>
          <a
            className="ghost-btn"
            href="/album"
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "12px 12px",
              borderRadius: 12,
              border: "1px solid #DFD7C8",
              background: "#FAF8F4",
              color: "#171512",
              fontWeight: 500,
              fontSize: 13,
              textDecoration: "none",
            }}
          >
            ดูอัลบั้มทั้งงาน
          </a>
        </div>

        {status && (
          <p style={{ fontSize: 12, color: "#6E6A63", margin: "12px 0 0", textAlign: "center" }}>
            {status}
          </p>
        )}

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginTop: 14,
            paddingTop: 12,
            borderTop: "1px solid #EFECE5",
            fontSize: 11,
            color: "#8A8479",
          }}
        >
          <span>Full Resolution Strip</span>
          <span style={{ fontFamily: "ui-monospace, SFMono-Regular, monospace" }}>#{uuid}</span>
        </div>
      </main>

      <p
        style={{
          fontSize: 12,
          color: "#8A8479",
          margin: "14px 0 0",
          textAlign: "center",
          lineHeight: 1.55,
        }}
      >
        แตะที่รูปเพื่อขยายดูเต็มหน้าจอ
        <br />
        หากกดปุ่มไม่บันทึก ให้แตะค้างที่รูปแล้วเลือก “บันทึกรูปภาพ”
      </p>

      {zoomed && imgState === "ready" && (
        <div
          onClick={() => setZoomed(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(18, 17, 15, 0.9)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            zIndex: 50,
            cursor: "zoom-out",
          }}
        >
          <img
            src={imageUrl}
            alt="Photo Strip Fullscreen"
            style={{
              maxHeight: "92vh",
              maxWidth: "92vw",
              borderRadius: 8,
              boxShadow: "0 24px 60px rgba(0, 0, 0, 0.45)",
            }}
          />
        </div>
      )}
    </div>
  );
}
