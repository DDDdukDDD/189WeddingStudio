import React, { useEffect, useState } from "react";

interface AlbumItem {
  uuid: string;
  stripUrl: string;
  folder?: string;
  createdAt?: string;
}

interface CloudAlbumData {
  id: string;
  title: string;
  dateText?: string;
  studioCredit?: string;
  themeAccent?: string;
  pdpaEnabled?: boolean;
  expiresAt?: string | null;
  coverUrl?: string | null;
  logoUrl?: string | null;
  folders?: string[];
  items: AlbumItem[];
}

const serifFont = '"Cormorant Garamond", Georgia, "Times New Roman", serif';

export const CloudAlbum: React.FC<{ r2PublicUrl: string; eventId?: string }> = ({
  r2PublicUrl,
  eventId,
}) => {
  const [album, setAlbum] = useState<CloudAlbumData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeZone, setActiveZone] = useState("");

  useEffect(() => {
    if (!r2PublicUrl) {
      setLoading(false);
      return;
    }
    const key = eventId ? `albums/${encodeURIComponent(eventId)}.json` : "albums/latest.json";
    fetch(`${r2PublicUrl}/${key}?t=${Math.floor(Date.now() / 30000)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setAlbum(data))
      .catch(() => setAlbum(null))
      .finally(() => setLoading(false));
  }, [r2PublicUrl, eventId]);

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "#6A645B", fontSize: 13 }}>
        กำลังโหลดอัลบั้มภาพ...
      </div>
    );
  }

  if (!album) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <div style={{ maxWidth: 380, width: "100%", background: "#FFF", border: "1px solid #E8E2D7", borderRadius: 20, padding: "36px 26px", textAlign: "center" }}>
          <h2 style={{ fontFamily: serifFont, fontSize: 28, fontWeight: 400, margin: "0 0 8px" }}>
            Album Coming Soon
          </h2>
          <p style={{ color: "#6A645B", fontSize: 13, margin: "0 0 18px", lineHeight: 1.6 }}>
            ยังไม่มีอัลบั้มที่ซิงก์ขึ้นคลาวด์ในขณะนี้ — หากมีรหัสภาพจากสติ๊กเกอร์ สามารถเปิดดูรายใบได้ทันที
          </p>
          <a
            href="/"
            className="ghost-btn"
            style={{ display: "inline-block", padding: "10px 18px", borderRadius: 12, border: "1px solid #DFD7C8", background: "#FAF8F4", color: "#171512", fontSize: 13, textDecoration: "none", fontWeight: 500 }}
          >
            กลับหน้าค้นหารหัสภาพ
          </a>
        </div>
      </div>
    );
  }

  const accent =
    album.themeAccent && /^#[0-9a-fA-F]{6}$/.test(album.themeAccent)
      ? album.themeAccent
      : "#9E7C44";
  const expired =
    Boolean(album.expiresAt) && new Date(album.expiresAt!).getTime() < Date.now();
  const zones = Array.from(
    new Set([...(album.folders || []), ...album.items.map((x) => x.folder || "").filter(Boolean)])
  );
  const visibleItems = activeZone
    ? album.items.filter((x) => (x.folder || "") === activeZone)
    : album.items;

  return (
    <div style={{ minHeight: "100vh", paddingBottom: 56 }}>
      {album.coverUrl ? (
        <div
          style={{
            position: "relative",
            maxWidth: 1120,
            margin: "0 auto 28px",
            minHeight: 280,
            borderRadius: "0 0 26px 26px",
            overflow: "hidden",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "#1A1815",
            boxShadow: "0 20px 50px rgba(23,21,18,0.16)",
          }}
        >
          <img
            src={album.coverUrl}
            alt=""
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: 0.72 }}
          />
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "linear-gradient(180deg, rgba(16,14,11,0.42) 0%, rgba(16,14,11,0.75) 100%)",
            }}
          />
          <header style={{ position: "relative", zIndex: 2, textAlign: "center", padding: "44px 20px", color: "#FAF8F4" }}>
            {album.logoUrl ? (
              <img src={album.logoUrl} alt={album.studioCredit || "Logo"} style={{ maxHeight: 44, maxWidth: 170, margin: "0 auto 12px", display: "block", objectFit: "contain" }} />
            ) : (
              <div style={{ width: 42, height: 42, margin: "0 auto 12px", borderRadius: 12, border: "1px solid rgba(229,201,142,0.6)", background: "rgba(23,21,18,0.55)", color: "#E5C98E", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: serifFont, fontSize: 18, fontWeight: 600 }}>
                189
              </div>
            )}
            <div style={{ fontSize: 10, letterSpacing: "0.28em", textTransform: "uppercase", color: "#E5C98E", fontWeight: 500 }}>
              Event Photo Album
            </div>
            <h1 style={{ fontFamily: serifFont, fontSize: 40, fontWeight: 400, margin: "8px 0 4px" }}>
              {album.title}
            </h1>
            <p style={{ margin: 0, fontSize: 13, color: "rgba(250,248,244,0.82)", fontWeight: 300 }}>
              {album.dateText ? `${album.dateText} • ` : ""}ทั้งหมด {album.items.length} ภาพ (แตะเพื่อเปิดรูปขนาดเต็ม)
            </p>
            {album.studioCredit && (
              <div style={{ marginTop: 10, display: "inline-block", fontSize: 10.5, border: "1px solid rgba(255,255,255,0.22)", background: "rgba(23,21,18,0.5)", padding: "5px 14px", borderRadius: 999 }}>
                Captured by {album.studioCredit}
              </div>
            )}
          </header>
        </div>
      ) : (
        <header style={{ maxWidth: 1120, margin: "0 auto 28px", padding: "36px 16px 0", textAlign: "center" }}>
          <div style={{ width: 42, height: 42, margin: "0 auto 12px", borderRadius: 12, border: `1px solid ${accent}66`, background: "#FBF8F2", color: accent, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: serifFont, fontSize: 18, fontWeight: 600 }}>
            189
          </div>
          <div style={{ fontSize: 10, letterSpacing: "0.28em", textTransform: "uppercase", color: accent, fontWeight: 500 }}>
            Event Photo Album
          </div>
          <h1 style={{ fontFamily: serifFont, fontSize: 38, fontWeight: 400, margin: "8px 0 4px" }}>
            {album.title}
          </h1>
          <p style={{ margin: 0, fontSize: 13, color: "#6A645B", fontWeight: 300 }}>
            {album.dateText ? `${album.dateText} • ` : ""}ทั้งหมด {album.items.length} ภาพ
          </p>
        </header>
      )}

      {!expired && zones.length > 0 && (
        <div style={{ maxWidth: 1120, margin: "0 auto 22px", padding: "0 16px", display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
          <button
            type="button"
            onClick={() => setActiveZone("")}
            style={{
              padding: "7px 14px",
              borderRadius: 999,
              border: activeZone === "" ? "1px solid #171512" : "1px solid #E4DDD0",
              background: activeZone === "" ? "#171512" : "#FFFFFF",
              color: activeZone === "" ? "#FAF8F4" : "#6A645B",
              fontSize: 12,
              fontWeight: 500,
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            ทั้งหมด ({album.items.length})
          </button>
          {zones.map((z) => {
            const cnt = album.items.filter((x) => (x.folder || "") === z).length;
            const active = activeZone === z;
            return (
              <button
                key={z}
                type="button"
                onClick={() => setActiveZone(active ? "" : z)}
                style={{
                  padding: "7px 14px",
                  borderRadius: 999,
                  border: active ? "1px solid #171512" : "1px solid #E4DDD0",
                  background: active ? "#171512" : "#FFFFFF",
                  color: active ? "#FAF8F4" : "#6A645B",
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                {z} ({cnt})
              </button>
            );
          })}
        </div>
      )}

      {expired ? (
        <div style={{ maxWidth: 460, margin: "40px auto", padding: "32px 24px", background: "#FFF", border: "1px dashed #D1C8B7", borderRadius: 20, textAlign: "center", color: "#6A645B", fontSize: 14 }}>
          อัลบั้มนี้หมดอายุการเข้าถึงแล้ว กรุณาติดต่อทีมช่างภาพ
        </div>
      ) : (
        <main className="masonry-grid" style={{ maxWidth: 1120, margin: "0 auto", padding: "0 16px" }}>
          {visibleItems.map((item) => (
            <a
              key={item.uuid}
              href={`/p/${item.uuid}`}
              className="masonry-card"
              style={{
                textDecoration: "none",
                color: "inherit",
                background: "#FFFFFF",
                border: "1px solid #E8E2D7",
                borderRadius: 14,
                padding: 10,
                boxShadow: "0 8px 24px rgba(23,21,18,0.035)",
              }}
            >
              <img
                src={item.stripUrl}
                alt={`#${item.uuid}`}
                loading="lazy"
                style={{ width: "100%", height: "auto", display: "block", borderRadius: 3, background: "#FAF7F2" }}
              />
              <div style={{ marginTop: 8, textAlign: "center", fontSize: 10.5, fontFamily: "ui-monospace, monospace", color: "#8D8578" }}>
                #{item.uuid.slice(0, 8)}
                {item.folder ? ` • ${item.folder}` : ""}
              </div>
            </a>
          ))}
        </main>
      )}

      <footer style={{ textAlign: "center", marginTop: 48, fontSize: 10, letterSpacing: "0.24em", textTransform: "uppercase", color: "#9A9286" }}>
        {album.expiresAt ? `Expires ${album.expiresAt.slice(0, 10)} • ` : ""}
        {album.studioCredit || "189 Wedding Studio"}
      </footer>
    </div>
  );
};
