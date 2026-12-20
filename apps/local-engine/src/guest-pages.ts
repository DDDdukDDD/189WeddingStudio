import type { EventProfile, PrintJobRecord, RawPhotoRecord } from "@backdrop/shared";

export function escapeHtml(s: string): string {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Same look as the cloud guest pages. Fonts come from the network when there is one; the page works without.
const CSS = `
*{box-sizing:border-box}body{margin:0;background:#fbf6ec;color:#2a2319;font:16px/1.6 "IBM Plex Sans Thai",system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
h1,h2{font-family:"Cormorant Garamond","Noto Serif Thai",Georgia,serif;font-weight:400;line-height:1.2;margin:0;text-wrap:balance}h1{font-size:clamp(32px,8vw,54px)}h2{font-size:26px}
img{display:block;max-width:100%}a{color:inherit}.mute{color:#695d49}.small{font-size:14px}
.go{display:flex;align-items:center;justify-content:center;width:100%;min-height:56px;background:#80602b;color:#fff;text-decoration:none;font-size:17px;font-weight:500;border:0;cursor:pointer}
.links{display:flex;justify-content:center;gap:32px}.links a{min-height:44px;display:flex;align-items:center;text-underline-offset:5px}
:focus-visible{outline:2px solid #86642c;outline-offset:3px}
.photo{min-height:100dvh;display:flex;flex-direction:column}.photo header{text-align:center;padding:20px 16px 14px}.photo h1{font-size:32px}
.photo figure{margin:0;flex:1;min-height:0;background:#f0e6d2;display:grid;place-items:center;padding:20px}.photo figure img{max-height:62dvh;box-shadow:0 18px 40px #0003}
.act{width:100%;max-width:480px;margin:auto;padding:16px;display:grid;gap:6px;text-align:center}
.solo{padding:28px 16px 48px;max-width:760px;margin:auto}.solo div{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:6px;margin-top:14px}.solo img{width:100%;aspect-ratio:1;object-fit:cover}.solo a{font-size:14px}
.cover{position:relative;min-height:min(64dvh,560px);display:grid;align-content:end;color:#fff;padding:28px max(5vw,16px);background:#141414;overflow:hidden}.cover>img.bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.cover::after{content:"";position:absolute;inset:35% 0 0;background:linear-gradient(transparent,#000b)}.cover>div{position:relative;z-index:1}
.plain{padding:56px max(5vw,16px) 12px}.logo{max-height:44px;max-width:170px;margin-bottom:14px;object-fit:contain}
nav{display:flex;gap:24px;overflow-x:auto;padding:10px max(5vw,16px);position:sticky;top:0;background:#fbf6ec;z-index:2}nav button{flex:none;font:inherit;background:none;border:0;border-bottom:1.5px solid transparent;min-height:44px;padding:0;color:#695d49;cursor:pointer}nav button[aria-pressed=true]{color:#141414;border-color:#86642c;font-weight:500}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px;padding:6px}.grid a{background:#f0e6d2;display:grid;place-items:center;aspect-ratio:3/4;padding:8px}.grid a[hidden]{display:none}.grid img{max-height:100%;width:100%;height:100%;object-fit:contain}
.empty{padding:80px 20px;text-align:center}footer{padding:36px 16px;text-align:center}`;

function page(title: string, body: string): string {
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${escapeHtml(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@400;500&family=IBM+Plex+Sans+Thai:wght@400;500&family=Noto+Serif+Thai:wght@300;400&display=swap" rel="stylesheet"/>
<style>${CSS}</style></head><body>${body}</body></html>`;
}

const thaiDate = (iso: string) =>
  new Date(iso).toLocaleDateString("th-TH-u-ca-gregory", { day: "numeric", month: "long", year: "numeric" });

export function isExpired(event: EventProfile): boolean {
  return Boolean(event.expiresAt) && new Date(event.expiresAt!).getTime() < Date.now();
}

export function renderMessage(title: string, text: string): string {
  return page(title, `<main class="empty"><h1>${escapeHtml(title)}</h1><p class="mute">${escapeHtml(text)}</p></main>`);
}

export function renderAlbum(event: EventProfile, title: string, jobs: PrintJobRecord[]): string {
  const zones = Array.from(new Set(jobs.map((j) => j.folder || "").filter(Boolean)));
  const head = `${event.logoUrl ? `<img class="logo" src="${escapeHtml(event.logoUrl)}" alt="${escapeHtml(event.studioCredit)}"/>` : ""}<h1>${escapeHtml(title)}</h1><div>${escapeHtml([event.dateText, jobs.length ? `${jobs.length} ภาพ` : ""].filter(Boolean).join(" · "))}</div>`;
  const cards = jobs
    .map(
      (j) =>
        `<a href="/p/${escapeHtml(j.uuid)}" data-zone="${escapeHtml(j.folder || "")}"><img src="${escapeHtml(j.stripFileUrl)}" alt="ภาพ ${escapeHtml(j.uuid.slice(0, 8))}" loading="lazy"/></a>`
    )
    .join("");
  return page(
    title,
    `${event.coverUrl ? `<header class="cover"><img class="bg" src="${escapeHtml(event.coverUrl)}" alt=""/><div>${head}</div></header>` : `<header class="plain">${head}</header>`}
${zones.length > 1 || (zones.length === 1 && jobs.some((j) => !j.folder)) ? `<nav aria-label="ช่วงของงาน"><button aria-pressed="true" data-z="">ทั้งหมด</button>${zones.map((z) => `<button aria-pressed="false" data-z="${escapeHtml(z)}">${escapeHtml(z)}</button>`).join("")}</nav>` : ""}
${jobs.length ? `<main class="grid">${cards}</main>` : `<main class="empty mute">ภาพแรกกำลังจะมา เปิดหน้านี้อีกครั้งหลังเริ่มถ่าย</main>`}
<footer class="small mute">${jobs.length ? `<p class="links"><a href="/api/album/download.zip?eventId=${encodeURIComponent(event.id)}">โหลดทั้งอัลบั้ม (.zip)</a></p>` : ""}${escapeHtml(event.studioCredit || "189 Wedding Studio")}${event.expiresAt ? ` · เก็บรูปถึง ${thaiDate(event.expiresAt)}` : ""}</footer>
<script>document.querySelectorAll("nav button").forEach(function(b,i,all){b.onclick=function(){all.forEach(function(x){x.setAttribute("aria-pressed",String(x===b))});document.querySelectorAll(".grid a").forEach(function(a){a.hidden=Boolean(b.dataset.z)&&a.dataset.zone!==b.dataset.z})}})</script>`
  );
}

export function renderPhoto(
  event: EventProfile,
  title: string,
  job: PrintJobRecord,
  solo: RawPhotoRecord[]
): string {
  const line = `https://line.me/R/msg/text/?${encodeURIComponent(`${title} ภาพที่ระลึกของคุณ: ${job.guestUrl}`)}`;
  return page(
    title,
    `<main class="photo"><header>${event.logoUrl ? `<img class="logo" style="margin:0 auto 10px" src="${escapeHtml(event.logoUrl)}" alt="${escapeHtml(event.studioCredit)}"/>` : ""}<h1>${escapeHtml(title)}</h1><div class="mute">${escapeHtml(event.dateText || "")}</div></header>
<figure><img src="${escapeHtml(job.stripFileUrl)}" alt="ภาพของคุณจากงาน ${escapeHtml(title)}"/></figure>
<section class="act"><a class="go" href="/api/jobs/${escapeHtml(job.uuid)}/download">บันทึกรูป</a>
<div class="links"><a href="${line}">ส่งเข้า LINE</a><a href="/album/${encodeURIComponent(event.id)}">ทั้งอัลบั้ม</a></div>
<div class="small mute">ถ้าปุ่มไม่ทำงาน แตะค้างที่รูปแล้วเลือกบันทึก${event.pdpaEnabled ? "<br/>ภาพนี้เก็บไว้ให้แขกในงานเท่านั้น ตาม PDPA" : ""}</div></section></main>
${solo.length ? `<section class="solo"><h2>รูปเดี่ยวความละเอียดเต็ม</h2><div>${solo.map((p, i) => `<a href="/media/raw/${escapeHtml(p.id)}?download=1"><img src="${escapeHtml(p.thumbUrl)}" alt="" loading="lazy"/>โหลดรูปที่ ${i + 1}</a>`).join("")}</div></section>` : ""}`
  );
}
