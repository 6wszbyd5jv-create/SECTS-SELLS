// Card pictures of bugs, drawn from the same walking body the fights use, and hearts.
import { radiusOf } from "./bug.js";
import { Creature, bounds } from "./creature.js";

export function portrait(bug, px = 64, hurt = 0) {
  const cv = document.createElement("canvas");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = cv.height = px * dpr;
  cv.style.width = cv.style.height = px + "px";
  const ctx = cv.getContext("2d");
  ctx.scale(dpr, dpr);
  const R = radiusOf(bug.genes);
  const c = new Creature(bug, 0, 0, -Math.PI / 2, R);
  const b = bounds(c);
  const span = Math.max(b.x1 - b.x0, b.y1 - b.y0, R * 3.2);
  const s = ((px * 0.92) / span) * Math.min(1, 0.72 + R / 60);
  ctx.translate(px / 2, px / 2);
  ctx.scale(s, s);
  ctx.translate(-(b.x0 + b.x1) / 2, -(b.y0 + b.y1) / 2);
  c.draw(ctx, { hurt });
  return cv;
}
// Hearts as little SVGs: full, half or empty, with armor hearts in blue.
let hid = 0;
const HP =
  "M12 21.3s-7.6-4.7-10-9.3C.4 8.7 2.3 4.6 6.2 4.2 8.6 4 10.6 5.3 12 7.2c1.4-1.9 3.4-3.2 5.8-3 3.9.4 5.8 4.5 4.2 7.8-2.4 4.6-10 9.3-10 9.3z";
function heartSvg(fill, cap, color, px) {
  const id = "h" + hid++;
  const capId = "c" + hid++;
  return `<svg width="${px}" height="${px}" viewBox="0 0 24 24" style="vertical-align:-2px">
    <clipPath id="${capId}"><rect width="${cap}" height="24"/></clipPath>
    <clipPath id="${id}"><rect width="${fill}" height="24"/></clipPath>
    <path d="${HP}" fill="rgba(0,0,0,.35)" stroke="rgba(255,255,255,.35)" stroke-width="1.2" clip-path="url(#${capId})"/>
    <path d="${HP}" fill="${color}" clip-path="url(#${id})"/></svg>`;
}
export function heartsHTML(cur, max, armorCur = 0, armorMax = 0, px = 16) {
  let s = "";
  for (let i = 0; i < Math.ceil(max / 2); i++) {
    const cap = Math.min(2, max - i * 2) * 12;
    const f = Math.max(0, Math.min(2, cur - i * 2)) * 12;
    s += heartSvg(f, cap, "#ff4d5e", px);
  }
  for (let i = 0; i < Math.ceil(armorMax / 2); i++) {
    const f = Math.max(0, Math.min(2, armorCur - i * 2)) * 12;
    s += heartSvg(f, 24, "#59b8ff", px);
  }
  return `<span class="hearts">${s}</span>`;
}
