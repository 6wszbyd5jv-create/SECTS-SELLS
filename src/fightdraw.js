// Drawing a fight on the canvas.
import { TEAM_TINTS, drawStone, sandCanvas } from "./arenamap.js";
import { rnd } from "./rng.js";
import { TAU } from "./shared.js";

export const SHOW_HITBOXES = typeof location !== "undefined" && location.search.includes("hitboxes");

export const SHOW_WORDS = typeof location !== "undefined" && location.search.includes("words");

export function fmtHalves(h) {
  if (!h) return "0♥";
  const whole = Math.floor(h / 2),
    half = h % 2;
  return (whole ? whole : "") + (half ? "½" : "") + "♥";
}

// ---------------------------------------------------------------- drawing
export function fitView(map, area) {
  const s = Math.min(area.w / map.W, area.h / map.H);
  return { s, ox: area.x + (area.w - map.W * s) / 2, oy: area.y + (area.h - map.H * s) / 2 };
}

export function drawFight(ctx, f, view, dpr, t) {
  const map = f.map,
    { s, ox, oy } = view;
  if (!map.bg || map.bgScale !== s * dpr) {
    map.bg = sandCanvas(map, s * dpr);
    map.bgScale = s * dpr;
  }
  ctx.save();
  const sh = f.shake;
  ctx.translate(ox + rnd(-sh, sh), oy + rnd(-sh, sh));
  ctx.fillStyle = "rgba(200,235,255,0.25)";
  ctx.beginPath();
  ctx.roundRect(-10, -10, map.W * s + 20, map.H * s + 20, 18);
  ctx.fill();
  ctx.strokeStyle = "rgba(230,250,255,0.7)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, map.W * s, map.H * s, 10);
  ctx.clip();
  ctx.drawImage(map.bg, 0, 0, map.W * s, map.H * s);
  ctx.scale(s, s);
  if (f.race) {
    ctx.strokeStyle = "rgba(255,255,255,0.7)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(22, 0);
    ctx.lineTo(22, map.H);
    ctx.stroke();
    const sq = 8;
    for (let y = 0, k = 0; y < map.H; y += sq, k++)
      for (let j = 0; j < 2; j++) {
        ctx.fillStyle = (k + j) % 2 ? "#222" : "#f4f0e0";
        ctx.fillRect(f.finishX + j * sq, y, sq, sq);
      }
    if (f.race === "lanes" || f.race === "wander") {
      ctx.strokeStyle = "#7a5a32";
      ctx.lineWidth = 3;
      for (let i = 1; i < f.sides.length; i++) {
        const y = (map.H / f.sides.length) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(map.W, y);
        ctx.stroke();
      }
    }
  }
  if (f.ring) {
    ctx.fillStyle = "rgba(255,245,220,0.35)";
    ctx.beginPath();
    ctx.arc(f.ring.x, f.ring.y, f.ring.r, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "#8a6a3a";
    ctx.lineWidth = 4;
    ctx.setLineDash([7, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const o of map.obs) drawStone(ctx, o);
  for (const b of f.all)
    if (b.sled && !b.dead) {
      const s = b.sled,
        T = b.nodes[b.nodes.length - 1],
        taut = Math.hypot(T.x - s.x, T.y - s.y) > b.R * 3.5;
      ctx.strokeStyle = "#7a5a32";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(T.x, T.y);
      if (taut) ctx.lineTo(s.x + 8, s.y);
      else ctx.quadraticCurveTo((T.x + s.x) / 2, (T.y + s.y) / 2 + 6, s.x + 8, s.y);
      ctx.stroke();
      // the load: a little wooden sled stacked with pebbles
      ctx.save();
      ctx.translate(s.x, s.y + (s.moving ? Math.sin(t * 40) * 0.4 : 0));
      ctx.fillStyle = "#8a6038";
      ctx.strokeStyle = "#4a2e14";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(-9, -7, 18, 14, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#9a9284";
      for (const [px, py, pr] of [
        [-4, -2, 4],
        [3, 1, 4.5],
        [-1, 3, 3],
      ]) {
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  for (const b of f.all) {
    if (b.dead) continue;
    if (b.poisonT > 0 && Math.random() < 0.15)
      f.parts.push({
        x: b.x + rnd(-b.r, b.r) * 0.6,
        y: b.y + rnd(-b.r, b.r) * 0.6,
        vx: rnd(-10, 10),
        vy: -rnd(15, 35),
        life: 0.7,
        t: 0,
        r: rnd(1.5, 3),
        col: "rgba(170,225,60,0.8)",
      });
    b.draw(ctx, {
      tint: f.sides.length <= 6 ? TEAM_TINTS[b.team] : null,
      flash: b.flash,
      hurt: b.hurt,
      alpha: b.out ? 0.55 : 1,
    });
    if (b.webT > 0) {
      ctx.strokeStyle = `rgba(250,250,245,${Math.min(0.85, b.webT)})`;
      ctx.lineWidth = 1;
      for (let k = 0; k < 7; k++) {
        const a = k * 0.9;
        ctx.beginPath();
        ctx.moveTo(b.x + Math.cos(a) * b.r * 1.3, b.y + Math.sin(a) * b.r * 1.3);
        ctx.lineTo(b.x + Math.cos(a + 2.6) * b.r * 1.3, b.y + Math.sin(a + 2.6) * b.r * 1.3);
        ctx.stroke();
      }
    }
    if (b.stunT > 0) {
      const H = b.nodes[0];
      for (let k = 0; k < 3; k++) {
        const a = f.t * 6 + (k * TAU) / 3;
        ctx.fillStyle = "#fff6a8";
        ctx.font = `${Math.max(8, b.r * 0.7)}px system-ui`;
        ctx.textAlign = "center";
        ctx.fillText("✦", H.x + Math.cos(a) * b.r * 0.6, H.y - b.r * 0.6 + Math.sin(a) * b.r * 0.25);
      }
    }
    if (b.flipped && !b.out) {
      const pinFrac = Math.min(1, b.flipT / (b.downT || 4));
      const w = b.r * 2.2,
        y = b.y - b.r * 1.8 - 4;
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillRect(b.x - w / 2 - 1, y - 1, w + 2, 6);
      ctx.fillStyle = pinFrac > 0.7 ? "#ff6b4a" : "#ffd66b";
      ctx.fillRect(b.x - w / 2, y, w * pinFrac, 4);
    }
  }
  if (f.shoe) {
    const s = f.shoe,
      u = Math.min(1, s.t / s.tele);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.a);
    if (!s.down) {
      // the shadow grows and darkens as the shoe comes down
      ctx.fillStyle = `rgba(20,14,8,${0.12 + 0.45 * u})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, s.rx * (1.5 - 0.5 * u), s.ry * (1.5 - 0.5 * u), 0, 0, TAU);
      ctx.fill();
    } else {
      // the sole, with its tread
      ctx.fillStyle = "#3a2e26";
      ctx.strokeStyle = "#1a120c";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, s.rx, s.ry, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(0,0,0,0.5)";
      ctx.lineWidth = 2.5;
      for (let k = -3; k <= 3; k++) {
        ctx.beginPath();
        ctx.moveTo(k * s.rx * 0.25, -s.ry * 0.8);
        ctx.lineTo(k * s.rx * 0.25 + 4, s.ry * 0.8);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  for (const gl of f.globs) {
    if (gl.kind === "bomb") {
      // a shadow on the ground and the bomb up in the air above it
      ctx.fillStyle = "rgba(40,25,10,0.3)";
      ctx.beginPath();
      ctx.ellipse(gl.x, gl.y, gl.r * 1.1, gl.r * 0.7, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#ff9a3c";
      ctx.strokeStyle = "#7a2a08";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(gl.x, gl.y - gl.z, gl.r * (1 + gl.z / 120), 0, TAU);
      ctx.fill();
      ctx.stroke();
      continue;
    }
    ctx.fillStyle = gl.kind === "web" ? "rgba(245,245,238,0.9)" : "rgba(160,215,45,0.9)";
    ctx.strokeStyle = gl.kind === "web" ? "rgba(180,180,170,0.9)" : "rgba(70,100,20,0.8)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(gl.x, gl.y, gl.r, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }
  if (SHOW_HITBOXES)
    for (const b of f.all)
      if (!b.dead)
        for (const p of b.parts()) {
          ctx.strokeStyle =
            p.kind === "weapon"
              ? "#ff3b3b"
              : p.kind === "head"
                ? "#ffd400"
                : p.kind === "abdomen"
                  ? "#3bd1ff"
                  : p.kind === "leg"
                    ? "#ffffff"
                    : "#9cff6b";
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, TAU);
          ctx.stroke();
        }
  for (const p of f.parts) {
    ctx.globalAlpha = 1 - p.t / p.life;
    if (p.ring) {
      const u = p.t / p.life;
      ctx.strokeStyle = p.col;
      ctx.lineWidth = 3 * (1 - u) + 0.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * (0.3 + u * 1.4), 0, TAU);
      ctx.stroke();
      continue;
    }
    if (p.streak) {
      ctx.strokeStyle = p.col;
      ctx.lineWidth = p.r;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
      ctx.stroke();
      continue;
    }
    if (p.leg) {
      const a = p.a + p.t * 9 * Math.max(0, 1 - p.t * 1.5);
      ctx.strokeStyle = p.col;
      ctx.lineWidth = Math.max(1.5, p.r * 0.15);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(p.x - Math.cos(a) * p.r, p.y - Math.sin(a) * p.r);
      ctx.lineTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(a + 0.8) * p.r * 0.8, p.y + Math.sin(a + 0.8) * p.r * 0.8);
      ctx.stroke();
      continue;
    }
    ctx.fillStyle = p.col;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textAlign = "center";
  for (const tx of f.texts) {
    ctx.globalAlpha = 1 - tx.t / 1.1;
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(0,0,0,0.65)";
    ctx.strokeText(tx.s, tx.x, tx.y);
    ctx.fillStyle = tx.col;
    ctx.fillText(tx.s, tx.x, tx.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  ctx.restore();
}
