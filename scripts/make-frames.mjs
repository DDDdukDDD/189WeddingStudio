// Draws the illustrated card frames. All artwork is made here, so there is nothing to license.
// Run `node scripts/make-frames.mjs` after changing it; it writes the on-site templates and the website copies.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let seed = 1;
const rnd = (a = 0, b = 1) => {
  seed = (seed * 16807) % 2147483647;
  return a + ((seed - 1) / 2147483646) * (b - a);
};
const pick = (list) => list[Math.floor(rnd(0, list.length))];
const n = (v) => +v.toFixed(1);
const rad = (d) => (d * Math.PI) / 180;
const at = (x, y, turn, body, size = 1) =>
  `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(turn)}) scale(${+size.toFixed(3)})">${body}</g>`;

/* ---------- plants ---------- */
const SAGE = [["#8FA68A", "#7B9477"], ["#A5B79C", "#91A689"], ["#748F72", "#627D61"], ["#B9C6AC", "#A6B599"]];
const OLIVE = [["#9DA77F", "#89946B"], ["#B4BB95", "#A0A881"], ["#7F8D67", "#6D7B56"]];

/** Points along +x from the stem. Two halves in two shades, with a pale vein. */
const leaf = (len, wide, [a, b]) =>
  `<path d="M0 0C${n(len * 0.25)} ${n(-wide)} ${n(len * 0.7)} ${n(-wide * 0.8)} ${len} 0Z" fill="${a}"/>` +
  `<path d="M0 0C${n(len * 0.25)} ${n(wide)} ${n(len * 0.7)} ${n(wide * 0.8)} ${len} 0Z" fill="${b}"/>` +
  `<path d="M${n(len * 0.06)} 0H${n(len * 0.86)}" stroke="#fff" stroke-opacity=".35" stroke-width="1.6" fill="none"/>`;
const round = (size, [a, b]) =>
  `<g transform="translate(${n(size * 0.55)} 0)"><ellipse rx="${n(size * 0.55)}" ry="${n(size * 0.5)}" fill="${a}"/>` +
  `<path d="M${n(-size * 0.55)} 0A${n(size * 0.55)} ${n(size * 0.5)} 0 0 0 ${n(size * 0.55)} 0Z" fill="${b}" fill-opacity=".7"/>` +
  `<path d="M${n(-size * 0.5)} 0H${n(size * 0.35)}" stroke="#fff" stroke-opacity=".4" stroke-width="1.5"/></g>`;

/** A stem that bends as it grows, leaves on both sides getting smaller towards the tip. */
function branch(x, y, angle, length, { bend = 20, kind = "leaf", size = 62, tones = SAGE, stem = "#7E8F72", gap = 0.42 } = {}) {
  const step = size * gap;
  const count = Math.floor(length / step);
  let [px, py, a] = [x, y, angle];
  const line = [`M${n(x)} ${n(y)}`];
  const leaves = [];
  for (let i = 0; i < count; i++) {
    a += bend / count;
    px += Math.cos(rad(a)) * step;
    py += Math.sin(rad(a)) * step;
    line.push(`L${n(px)} ${n(py)}`);
    if (i === 0) continue;
    const small = 1 - (i / count) * 0.55;
    const side = i % 2 ? 1 : -1;
    const s = size * small * rnd(0.85, 1.12);
    const turn = a + side * rnd(38, 58);
    leaves.push(at(px, py, turn, kind === "round" ? round(s * 0.82, pick(tones)) : leaf(s, s * 0.21, pick(tones))));
  }
  leaves.push(at(px, py, a, kind === "round" ? round(size * 0.36, pick(tones)) : leaf(size * 0.5, size * 0.1, pick(tones))));
  return `<path d="${line.join("")}" fill="none" stroke="${stem}" stroke-width="3.2" stroke-linecap="round"/>${leaves.join("")}`;
}

/** Tiny white blossoms on fine stems. */
function breath(x, y, angle, length, colour = "#fff") {
  let out = "";
  for (let i = 0; i < 11; i++) {
    const a = rad(angle + rnd(-32, 32));
    const l = length * rnd(0.45, 1);
    const [ex, ey] = [x + Math.cos(a) * l, y + Math.sin(a) * l];
    out += `<path d="M${n(x)} ${n(y)}Q${n(x + Math.cos(a) * l * 0.5 + rnd(-10, 10))} ${n(y + Math.sin(a) * l * 0.5 + rnd(-10, 10))} ${n(ex)} ${n(ey)}" stroke="#A9B39A" stroke-width="1.8" fill="none"/>`;
    const r = rnd(5, 9);
    for (let k = 0; k < 5; k++) out += `<circle cx="${n(ex + Math.cos(rad(k * 72)) * r * 0.8)}" cy="${n(ey + Math.sin(rad(k * 72)) * r * 0.8)}" r="${n(r * 0.62)}" fill="${colour}" stroke="#E4D9CC" stroke-width=".8"/>`;
    out += `<circle cx="${n(ex)}" cy="${n(ey)}" r="${n(r * 0.35)}" fill="#E8C98A"/>`;
  }
  return out;
}

const BLUSH = ["#F6D9D5", "#F0C6C2", "#E8B0AE", "#DD9A9B", "#CC8386"];
const CREAM = ["#FDF4E8", "#F9E9D6", "#F2DAC0", "#E8C7A6", "#D9B08B"];
const ROSE = ["#EDB9B7", "#E3A2A2", "#D58A8D", "#C37478", "#AB5F65"];
const petal = (r, wide) => `M0 0C${n(-wide)} ${n(-r * 0.35)} ${n(-wide * 0.95)} ${n(-r)} ${n(-wide * 0.18)} ${n(-r)}Q0 ${n(-r * 0.93)} ${n(wide * 0.18)} ${n(-r)}C${n(wide * 0.95)} ${n(-r)} ${n(wide)} ${n(-r * 0.35)} 0 0Z`;

/** A garden rose seen from above: rings of petals, paler outside, deeper towards the heart. */
function rose(r, tones) {
  let out = "";
  const rings = [[1, 7, 0.62], [0.8, 6, 0.58], [0.61, 6, 0.46], [0.43, 5, 0.36], [0.27, 4, 0.24]];
  rings.forEach(([size, count, wide], i) => {
    const turn = rnd(0, 360);
    for (let k = 0; k < count; k++) {
      const s = r * size * rnd(0.94, 1.06);
      out += `<path transform="rotate(${n(turn + (k * 360) / count + rnd(-6, 6))})" d="${petal(s, r * wide)}" fill="${tones[i]}" stroke="${tones[Math.min(4, i + 1)]}" stroke-width="1.6" stroke-opacity=".55"/>`;
    }
  });
  return out + `<path d="M${n(-r * 0.09)} ${n(r * 0.02)}a${n(r * 0.1)} ${n(r * 0.1)} 0 1 1 ${n(r * 0.12)} ${n(r * 0.07)}" fill="none" stroke="${tones[4]}" stroke-width="2.4" stroke-linecap="round"/>`;
}
/** Open five-petal flower with stamens. */
function daisy(r, tones) {
  let out = "";
  for (let k = 0; k < 5; k++) out += `<path transform="rotate(${k * 72 + rnd(-5, 5)})" d="${petal(r, r * 0.62)}" fill="${tones[k % 2]}" stroke="${tones[2]}" stroke-width="1.4"/>`;
  for (let k = 0; k < 11; k++) {
    const a = rad(k * 33);
    out += `<path d="M0 0L${n(Math.cos(a) * r * 0.32)} ${n(Math.sin(a) * r * 0.32)}" stroke="#C9A25E" stroke-width="1.5"/><circle cx="${n(Math.cos(a) * r * 0.34)}" cy="${n(Math.sin(a) * r * 0.34)}" r="${n(r * 0.045)}" fill="#B98B3E"/>`;
  }
  return out + `<circle r="${n(r * 0.13)}" fill="#DDBB74"/>`;
}
const bud = (r, tones) =>
  `<path d="M0 ${n(r * 0.7)}C${n(-r)} ${n(r * 0.2)} ${n(-r * 0.6)} ${n(-r)} 0 ${n(-r)}C${n(r * 0.6)} ${n(-r)} ${n(r)} ${n(r * 0.2)} 0 ${n(r * 0.7)}Z" fill="${tones[1]}"/>` +
  `<path d="M0 ${n(r * 0.7)}C${n(-r * 0.2)} 0 ${n(r * 0.1)} ${n(-r * 0.7)} ${n(r * 0.35)} ${n(-r * 0.85)}C${n(r * 0.8)} ${n(-r * 0.3)} ${n(r * 0.6)} ${n(r * 0.4)} 0 ${n(r * 0.7)}Z" fill="${tones[2]}"/>` +
  `<path d="M${n(-r * 0.55)} ${n(r * 0.2)}Q${n(-r * 0.3)} ${n(r)} 0 ${n(r)}Q${n(r * 0.3)} ${n(r)} ${n(r * 0.55)} ${n(r * 0.2)}Q0 ${n(r * 0.6)} ${n(-r * 0.55)} ${n(r * 0.2)}Z" fill="#8FA186"/>`;

/** Corner arrangements, drawn as if growing from (0,0) to the right and down. */
const greenCorner = () =>
  branch(-20, 40, 4, 520, { bend: 22, size: 84 }) +
  branch(30, -20, 82, 470, { bend: -20, size: 84 }) +
  branch(0, 0, 18, 380, { bend: 26, kind: "round", size: 66, tones: OLIVE }) +
  branch(0, 10, 66, 340, { bend: -24, kind: "round", size: 66, tones: OLIVE }) +
  breath(60, 50, 40, 230) +
  branch(-10, 0, 40, 250, { bend: 14, size: 80 });
const flowerCorner = (a = BLUSH, b = CREAM, c = ROSE) =>
  branch(20, 30, 2, 470, { bend: 18, size: 78 }) +
  branch(30, 20, 88, 430, { bend: -18, size: 78 }) +
  branch(40, 40, 24, 330, { bend: 22, kind: "round", size: 60, tones: OLIVE }) +
  branch(40, 40, 64, 300, { bend: -20, kind: "round", size: 60, tones: OLIVE }) +
  breath(120, 60, 18, 230) + breath(60, 120, 74, 210) +
  at(268, 62, 30, bud(30, c)) + at(66, 272, -20, bud(28, a)) +
  at(196, 40, 0, daisy(58, b)) + at(46, 190, 0, rose(62, b)) +
  at(150, 122, 0, daisy(44, a)) +
  at(72, 72, 0, rose(104, a)) + at(176, 86, 0, rose(50, c));

/* ---------- people and party things ---------- */
const SKIN = "#F6D3BC";
const LINE = "#5B4A42";
const face = (r) =>
  `<circle r="${r}" fill="${SKIN}"/>` +
  `<circle cx="${n(-r * 0.52)}" cy="${n(r * 0.3)}" r="${n(r * 0.17)}" fill="#F0A79E" opacity=".65"/><circle cx="${n(r * 0.52)}" cy="${n(r * 0.3)}" r="${n(r * 0.17)}" fill="#F0A79E" opacity=".65"/>` +
  `<g fill="none" stroke="${LINE}" stroke-width="${n(r * 0.075)}" stroke-linecap="round"><path d="M${n(-r * 0.52)} ${n(r * 0.06)}q${n(r * 0.14)} ${n(r * 0.14)} ${n(r * 0.28)} 0"/><path d="M${n(r * 0.24)} ${n(r * 0.06)}q${n(r * 0.14)} ${n(r * 0.14)} ${n(r * 0.28)} 0"/><path d="M${n(-r * 0.16)} ${n(r * 0.4)}q${n(r * 0.16)} ${n(r * 0.17)} ${n(r * 0.32)} 0"/></g>`;

/** Bride and groom holding hands. Feet at y = 0, about 300 wide and 480 tall. */
function couple() {
  const groom =
    `<path d="M-46 -12h36v-168h20v168h36v-196h-92z" fill="#3B4658"/><path d="M-52 0q0 -18 20 -18h22v18zM52 0q0 -18 -20 -18h-22v18z" fill="#2B2320"/>` +
    `<path d="M-62 -300q0 -34 38 -38h48q38 4 38 38l-4 136h-116z" fill="#465369"/>` +
    `<path d="M-22 -340l22 74 22 -74z" fill="#fff"/><path d="M-26 -340l26 96 -40 -56 -8 -34zM26 -340l-26 96 40 -56 8 -34z" fill="#3B4658"/>` +
    `<path d="M0 -322l-17 -10v20zM0 -322l17 -10v20z" fill="#B78B45"/><circle cy="-322" r="4.5" fill="#9A7234"/>` +
    `<circle cy="-228" r="4" fill="#2C3545"/><circle cy="-202" r="4" fill="#2C3545"/>` +
    at(34, -290, 0, rose(12, BLUSH)) +
    `<path d="M-58 -308q-26 46 -16 118" stroke="#465369" stroke-width="30" stroke-linecap="round" fill="none"/><circle cx="-74" cy="-178" r="14" fill="${SKIN}"/>` +
    `<path d="M58 -308q26 40 34 104" stroke="#465369" stroke-width="30" stroke-linecap="round" fill="none"/>` +
    `<rect x="-13" y="-360" width="26" height="28" rx="10" fill="#EBC1A8"/>` +
    `<g transform="translate(0 -404)">${face(56)}<circle cx="-56" cy="6" r="10" fill="${SKIN}"/><circle cx="56" cy="6" r="10" fill="${SKIN}"/>` +
    `<path d="M-60 -4C-70 -62 -26 -80 6 -74C50 -76 70 -44 60 -4C52 -22 44 -32 34 -38C6 -22 -30 -24 -44 -34C-52 -26 -56 -16 -60 -4Z" fill="#4A352B"/></g>`;
  const bride =
    `<path d="M-6 -452C-86 -440 -118 -250 -128 -30Q-60 -8 -10 -20Z" fill="#fff" opacity=".78" stroke="#E7DACB" stroke-width="2"/>` +
    `<path d="M-40 -250C-62 -160 -112 -60 -124 -8Q0 22 124 -8C112 -60 62 -160 40 -250Z" fill="#FFFDFA" stroke="#E5D6C5" stroke-width="2.5"/>` +
    `<path d="M-22 -230Q-46 -110 -62 -6M22 -230Q46 -110 62 -6M0 -230V0" stroke="#EADFD1" stroke-width="2.5" fill="none"/>` +
    `<path d="M-122 -14q14 -16 28 -2q14 -16 28 0q14 -16 28 2q14 -16 28 0q14 -16 28 0q14 -16 28 -2q14 -16 28 0q14 -14 26 0" fill="none" stroke="#E2D0BB" stroke-width="3"/>` +
    `<path d="M-34 -336h68l6 90q-40 16 -80 0z" fill="${SKIN}"/><path d="M-40 -306q20 -18 40 0q20 -18 40 0l2 62q-42 18 -84 0z" fill="#FFFDFA" stroke="#E5D6C5" stroke-width="2.5"/>` +
    `<path d="M-42 -248q42 18 84 0v10q-42 18 -84 0z" fill="#E9C6C0"/>` +
    `<path d="M-38 -322q-30 40 -56 116" stroke="${SKIN}" stroke-width="20" stroke-linecap="round" fill="none"/>` +
    `<path d="M38 -322q34 50 -14 96" stroke="${SKIN}" stroke-width="20" stroke-linecap="round" stroke-linejoin="round" fill="none"/>` +
    `<rect x="-11" y="-360" width="22" height="32" rx="10" fill="#EBC1A8"/>` +
    `<g transform="translate(0 -404)"><circle cy="-66" r="27" fill="#6A4632"/><path d="M-58 14C-72 -58 -30 -76 0 -76S72 -58 58 14Q50 34 40 36H-40Q-50 34 -58 14Z" fill="#6A4632"/>${face(52)}` +
    `<path d="M-54 2C-58 -44 -30 -62 0 -60C34 -62 58 -44 54 2C44 -12 26 -24 8 -40C-8 -20 -36 -16 -54 2Z" fill="#7A5340"/>` +
    [-44, -24, -2, 20, 42].map((x, i) => at(x, -50 - (i === 2 ? 12 : i % 2 ? 8 : 0), 0, i % 2 ? daisy(12, CREAM) : rose(13, i ? BLUSH : ROSE))).join("") + `</g>` +
    `<g transform="translate(14 -214)">${[...Array(7)].map((_, i) => at(0, 0, 40 + i * 17, leaf(48, 9, SAGE[i % 4]))).join("")}${at(-18, 2, 0, rose(20, BLUSH))}${at(16, -4, 0, rose(21, CREAM))}${at(0, 18, 0, rose(18, ROSE))}${at(-2, -18, 0, rose(17, BLUSH))}</g>`;
  return at(-72, 0, 0, groom) + at(84, 0, 0, bride) + at(18, -196, 0, `<circle r="13" fill="${SKIN}"/>`);
}

const heart = (s, fill) => `<path transform="scale(${s})" d="M0 9C-14 -2 -11 -12 -5 -12C-2 -12 0 -9 0 -7C0 -9 2 -12 5 -12C11 -12 14 -2 0 9Z" fill="${fill}"/>`;
const rings =
  `<g fill="none" stroke-width="9"><circle cx="-20" cy="8" r="30" stroke="#C99F55"/><circle cx="20" cy="8" r="30" stroke="#DDB970"/><path d="M-1 -14a30 30 0 0 1 9 14" stroke="#C99F55"/></g>` +
  `<path d="M20 -26l-15 -15 7 -10h16l7 10z" fill="#DDEBF0" stroke="#9FBBC6" stroke-width="2.5" stroke-linejoin="round"/><path d="M5 -41h30M13 -41l7 14 7 -14" stroke="#9FBBC6" stroke-width="2" fill="none"/>`;
const cake =
  `<ellipse cy="56" rx="62" ry="9" fill="#DCC7AE"/><rect x="-50" y="14" width="100" height="40" rx="6" fill="#FFF9F1" stroke="#E6D4BE" stroke-width="2.5"/><rect x="-36" y="-20" width="72" height="36" rx="6" fill="#F9E1DD" stroke="#EAC5BF" stroke-width="2.5"/><rect x="-22" y="-50" width="44" height="32" rx="6" fill="#FFF9F1" stroke="#E6D4BE" stroke-width="2.5"/>` +
  `<path d="M-50 24q10 14 20 0q10 14 20 0q10 14 20 0q10 14 20 0q10 14 20 0" fill="none" stroke="#E3A9A6" stroke-width="4"/><path d="M-22 -42q7 10 15 0q7 10 14 0q8 10 15 0" fill="none" stroke="#E3A9A6" stroke-width="4"/>${at(0, -62, 0, heart(1.3, "#D07C80"))}`;
const cheers = [-1, 1].map((s) =>
  `<g transform="translate(${s * 24} 4) rotate(${s * -16})"><path d="M-13 -52h26l-4 46q-9 14 -18 0z" fill="#FBF1DA" stroke="#CDB07A" stroke-width="2.5"/><path d="M-12 -34h24l-3 28q-9 13 -18 0z" fill="#EFCB80"/><path d="M0 4v34M-14 40h28" stroke="#CDB07A" stroke-width="4" stroke-linecap="round"/><circle cx="-3" cy="-20" r="2.5" fill="#fff"/><circle cx="4" cy="-28" r="2" fill="#fff"/></g>`).join("") +
  `<g stroke="#D9A94F" stroke-width="4" stroke-linecap="round"><path d="M0 -66v-14M-16 -62l-8 -11M16 -62l8 -11"/></g>`;
const dove =
  `<path d="M-52 8q20 -8 34 -4q8 -34 48 -44q-4 24 -14 36q22 -8 34 4q-8 2 -12 8q-16 24 -46 18q-24 -2 -44 -18z" fill="#fff" stroke="#CFC2B4" stroke-width="2.8" stroke-linejoin="round"/><path d="M-10 6q14 -6 26 -10" stroke="#CFC2B4" stroke-width="2.5" fill="none"/><circle cx="36" cy="4" r="2.8" fill="${LINE}"/><path d="M50 6l9 2 -9 3z" fill="#D9A24F"/>` +
  at(62, 14, 60, leaf(26, 6, SAGE[0]));
const letter =
  `<rect x="-52" y="-34" width="104" height="70" rx="7" fill="#FBEDE6" stroke="#DDBFB2" stroke-width="2.8"/><path d="M-50 -30L0 10L50 -30" fill="none" stroke="#DDBFB2" stroke-width="2.8"/>${at(0, 8, 0, heart(1.5, "#C9757A"))}`;
/** White cut-out edge, like a sticker, with a soft shadow so it sits on top of the photo. */
const sticker = (x, y, turn, body, size = 1) => at(x, y, turn, `<g filter="url(#cut)">${body}</g>`, size);

/* ---------- frames ---------- */
const slotHoles = (slots) => slots.map((s) => `<rect x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}" rx="${s.r || 0}" fill="#000"/>`).join("");
const rule = (s, colour, pad = 0) => `<rect x="${s.x - pad}" y="${s.y - pad}" width="${s.width + pad * 2}" height="${s.height + pad * 2}" rx="${s.r || 0}" fill="none" stroke="${colour}" stroke-width="2.5"/>`;
const svg = (w, h, paper, slots, under, over) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>
  <mask id="m"><rect width="${w}" height="${h}" fill="#fff"/>${slotHoles(slots)}</mask>
  <filter id="hand" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".018" numOctaves="2" seed="4" result="t"/><feDisplacementMap in="SourceGraphic" in2="t" scale="7" xChannelSelector="R" yChannelSelector="G" result="d"/><feDropShadow in="d" dx="1" dy="4" stdDeviation="5" flood-color="#4a3a2c" flood-opacity=".22"/></filter>
  <filter id="cut" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur in="SourceAlpha" stdDeviation="5" result="g"/><feComponentTransfer in="g" result="e"><feFuncA type="linear" slope="14" intercept="-0.9"/></feComponentTransfer><feFlood flood-color="#fff" flood-opacity="1" result="c"/><feComposite in="c" in2="e" operator="in" result="w"/><feDropShadow in="w" dx="0" dy="4" stdDeviation="5" flood-color="#4a3a2c" flood-opacity=".3" result="s"/><feMerge><feMergeNode in="s"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs><g mask="url(#m)"><rect width="${w}" height="${h}" fill="${paper}"/>${under}</g>${over}</svg>`;
const hand = (body) => `<g filter="url(#hand)">${body}</g>`;
const flip = (x, y, sx, sy, size, body) => `<g transform="translate(${x} ${y}) scale(${sx * size} ${sy * size})">${body}</g>`;
const both = (body, right = body) => body + `<g transform="translate(600 0)">${right}</g>`;
const twice = (strip) => {
  const shift = (r) => ({ ...r, x: r.x + 600 });
  return [strip, { photoSlots: strip.photoSlots.map(shift), qrSlot: shift(strip.qrSlot), textArea: shift(strip.textArea) }];
};
const scatter = (points) => points.map(([x, y, s, c, t]) => at(x, y, t || 0, heart(s, c))).join("");

const FRAMES = [
  {
    id: "garden-postcard", name: "สวนใบไม้ 4×6", description: "ใบไม้เขียวอ่อนโอบรูป 1 รูปใหญ่", paper: "#F8F7F1", w: 1200, h: 1800, seed: 11,
    strips: [{ photoSlots: [{ x: 84, y: 84, width: 1032, height: 1290 }], qrSlot: { x: 950, y: 1512, width: 166, height: 166 }, textArea: { x: 84, y: 1486, width: 820, height: 240, align: "left", coverBg: "#F8F7F1" } }],
    over: () => rule({ x: 84, y: 84, width: 1032, height: 1290 }, "#C9CDB6") + hand(flip(1212, -14, -1, 1, 0.92, greenCorner()) + flip(-10, 1470, 1, -1, 0.74, greenCorner())),
  },
  {
    id: "blossom-postcard", name: "ดอกไม้ชมพู 4×6", description: "ช่อกุหลาบและใบไม้ที่มุมรูป 1 รูปใหญ่", paper: "#FCF5F2", w: 1200, h: 1800, seed: 23,
    strips: [{ photoSlots: [{ x: 84, y: 84, width: 1032, height: 1290 }], qrSlot: { x: 950, y: 1540, width: 166, height: 166 }, textArea: { x: 84, y: 1486, width: 800, height: 240, align: "left", coverBg: "#FCF5F2" } }],
    over: () => rule({ x: 84, y: 84, width: 1032, height: 1290 }, "#E6C6BF") + hand(flip(-8, -8, 1, 1, 1, flowerCorner()) + flip(1212, 1476, -1, -1, 0.86, flowerCorner(CREAM, BLUSH, ROSE))),
  },
  {
    id: "couple-postcard", name: "บ่าวสาว 4×6", description: "ภาพวาดคู่บ่าวสาวยืนหน้ารูป 1 รูปใหญ่", paper: "#FBF6EE", w: 1200, h: 1800, seed: 31,
    strips: [{ photoSlots: [{ x: 70, y: 70, width: 1060, height: 1270 }], qrSlot: { x: 984, y: 1512, width: 150, height: 150 }, textArea: { x: 384, y: 1452, width: 600, height: 250, align: "left", coverBg: "#FBF6EE" } }],
    over: () =>
      rule({ x: 70, y: 70, width: 1060, height: 1270 }, "#D9C19A") +
      hand(branch(40, 1752, -4, 330, { bend: -6, size: 48 }) + branch(1180, 1764, 184, 420, { bend: 6, size: 44, tones: OLIVE }) + flip(1206, -6, -1, 1, 0.5, flowerCorner())) +
      sticker(196, 1744, 0, couple(), 0.86) + scatter([[386, 1396, 1.7, "#DE9C9C", -12], [430, 1372, 1.1, "#E9BDB8", 14], [1096, 1412, 1.5, "#DE9C9C", 10], [1052, 1392, 1, "#E9BDB8", -14]]),
  },
  {
    id: "garden-landscape", name: "สวนดอกไม้ 6×4", description: "แนวนอน ดอกไม้และใบไม้ที่มุมรูป", paper: "#FBF7F0", w: 1800, h: 1200, seed: 47,
    strips: [{ photoSlots: [{ x: 70, y: 60, width: 1660, height: 880 }], qrSlot: { x: 1570, y: 984, width: 160, height: 160 }, textArea: { x: 366, y: 976, width: 1150, height: 176, align: "left", coverBg: "#FBF7F0" } }],
    over: () => rule({ x: 70, y: 60, width: 1660, height: 880 }, "#DCCBAE") + hand(flip(1812, -12, -1, 1, 0.84, greenCorner()) + flip(-12, 1212, 1, -1, 0.98, flowerCorner(CREAM, BLUSH, ROSE))),
  },
  {
    id: "blossom-strip", name: "ดอกไม้ 2×6", description: "สติ๊กเกอร์คู่ 3 รูป แต่งช่อดอกไม้", paper: "#FCF5F2", w: 1200, h: 1800, seed: 59,
    strips: twice({ photoSlots: [70, 520, 970].map((y) => ({ x: 48, y, width: 504, height: 414 })), qrSlot: { x: 422, y: 1572, width: 130, height: 130 }, textArea: { x: 42, y: 1480, width: 370, height: 240, align: "left", coverBg: "#FCF5F2" } }),
    over: () => {
      const one = [70, 520, 970].map((y) => rule({ x: 48, y, width: 504, height: 414 }, "#E6C6BF")).join("") +
        hand(flip(-6, -4, 1, 1, 0.52, flowerCorner()) + flip(606, 1010, -1, -1, 0.4, flowerCorner(CREAM, BLUSH, ROSE)) + flip(606, 1496, -1, -1, 0.5, flowerCorner()));
      return `<svg width="600" height="1800">${one}</svg><svg x="600" width="600" height="1800">${one}</svg>`;
    },
  },
  {
    id: "sticker-strip", name: "สติ๊กเกอร์งานแต่ง 2×6", description: "สติ๊กเกอร์คู่ 3 รูป มีบ่าวสาว แหวน เค้ก และนก", paper: "#F6EDE1", w: 1200, h: 1800, seed: 71,
    strips: twice({ photoSlots: [64, 520, 976].map((y) => ({ x: 48, y, width: 504, height: 416, r: 22 })), qrSlot: { x: 422, y: 1572, width: 130, height: 130 }, textArea: { x: 42, y: 1486, width: 370, height: 236, align: "left", coverBg: "#F6EDE1" } }),
    under: () => {
      let dots = "";
      for (let y = 24; y < 1800; y += 46) for (let x = 18; x < 1200; x += 46) dots += at(x + ((y / 46) % 2 > 1 ? 23 : 0), y, rnd(-20, 20), heart(0.45, "#EBD3C6"));
      return dots;
    },
    over: () => {
      const one = [64, 520, 976].map((y) => rule({ x: 48, y, width: 504, height: 416, r: 22 }, "#fff", 4)).join("") +
        sticker(74, 86, -12, rings, 0.86) + sticker(530, 478, 10, cheers, 0.86) + sticker(74, 926, -8, cake, 0.8) + sticker(526, 1000, 8, dove, 0.72) + sticker(76, 1392, -10, letter, 0.72) +
        sticker(486, 1552, 0, couple(), 0.42) + scatter([[300, 500, 1, "#DE9C9C", -10], [330, 508, 0.7, "#E5AFAA", 12], [270, 956, 0.9, "#DE9C9C", 10]]);
      return `<svg width="600" height="1800">${one}</svg><svg x="600" width="600" height="1800">${one}</svg>`;
    },
  },
];

const web = [];
for (const f of FRAMES) {
  seed = f.seed;
  const slots = f.strips.flatMap((s) => s.photoSlots);
  const under = f.under ? f.under() : "";
  const art = svg(f.w, f.h, f.paper, slots, under, f.over()).replace(/(\.\d)00\b/g, "$1");
  const png = await sharp(Buffer.from(art), { limitInputPixels: false }).png({ palette: true, quality: 92, effort: 8 }).toBuffer();
  const strips = f.strips.map((s) => ({ ...s, photoSlots: s.photoSlots.map(({ r, ...x }) => x), textArea: { ...s.textArea, noSample: true } }));
  const about = { id: f.id, name: f.name, description: f.description, layoutMode: f.strips.length > 1 ? "dual-strip" : "postcard", canvasWidth: f.w, canvasHeight: f.h, dpi: 300, photosRequired: f.strips[0].photoSlots.length };
  const dir = path.join(ROOT, "templates", f.id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "frame.png"), png);
  fs.writeFileSync(path.join(dir, "template.json"), JSON.stringify({ ...about, frameFile: "frame.png", strips }, null, 2) + "\n");
  web.push({ ...about, frameUrl: `/frames/${f.id}/frame.png`, strips });
  const out = path.join(ROOT, "apps/guest-web/public/frames", f.id);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "frame.png"), png);
  console.log(f.id, Math.round(png.length / 1024), "KB");
}
fs.writeFileSync(
  path.join(ROOT, "apps/guest-web/src/lib/illustrated.json"),
  JSON.stringify(web, null, 2) + "\n"
);
// Small copies for the frame picker.
const frames = path.join(ROOT, "apps/guest-web/public/frames");
for (const id of fs.readdirSync(frames))
  await sharp(path.join(frames, id, "frame.png")).resize({ height: 360 }).webp({ quality: 84 }).toFile(path.join(frames, id, "thumb.webp"));
