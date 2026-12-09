// Draws a blob from its genome, top down, facing +x. Every trait changes the body.
import { D } from "./data.js";

const TAU = Math.PI * 2;

export function blobRadius(g) {
  return D.config.radiusBase + g.size * D.config.radiusPerSize;
}

function bodyPath(ctx, r, t, seed, wob = 1) {
  ctx.beginPath();
  const N = 28;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * TAU;
    const k = 1 + wob * (0.055 * Math.sin(3 * a + t * 3 + seed) + 0.035 * Math.sin(5 * a - t * 2.1 + seed * 2));
    const x = Math.cos(a) * r * k, y = Math.sin(a) * r * k;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
}

// opts: x, y, scale, t, facing, flash (0-1), team ("me" | "foe" | null), lunge (0-1), alpha, moving (0-1)
export function drawBlob(ctx, g, o) {
  const s = o.scale ?? 1;
  const r = blobRadius(g) * s;
  const t = o.t ?? 0;
  const h = g.hue;
  const base = `hsl(${h},55%,55%)`;
  const dark = `hsl(${h},45%,30%)`;
  const light = `hsl(${h},70%,78%)`;
  const mv = o.moving ?? 0.5;
  const lunge = o.lunge ?? 0;
  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.globalAlpha = o.alpha ?? 1;

  // shadow and team ring
  ctx.fillStyle = "rgba(40,30,15,0.22)";
  ctx.beginPath(); ctx.ellipse(r * 0.12, r * 0.22, r * 1.1, r * 1.0, 0, 0, TAU); ctx.fill();
  if (o.team) {
    ctx.strokeStyle = o.team === "me" ? "rgba(70,170,255,0.9)" : "rgba(255,80,70,0.9)";
    ctx.lineWidth = Math.max(2, r * 0.12);
    ctx.beginPath(); ctx.arc(0, 0, r * 1.32, 0, TAU); ctx.stroke();
  }

  ctx.rotate(o.facing ?? 0);
  ctx.lineCap = "round"; ctx.lineJoin = "round";

  // --- movement parts, under the body
  const loco = g.loco;
  if (loco === "legs") {
    ctx.strokeStyle = dark; ctx.lineWidth = Math.max(1.5, r * 0.12);
    for (let i = 0; i < 3; i++) for (const side of [-1, 1]) {
      const ax = (-0.4 + i * 0.4) * r;
      const sw = Math.sin(t * 14 * mv + i * 2 + (side > 0 ? Math.PI : 0)) * 0.35 * r * mv;
      ctx.beginPath(); ctx.moveTo(ax, side * r * 0.6);
      ctx.lineTo(ax + sw * 0.5 + 0.1 * r, side * r * 1.15);
      ctx.lineTo(ax + sw + 0.25 * r * (i - 1), side * r * 1.45);
      ctx.stroke();
    }
  } else if (loco === "crawl") {
    ctx.fillStyle = `hsl(${h},35%,38%)`;
    bodyPath(ctx, r * 1.14, t * 0.6, g.seed + 3, 1.6); ctx.fill();
  } else if (loco === "hopper") {
    ctx.fillStyle = dark; ctx.strokeStyle = dark; ctx.lineWidth = Math.max(2, r * 0.2);
    for (const side of [-1, 1]) {
      const ext = Math.max(0, Math.sin(t * 5)) * 0.3 * r * mv;
      ctx.beginPath(); ctx.moveTo(-0.3 * r, side * 0.6 * r);
      ctx.lineTo(0.15 * r, side * 1.25 * r);
      ctx.lineTo(-1.05 * r - ext, side * 0.95 * r);
      ctx.stroke();
    }
  } else if (loco === "cilia") {
    ctx.strokeStyle = light; ctx.lineWidth = Math.max(1, r * 0.06);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * TAU;
      const wv = Math.sin(t * 9 + i * 0.8) * 0.25;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95);
      ctx.lineTo(Math.cos(a + wv) * r * 1.28, Math.sin(a + wv) * r * 1.28);
      ctx.stroke();
    }
  } else if (loco === "jet") {
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.ellipse(-r * 1.0, 0, r * 0.35, r * 0.22, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = `hsla(${h},60%,65%,0.8)`;
    for (const side of [-1, 1]) {
      const f = Math.sin(t * 7) * 0.2;
      ctx.beginPath(); ctx.moveTo(-0.2 * r, side * 0.8 * r);
      ctx.quadraticCurveTo(-0.9 * r, side * (1.5 + f) * r, -1.1 * r, side * 0.5 * r);
      ctx.closePath(); ctx.fill();
    }
  }

  // --- weapon parts that sit under the body
  const wpn = g.weapon;
  const reachOut = lunge * r * 0.35;
  if (wpn === "pincers") {
    for (const side of [-1, 1]) {
      ctx.strokeStyle = dark; ctx.lineWidth = r * 0.22;
      ctx.beginPath(); ctx.moveTo(0.3 * r, side * 0.6 * r); ctx.lineTo(0.95 * r + reachOut, side * 0.75 * r); ctx.stroke();
      ctx.save(); ctx.translate(1.15 * r + reachOut, side * 0.7 * r);
      ctx.fillStyle = `hsl(${h},50%,42%)`; ctx.strokeStyle = dark; ctx.lineWidth = Math.max(1, r * 0.06);
      const open = 0.35 + lunge * 0.4;
      ctx.beginPath(); ctx.ellipse(0, 0, r * 0.42, r * 0.3, 0, side * open, TAU - side * open, side < 0); ctx.lineTo(0, 0); ctx.closePath();
      ctx.fill(); ctx.stroke(); ctx.restore();
    }
  } else if (wpn === "mantis") {
    ctx.strokeStyle = "hsl(95,45%,40%)"; ctx.lineWidth = r * 0.13;
    for (const side of [-1, 1]) {
      const sw = lunge * 0.9;
      ctx.beginPath(); ctx.moveTo(0.2 * r, side * 0.75 * r);
      ctx.lineTo(0.9 * r, side * (1.0 - sw * 0.5) * r);
      ctx.quadraticCurveTo(1.6 * r + reachOut, side * (0.8 - sw) * r, 1.3 * r + reachOut, side * (0.2 - sw * 0.2) * r);
      ctx.stroke();
    }
  } else if (wpn === "stinger") {
    // tail behind, whipping over the top when it strikes (drawn after body)
    if (lunge < 0.2) {
      ctx.fillStyle = dark;
      for (let i = 0; i < 4; i++) {
        const k = i / 3;
        const sway = Math.sin(t * 3 + i) * 0.12 * r;
        ctx.beginPath(); ctx.arc(-r * (1.0 + k * 0.7), sway * k, r * (0.28 - k * 0.1), 0, TAU); ctx.fill();
      }
      ctx.fillStyle = "#2b1a12";
      ctx.beginPath(); ctx.moveTo(-r * 1.95, 0); ctx.lineTo(-r * 1.65, -r * 0.14); ctx.lineTo(-r * 1.65, r * 0.14); ctx.fill();
    }
  }

  // --- spikes stick out from the rim
  if (g.armor === "spikes" || g.armor === "crystal") {
    const n = g.armor === "spikes" ? 12 : 7;
    ctx.fillStyle = g.armor === "spikes" ? `hsl(${h},30%,85%)` : "rgba(170,240,255,0.9)";
    ctx.strokeStyle = g.armor === "spikes" ? dark : "rgba(60,140,180,0.9)"; ctx.lineWidth = 1;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + 0.2;
      const len = g.armor === "spikes" ? 1.42 : 1.3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a - 0.17) * r * 0.9, Math.sin(a - 0.17) * r * 0.9);
      ctx.lineTo(Math.cos(a) * r * len, Math.sin(a) * r * len);
      ctx.lineTo(Math.cos(a + 0.17) * r * 0.9, Math.sin(a + 0.17) * r * 0.9);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }

  // --- body
  const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r * 1.1);
  grad.addColorStop(0, light); grad.addColorStop(0.55, base); grad.addColorStop(1, dark);
  ctx.fillStyle = grad;
  bodyPath(ctx, r, t, g.seed); ctx.fill();
  ctx.strokeStyle = dark; ctx.lineWidth = Math.max(1, r * 0.07); ctx.stroke();

  // --- hide on top of the body
  ctx.save();
  bodyPath(ctx, r, t, g.seed); ctx.clip();
  if (g.armor === "scales") {
    ctx.strokeStyle = `hsla(${h},40%,28%,0.55)`; ctx.lineWidth = Math.max(1, r * 0.05);
    const sc = Math.max(3, r * 0.28);
    for (let y = -r; y < r + sc; y += sc * 0.7) for (let x = -r; x < r + sc; x += sc) {
      const ox = (Math.round(y / (sc * 0.7)) % 2) * sc * 0.5;
      ctx.beginPath(); ctx.arc(x + ox, y, sc * 0.55, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    }
  } else if (g.armor === "shell") {
    ctx.fillStyle = `hsl(${(h + 30) % 360},35%,45%)`;
    ctx.beginPath(); ctx.ellipse(-r * 0.12, 0, r * 0.82, r * 0.78, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = `hsl(${(h + 30) % 360},30%,25%)`; ctx.lineWidth = Math.max(1, r * 0.07);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      ctx.moveTo(-r * 0.12 + Math.cos(a) * r * 0.32, Math.sin(a) * r * 0.32);
      ctx.lineTo(-r * 0.12 + Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.76);
    }
    ctx.stroke();
    ctx.beginPath(); ctx.arc(-r * 0.12, 0, r * 0.32, 0, TAU); ctx.stroke();
  } else if (g.armor === "crystal") {
    ctx.fillStyle = "rgba(160,235,255,0.55)"; ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 1;
    const pts = [[-0.4, -0.3], [0.1, -0.5], [-0.1, 0.35], [-0.6, 0.2], [0.3, 0.1]];
    for (const [px, py] of pts) {
      ctx.beginPath();
      ctx.moveTo((px) * r, (py - 0.22) * r); ctx.lineTo((px + 0.18) * r, py * r);
      ctx.lineTo(px * r, (py + 0.22) * r); ctx.lineTo((px - 0.18) * r, py * r); ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
  } else if (g.armor === "slime") {
    ctx.fillStyle = "rgba(190,255,170,0.18)"; ctx.fillRect(-r * 2, -r * 2, r * 4, r * 4);
  }
  ctx.restore();
  if (g.armor === "slime") {
    ctx.strokeStyle = "rgba(170,255,150,0.6)"; ctx.lineWidth = Math.max(1.5, r * 0.12);
    bodyPath(ctx, r * 1.08, t * 1.5, g.seed + 1, 1.8); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.beginPath(); ctx.ellipse(-r * 0.35, -r * 0.45, r * 0.22, r * 0.1, -0.5, 0, TAU); ctx.fill();
  }

  // --- organs, glowing through the skin
  const org = g.organ;
  const pulse = 0.5 + 0.5 * Math.sin(t * 4 + g.seed);
  if (org === "heart") {
    ctx.fillStyle = `rgba(220,40,60,${0.45 + pulse * 0.3})`;
    ctx.beginPath(); ctx.arc(-r * 0.2, 0, r * (0.18 + pulse * 0.05), 0, TAU); ctx.fill();
  } else if (org === "healgland" || org === "tidecore") {
    const col = org === "healgland" ? "120,255,150" : "110,220,255";
    const gg = ctx.createRadialGradient(-r * 0.15, 0, 0, -r * 0.15, 0, r * 0.6);
    gg.addColorStop(0, `rgba(${col},${0.8})`); gg.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(-r * 0.15, 0, r * (0.5 + pulse * 0.1), 0, TAU); ctx.fill();
    if (org === "tidecore") {
      ctx.strokeStyle = `rgba(${col},0.8)`; ctx.lineWidth = Math.max(1, r * 0.06);
      ctx.beginPath(); ctx.arc(-r * 0.15, 0, r * 0.32, t * 2, t * 2 + 4.5); ctx.stroke();
    }
  } else if (org === "pheromone") {
    ctx.fillStyle = `rgba(255,110,190,${0.5 + pulse * 0.3})`;
    for (const [px, py] of [[-0.45, -0.3], [-0.2, 0.4], [-0.6, 0.15], [0.05, -0.45]]) {
      ctx.beginPath(); ctx.arc(px * r, py * r, r * 0.11, 0, TAU); ctx.fill();
    }
  } else if (org === "regrowth") {
    ctx.fillStyle = `rgba(230,255,120,${0.5 + pulse * 0.4})`;
    for (let i = 0; i < 6; i++) {
      const a = i * 1.1 + t * 0.5;
      ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.45 - r * 0.1, Math.sin(a) * r * 0.45, r * 0.07, 0, TAU); ctx.fill();
    }
  }

  // --- weapons on top: claws, fangs, mouths, the stinger strike
  if (wpn === "claws") {
    ctx.fillStyle = "#f3ead2"; ctx.strokeStyle = "#5b4a33"; ctx.lineWidth = 1;
    for (const side of [-1, 1]) {
      ctx.save(); ctx.translate(0.78 * r + reachOut, side * 0.5 * r); ctx.rotate(side * (0.5 - lunge * 0.6));
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath(); ctx.moveTo(0, k * r * 0.12);
        ctx.quadraticCurveTo(r * 0.45, k * r * 0.12 - side * r * 0.05, r * 0.5, k * r * 0.12 + side * r * 0.12);
        ctx.quadraticCurveTo(r * 0.25, k * r * 0.12 + side * r * 0.06, 0, k * r * 0.12 + r * 0.05);
        ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
  } else if (wpn === "venomfang") {
    for (const side of [-1, 1]) {
      ctx.fillStyle = "#f6f0e0";
      ctx.beginPath(); ctx.moveTo(0.82 * r, side * 0.22 * r); ctx.lineTo((1.25 + lunge * 0.3) * r, side * 0.1 * r); ctx.lineTo(0.85 * r, side * 0.05 * r); ctx.fill();
      ctx.fillStyle = "#9b3ad0";
      ctx.beginPath(); ctx.arc((1.18 + lunge * 0.3) * r, side * 0.12 * r, r * 0.06, 0, TAU); ctx.fill();
    }
  } else if (wpn === "spitter") {
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.roundRect(0.6 * r, -0.17 * r, 0.6 * r + reachOut * 0.4, 0.34 * r, r * 0.12); ctx.fill();
    ctx.fillStyle = "#b8f04a";
    ctx.beginPath(); ctx.arc(1.2 * r + reachOut * 0.4, 0, 0.12 * r, 0, TAU); ctx.fill();
  } else if (wpn === "nub") {
    ctx.strokeStyle = dark; ctx.lineWidth = Math.max(1, r * 0.08);
    ctx.beginPath(); ctx.arc(0.62 * r, 0, r * (0.18 + lunge * 0.12), -1.1, 1.1); ctx.stroke();
  } else if (wpn === "stinger" && lunge >= 0.2) {
    ctx.fillStyle = dark;
    for (let i = 0; i < 4; i++) {
      const k = i / 3;
      ctx.beginPath(); ctx.arc(-r * 0.8 + k * r * 1.9, -r * 0.15 * Math.sin(k * Math.PI), r * (0.26 - k * 0.08), 0, TAU); ctx.fill();
    }
    ctx.fillStyle = "#2b1a12";
    ctx.beginPath(); ctx.moveTo(r * 1.65, 0); ctx.lineTo(r * 1.3, -r * 0.14); ctx.lineTo(r * 1.3, r * 0.14); ctx.fill();
  }

  // --- eyes
  const er = Math.max(1.5, r * 0.17);
  for (const side of [-1, 1]) {
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(r * 0.45, side * r * 0.3, er, 0, TAU); ctx.fill();
    ctx.fillStyle = "#151515";
    ctx.beginPath(); ctx.arc(r * 0.45 + er * 0.35, side * r * 0.3, er * 0.55, 0, TAU); ctx.fill();
  }

  if (o.flash > 0) {
    ctx.globalAlpha = (o.alpha ?? 1) * Math.min(1, o.flash);
    ctx.fillStyle = "#fff";
    bodyPath(ctx, r, t, g.seed); ctx.fill();
  }
  ctx.restore();
}

// Static portrait into a small canvas for cards.
export function portrait(g, px = 72) {
  const cv = document.createElement("canvas");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = cv.height = px * dpr;
  cv.style.width = cv.style.height = px + "px";
  const ctx = cv.getContext("2d");
  ctx.scale(dpr, dpr);
  const r = blobRadius(g);
  const scale = (px * 0.3) / Math.max(r, 22);
  drawBlob(ctx, g, { x: px / 2, y: px / 2, scale, t: 0.4, facing: -Math.PI / 2, moving: 0.3 });
  return cv;
}
