// Arena maps: making them, drawing the sand and stones, and team colors.
import { D } from "./data.js";
import { rint, rnd, seeded } from "./rng.js";
import { TAU } from "./shared.js";

export const TEAM_TINTS = [
  "rgba(30,90,170,0.3)",
  "rgba(170,40,30,0.3)",
  "rgba(40,150,60,0.3)",
  "rgba(190,140,20,0.32)",
  "rgba(140,60,180,0.3)",
  "rgba(30,160,160,0.3)",
];

export const TEAM_COLORS = ["#8ccfff", "#ff9a8a", "#9be39b", "#ffd66b", "#d4a6ff", "#7fe0d8"];

// ---------------------------------------------------------------- arena
export function genArena(seed, W = D.config.arenaW, H = D.config.arenaH) {
  const c = D.config,
    r = seeded(seed);
  const obs = [];
  const n = rint(0, 2, r) + Math.floor((W * H) / (190 * 190) / 2);
  let tries = 0;
  while (obs.length < n && tries++ < 200) {
    const rad = rnd(10, 18, r);
    const x = rnd(40, W - 40, r),
      y = rnd(80, H - 80, r);
    if (obs.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + rad + 45)) continue;
    const pts = Array.from({ length: 10 }, () => rnd(0.82, 1.08, r));
    obs.push({ x, y, r: rad, pts, rot: rnd(0, TAU, r), kind: r() < 0.3 ? "twig" : "pebble" });
  }
  const deco = [];
  for (let i = 0; i < 60; i++)
    deco.push({ x: rnd(0, W, r), y: rnd(0, H, r), r: rnd(1.5, 4.5, r), k: rint(0, 3, r), a: rnd(0, TAU, r) });
  const leaves = [];
  for (let i = 0; i < 6; i++) leaves.push({ x: rnd(0, W, r), y: rnd(0, H, r), a: rnd(0, TAU, r), s: rnd(14, 26, r) });
  return { seed, W, H, obs, deco, leaves, bg: null };
}

export function sandCanvas(map, scale) {
  const cv = document.createElement("canvas");
  cv.width = Math.ceil(map.W * scale);
  cv.height = Math.ceil(map.H * scale);
  const ctx = cv.getContext("2d");
  ctx.scale(scale, scale);
  const g = ctx.createRadialGradient(map.W / 2, map.H / 2, 20, map.W / 2, map.H / 2, Math.max(map.W, map.H) * 0.75);
  g.addColorStop(0, "#dcc9a0");
  g.addColorStop(1, "#c4ad80");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, map.W, map.H);
  const cols = ["rgba(120,100,70,0.25)", "rgba(255,250,235,0.35)", "rgba(150,130,95,0.3)", "rgba(90,80,60,0.2)"];
  for (const d of map.deco) {
    ctx.fillStyle = cols[d.k];
    ctx.beginPath();
    ctx.ellipse(d.x, d.y, d.r, d.r * 0.7, d.a, 0, TAU);
    ctx.fill();
  }
  for (const l of map.leaves || []) {
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.rotate(l.a);
    ctx.fillStyle = "rgba(130,110,60,0.35)";
    ctx.beginPath();
    ctx.ellipse(0, 0, l.s, l.s * 0.45, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "rgba(90,70,40,0.35)";
    ctx.beginPath();
    ctx.moveTo(-l.s, 0);
    ctx.lineTo(l.s, 0);
    ctx.stroke();
    ctx.restore();
  }
  return cv;
}

export function drawStone(ctx, o) {
  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.fillStyle = "rgba(50,35,15,0.25)";
  ctx.beginPath();
  ctx.ellipse(o.r * 0.15, o.r * 0.2, o.r * 1.05, o.r, 0, 0, TAU);
  ctx.fill();
  if (o.kind === "twig") {
    ctx.rotate(o.rot);
    ctx.fillStyle = "#8a6038";
    ctx.beginPath();
    ctx.arc(0, 0, o.r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "rgba(60,35,15,0.6)";
    ctx.lineWidth = 2;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(0, 0, (o.r * i) / 4, 0, TAU);
      ctx.stroke();
    }
  } else {
    const k = o.pts.length;
    const gr = ctx.createRadialGradient(-o.r * 0.35, -o.r * 0.4, 2, 0, 0, o.r * 1.1);
    gr.addColorStop(0, "#b3aa9b");
    gr.addColorStop(1, "#7d7468");
    ctx.fillStyle = gr;
    ctx.beginPath();
    for (let i = 0; i <= k; i++) {
      const a = (i / k) * TAU + o.rot,
        rr = o.r * o.pts[i % k];
      i ? ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(50,40,30,0.5)";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}
