// The terrarium: the tank scene, bugs wandering, feeding, the grinder, and the tank screen.
import { sellPrice } from "./arena.js";
import { drawGlass, drawLoveTank, drawNameTag, drawRim, polishBackdrop } from "./tankart.js";
import { initAudio, isMuted, setMuted, sfx } from "./audio.js";
import {
  ancestryText,
  archetype,
  awarenessOf,
  baseGenes,
  breed,
  hurtOf,
  hurtSpeedMul,
  isPure,
  legSpeed,
  radiusOf,
  wildBug,
} from "./bug.js";
import { DPR, H, S, W, btn, bugById, ctx, el, log, navBar, recordOf, statsHTML, toast, ui } from "./core.js";
import { Creature, DT } from "./creature.js";
import { D, ITEMS, T } from "./data.js";
import { capacity, eggCap, ensureStart, growNeed, nurture, tankBonus } from "./days.js";
import { brain } from "./brain.js";
import { drawStone, sandCanvas } from "./arenamap.js";
import { describe } from "./morph.js";
import { describeParts } from "./parts.js";
import { rnd } from "./rng.js";
import { resetSave, save, writeSave } from "./save.js";
import { drawItem, showCredits } from "./shop.js";

// ---------------------------------------------------------------- tank
// The terrarium fills the screen. On its right end, behind glass, is a slim love tank. Beside the tank is a table with
// a meat grinder and the food bowl: one pellet in the bowl for every food you have. The cursor is always a pair of
// tweezers: move bugs and decorations, take pellets from the bowl to feed bugs, or drop a bug in the grinder.
export const TANK_ZOOM = 1.6,
  LOVE_W = 105,
  TABLE_W = 230;

export function tankArea() {
  const z = TANK_ZOOM;
  return { x: 12, y: 66, w: Math.max(200, W - 36 - TABLE_W) / z, h: Math.max(160, H - 66 - 72) / z };
}

export const loveBox = () => ({ x0: S.scene.W - LOVE_W, y0: 0, x1: S.scene.W, y1: S.scene.H });

export const mainBox = () => ({ x0: 0, y0: 0, x1: S.scene.W - LOVE_W - 6, y1: S.scene.H });

export const inLove = (id) => (save.love || []).includes(id);

export const busyToday = (b) => b.busyDay === save.day;

// the table beside the tank, in screen pixels: the grinder's hopper on top, the bowl below
export function tableLayout() {
  const sc = S.scene,
    x0 = sc.ox + sc.W * TANK_ZOOM + 12,
    x1 = W - 12,
    cx = (x0 + x1) / 2,
    top = 66,
    bot = H - 72;
  return {
    x0,
    x1,
    cx,
    top,
    bot,
    hopper: { x: cx - 52, y: top + 24, w: 104, h: 70 },
    spout: { x: cx + 40, y: top + 190 },
    bowl: { x: cx, y: top + 300, rx: 88, ry: 34 },
  };
}

export function buildScene() {
  const a = tankArea();
  const sc = { W: a.w, H: a.h, deco: [], leaves: [], obs: [] };
  const mw = sc.W - LOVE_W - 6;
  for (let i = 0; i < 160; i++)
    sc.deco.push({
      x: Math.random() * sc.W,
      y: Math.random() * sc.H,
      r: 1.5 + Math.random() * 4,
      k: Math.floor(Math.random() * 4),
      a: Math.random() * 6,
    });
  for (let i = 0; i < 14; i++)
    sc.leaves.push({
      x: Math.random() * sc.W,
      y: Math.random() * sc.H,
      a: Math.random() * 6,
      s: 16 + Math.random() * 16,
    });
  for (const [fx, fy, r] of [
    [0.12, 0.22, 28],
    [0.7, 0.78, 34],
    [0.5, 0.2, 18],
    [0.3, 0.75, 22],
  ])
    sc.obs.push({
      x: fx * mw,
      y: fy * sc.H,
      r,
      pts: Array.from({ length: 10 }, () => 0.85 + Math.random() * 0.2),
      rot: Math.random() * 6,
      kind: "pebble",
    });
  sc.bg = sandCanvas(sc, DPR);
  polishBackdrop(sc, DPR);
  sc.ox = a.x;
  sc.oy = a.y;
  S.scene = sc;
  S.pellets = S.pellets || [];
  S.flying = S.flying || [];
}

// Where each shop item sits (saved as a fraction of the tank so it survives a resize). Items are obstacles bugs bump into.
export function itemSpots() {
  const sc = S.scene,
    mw = sc.W - LOVE_W - 6,
    defs = [
      [0.5, 0.86],
      [0.13, 0.55],
      [0.86, 0.36],
      [0.42, 0.13],
      [0.7, 0.55],
      [0.28, 0.4],
    ];
  save.itemPos ||= {};
  return (save.items || []).map((id, i) => {
    const p = (save.itemPos[id] ||= { fx: defs[i % defs.length][0], fy: defs[i % defs.length][1] });
    return { id, x: p.fx * mw, y: p.fy * sc.H, r: 14 };
  });
}

export function syncTank() {
  const sc = S.scene;
  if (!sc) return;
  const ids = new Set(save.bugs.map((b) => b.id));
  save.love = (save.love || []).filter((id) => ids.has(id));
  for (const id of [...S.tank.keys()]) if (!ids.has(id)) S.tank.delete(id);
  for (const b of save.bugs)
    if (!S.tank.has(b.id) || S.tank.get(b.id).bug !== b) {
      const R = radiusOf(b.genes) * 1.35 * (b.juvenile ? 0.6 : 1); // hatchlings are little
      const box = inLove(b.id) ? loveBox() : mainBox();
      const c = new Creature(b, rnd(box.x0 + 40, box.x1 - 40), rnd(box.y0 + 50, box.y1 - 50), rnd(0, 6.28), R);
      c.r = R;
      S.tank.set(b.id, c);
    }
}

// Tank bugs walk on their own legs too, just calmer. Hungry ones go for food pellets they notice.
export let tankAcc = 0;

export function updateTank(dt) {
  const sc = S.scene;
  if (!sc) return;
  const bodies = [...S.tank.values()].filter((c) => S.hopper?.id !== c.bug.id);
  const obs = sc.obs.concat(itemSpots());
  tankAcc += dt;
  let n = 0;
  while (tankAcc >= DT && n++ < 8) {
    tankAcc -= DT;
    for (const c of bodies) {
      const bug = c.bug;
      if (S.drag?.c === c) {
        // held in the tweezers: legs dangle and paddle gently near their resting spots, so it lands cleanly
        c.legs.forEach((l, i) => {
          if (!l.alive) return;
          const h = c.legHome(l, 0, 0),
            a = c.legAttach(l),
            w = Math.sin(S.t * 9 + i * 1.3) * 0.12;
          const tx = h.x + (h.x - a.x) * w,
            ty = h.y + (h.y - a.y) * w;
          l.fx += (tx - l.fx) * 0.15;
          l.fy += (ty - l.fy) * 0.15;
          l.planted = true;
          l.pfx = l.fx;
          l.pfy = l.fy;
        });
        continue;
      }
      const box = inLove(bug.id) ? loveBox() : mainBox();
      c.hurt = hurtOf(bug);
      c.legs.forEach((l, i) => (l.alive = !bug.legs || bug.legs[i] !== false));
      let target = null;
      // a hungry bug heads for the nearest pellet it notices, and eats it when it gets there
      if (bug.hunger > 0 && S.pellets.length) {
        let pd = 1e9,
          pp = null;
        for (const p of S.pellets) {
          if (!(p.x > box.x0 && p.x < box.x1)) continue;
          const d = Math.hypot(p.x - c.x, p.y - c.y);
          if (d < pd) {
            pd = d;
            pp = p;
          }
        }
        if (pp && pd < awarenessOf(bug.genes, c.R) * 1.3) {
          target = { isGoal: true, x: pp.x, y: pp.y, r: 0 };
          const H0 = c.nodes[0];
          if (Math.hypot(H0.x - pp.x, H0.y - pp.y) < c.R * 0.8 + 3) eatPellet(c, pp);
        }
      }
      if (!target) {
        let near = null,
          nd = 1e9;
        for (const o of bodies)
          if (o !== c && inLove(o.bug.id) === inLove(bug.id)) {
            const d = Math.hypot(o.x - c.x, o.y - c.y);
            if (d < nd) {
              nd = d;
              near = o;
            }
          }
        // tank bugs react to each other the way they would in a fight (if they notice), they just can't hurt anyone here
        if (near && nd < awarenessOf(bug.genes, c.R)) target = near;
      }
      c.obs = obs;
      brain(c, DT, target, box, 0.5);
      const g = bug.genes,
        alive = c.legs.map((l) => l.alive);
      c.step(
        {
          W: box.x1,
          H: box.y1,
          x0: box.x0,
          y0: box.y0,
          obs,
          maxSpeed: D.config.speeds[g.speed] * 0.6 * hurtSpeedMul(g, c.hurt, 0) * legSpeed(g, alive),
          turn: 2.4,
        },
        c.intent,
      );
    }
    // tankmates nudge each other aside, gently (a bug held up in the tweezers is above them and nudges nobody)
    const ground = bodies.filter((c) => S.drag?.c !== c);
    for (let i = 0; i < ground.length; i++)
      for (let j = i + 1; j < ground.length; j++) {
        const a = ground[i],
          b = ground[j];
        const dx = b.x - a.x,
          dy = b.y - a.y,
          d = Math.hypot(dx, dy) || 1,
          min = (a.r + b.r) * 1.1;
        if (isFinite(d) && d < min) {
          const p = Math.min(0.25, ((min - d) / 2) * 0.2),
            nx = dx / d,
            ny = dy / d;
          a.moveBy(-nx * p, -ny * p);
          b.moveBy(nx * p, ny * p);
        }
      }
    // safety net: a bug whose position went bad is put back down somewhere in the tank, rather than vanishing
    for (const c of bodies)
      if (!isFinite(c.x) || !isFinite(c.y)) {
        S.tank.delete(c.bug.id);
        syncTank();
        console.warn("tank bug reset", c.bug.name);
      }
  }
  // pellets flying out of the grinder into the bowl
  for (const p of S.flying) {
    p.t += dt;
  }
  S.flying = S.flying.filter((p) => p.t < p.life);
  // the grinder
  if (S.grind) {
    S.grind.t += dt;
    if (S.grind.t >= 1.6) finishGrind();
  }
}

export function eatPellet(c, p) {
  S.pellets = S.pellets.filter((x) => x !== p);
  c.bug.hunger = 0;
  for (let i = 0; i < 5; i++)
    S.bubbles.push({ x: p.x + rnd(-4, 4), y: p.y + rnd(-4, 4), vy: -rnd(10, 25), r: rnd(1, 2.5), t: 0, life: 0.6 });
  writeSave();
  sfx("bubble");
  if (S.screen === "tank") renderTank();
}

// pellets heaped in a bowl: positions are fixed per pellet so the heap doesn't shimmer
export function drawPelletHeap(cx, cy, rx, ry, n) {
  const shown = Math.min(n, 120);
  for (let i = 0; i < shown; i++) {
    const layer = Math.floor(i / 24),
      k = i % 24,
      a = k * 2.399 + layer,
      rr = Math.sqrt((k + 0.5) / 24) * (1 - layer * 0.18);
    const x = cx + Math.cos(a) * rx * 0.8 * rr,
      y = cy - 4 - layer * 4 + Math.sin(a) * ry * 0.6 * rr;
    ctx.fillStyle = i % 3 ? "#8a5a2a" : "#9a6a36";
    ctx.strokeStyle = "#4a2e12";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(x, y, 5, 3.8, a, 0, 6.283);
    ctx.fill();
    ctx.stroke();
  }
}

export function drawTable() {
  const T = tableLayout();
  ctx.save();
  // the table top
  const gr = ctx.createLinearGradient(T.x0, 0, T.x1, 0);
  gr.addColorStop(0, "#6b4a2c");
  gr.addColorStop(1, "#5a3c22");
  ctx.fillStyle = gr;
  ctx.beginPath();
  ctx.roundRect(T.x0, T.top - 4, T.x1 - T.x0, T.bot - T.top + 8, 12);
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.18)";
  ctx.lineWidth = 1;
  for (let y = T.top + 20; y < T.bot; y += 26) {
    ctx.beginPath();
    ctx.moveTo(T.x0 + 8, y);
    ctx.bezierCurveTo(T.x0 + 60, y + 4, T.x1 - 60, y - 4, T.x1 - 8, y);
    ctx.stroke();
  }
  // the grinder: a hopper on top, a body with a crank, a spout over the bowl
  const H = T.hopper,
    spin = S.grind ? S.grind.t * 14 : 0,
    shake = S.grind ? Math.sin(S.grind.t * 60) * 1.2 : 0;
  ctx.save();
  ctx.translate(shake, 0);
  ctx.fillStyle = "#9aa3ab";
  ctx.strokeStyle = "#4a5056";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(H.x, H.y);
  ctx.lineTo(H.x + H.w, H.y);
  ctx.lineTo(H.x + H.w * 0.68, H.y + H.h);
  ctx.lineTo(H.x + H.w * 0.32, H.y + H.h);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#2a2e32";
  ctx.beginPath();
  ctx.ellipse(H.x + H.w / 2, H.y + 6, H.w / 2 - 6, 6, 0, 0, 6.283);
  ctx.fill();
  const by = H.y + H.h;
  ctx.fillStyle = "#b8c0c8";
  ctx.beginPath();
  ctx.roundRect(T.cx - 42, by, 84, 64, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.fillRect(T.cx - 36, by + 6, 10, 50);
  // the spout
  ctx.fillStyle = "#9aa3ab";
  ctx.beginPath();
  ctx.roundRect(T.cx + 30, by + 30, 30, 22, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#2a2e32";
  ctx.beginPath();
  ctx.ellipse(T.cx + 58, by + 41, 4, 8, 0, 0, 6.283);
  ctx.fill();
  // the crank
  ctx.save();
  ctx.translate(T.cx - 42, by + 32);
  ctx.rotate(spin);
  ctx.strokeStyle = "#4a5056";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-26, 0);
  ctx.stroke();
  ctx.fillStyle = "#c8402a";
  ctx.beginPath();
  ctx.arc(-26, 0, 6, 0, 6.283);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = "#4a5056";
  ctx.beginPath();
  ctx.arc(T.cx - 42, by + 32, 6, 0, 6.283);
  ctx.fill();
  ctx.restore();
  // a bug waiting in the hopper
  if (S.hopper) {
    const c = S.tank.get(S.hopper.id);
    if (c) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(H.x, H.y - 40, H.w, H.h + 40);
      ctx.clip();
      const sink = S.grind ? Math.min(1, S.grind.t / 1.2) * 60 : 0;
      ctx.translate(H.x + H.w / 2, H.y + 26 + sink);
      ctx.scale(0.8, 0.8);
      ctx.translate(-c.x, -c.y);
      c.draw(ctx, {});
      ctx.restore();
    }
  }
  // the bowl, heaped with one pellet per food
  const B = T.bowl;
  ctx.fillStyle = "#c9d6e0";
  ctx.strokeStyle = "#7d8a94";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(B.x, B.y, B.rx, B.ry, 0, 0, Math.PI);
  ctx.lineTo(B.x - B.rx, B.y);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#e4edf3";
  ctx.beginPath();
  ctx.ellipse(B.x, B.y, B.rx, B.ry * 0.55, 0, 0, 6.283);
  ctx.fill();
  ctx.stroke();
  const inBowl = save.food - (S.drag?.kind === "pellet" ? 1 : 0);
  drawPelletHeap(B.x, B.y, B.rx, B.ry, Math.max(0, inBowl));
  ctx.fillStyle = "#ffd66b";
  ctx.font = "bold 16px system-ui";
  ctx.textAlign = "center";
  ctx.fillText(`${Math.max(0, inBowl)} food`, B.x, B.y + B.ry + 26);
  // pellets on their way from the spout to the bowl
  for (const p of S.flying) {
    const u = Math.min(1, p.t / p.life),
      x = T.cx + 58 + (p.tx - T.cx - 58) * u,
      y = T.hopper.y + T.hopper.h + 41 + (p.ty - T.hopper.y - T.hopper.h - 41) * u - Math.sin(u * Math.PI) * 30;
    ctx.fillStyle = "#8a5a2a";
    ctx.beginPath();
    ctx.ellipse(x, y, 5, 3.8, p.t * 8, 0, 6.283);
    ctx.fill();
  }
  ctx.restore();
}

export function drawTank() {
  const sc = S.scene;
  if (!sc) return;
  ctx.save();
  const z = TANK_ZOOM;
  drawRim(ctx, sc.ox, sc.oy, sc.W * z, sc.H * z);
  ctx.beginPath();
  ctx.roundRect(sc.ox, sc.oy, sc.W * z, sc.H * z, 12);
  ctx.clip();
  ctx.translate(sc.ox, sc.oy);
  ctx.scale(z, z);
  ctx.drawImage(sc.bg, 0, 0, sc.W, sc.H);
  for (const o of sc.obs) drawStone(ctx, o);
  // the love tank: a pink-tinted chamber behind a glass wall, with the nest of eggs
  const L = loveBox();
  drawLoveTank(ctx, L.x0, LOVE_W, sc.H, S.t);
  ctx.fillStyle = "#ffd0e0";
  ctx.font = "bold 11px system-ui";
  ctx.textAlign = "center";
  ctx.fillText("♥ love tank ♥", L.x0 + LOVE_W / 2, 16);
  // shop items, where you placed them
  for (const it of itemSpots()) {
    const d = ITEMS[it.id];
    if (d) drawItem(ctx, d.draw, it.x, it.y, 22, S.t);
  }
  // eggs in the love tank's nest
  save.eggs.forEach((e, i) => {
    const x = L.x0 + 20 + (i % 3) * 26,
      y = sc.H - 24 - Math.floor(i / 3) * 28;
    ctx.fillStyle = `hsl(${e.hue},35%,85%)`;
    ctx.strokeStyle = `hsl(${e.hue},30%,45%)`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y + Math.sin(S.t * 3 + i) * 1.2, 9, 12, 0, 0, 6.283);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = `hsl(${e.hue},45%,60%)`;
    ctx.beginPath();
    ctx.arc(x - 3, y - 3, 2.5, 0, 6.283);
    ctx.arc(x + 3, y + 4, 2, 0, 6.283);
    ctx.fill();
  });
  // food pellets dropped in the tank
  for (const p of S.pellets) {
    ctx.fillStyle = "#8a5a2a";
    ctx.strokeStyle = "#4a2e12";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, 4.5, 3.5, p.a || 0, 0, 6.283);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "rgba(255,230,180,0.5)";
    ctx.beginPath();
    ctx.arc(p.x - 1.2, p.y - 1, 1.2, 0, 6.283);
    ctx.fill();
  }
  const list = [...S.tank.values()]
    .filter((c) => S.hopper?.id !== c.bug.id && S.drag?.c !== c)
    .sort((a, b) => a.y - b.y);
  for (const b of list) {
    b.draw(ctx, { team: S.focus === b.bug.id ? "me" : null, hurt: b.hurt });
    drawNameTag(ctx, b.bug.name, b.x, Math.min(sc.H - 12, b.y + b.r * 1.7 + 6), b.bug.hunger > 0, busyToday(b.bug));
    if (b.bug.hunger > 0) {
      // a hunger thought bubble with a little cricket in it; redder the longer it's gone unfed
      const bx = b.x + b.r * 1.2,
        by = b.y - b.r * 2.2 + Math.sin(S.t * 2 + b.x) * 2;
      ctx.fillStyle = b.bug.hunger >= 3 ? "#ffd0c4" : "#fff";
      ctx.strokeStyle = "rgba(0,0,0,.4)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(bx, by, 11, 0, 6.283);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(bx - 9, by + 11, 3, 0, 6.283);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#6b4a1c";
      ctx.beginPath();
      ctx.ellipse(bx, by, 6, 3, -0.3, 0, 6.283);
      ctx.fill();
      ctx.strokeStyle = "#6b4a1c";
      ctx.beginPath();
      ctx.moveTo(bx + 2, by);
      ctx.lineTo(bx + 7, by - 5);
      ctx.moveTo(bx - 2, by + 1);
      ctx.lineTo(bx - 6, by + 6);
      ctx.stroke();
    }
  }
  for (const p of S.bubbles) {
    ctx.strokeStyle = `rgba(255,255,255,${1 - p.t / p.life})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, 6.283);
    ctx.stroke();
  }
  ctx.restore();
  drawGlass(ctx, sc.ox, sc.oy, sc.W * z, sc.H * z);
  drawTable();
  // a held bug is drawn on top of everything, a little lifted, in tank scale
  if (S.drag?.kind === "bug") {
    const c = S.drag.c;
    ctx.save();
    ctx.translate(sc.ox, sc.oy);
    ctx.scale(z, z);
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.beginPath();
    ctx.ellipse(c.x + 8, c.y + 12, c.r * 1.4, c.r, 0, 0, 6.283);
    ctx.fill();
    c.draw(ctx, {});
    ctx.restore();
  }
  // a little card about the bug under the tweezers
  const hb = S.hover && !S.drag ? S.tank.get(S.hover) : null;
  if (hb && S.cursor) {
    const b = hb.bug,
      lines = [
        b.name,
        archetype(b.genes),
        b.juvenile
          ? `hatchling · grows in ${growNeed() - (b.growth || 0)} fed day(s)`
          : b.hunger > 0
            ? "hungry"
            : busyToday(b)
              ? "resting today"
              : "fed",
        recordOf(b),
      ].filter(Boolean);
    ctx.save();
    ctx.font = "13px system-ui";
    ctx.textAlign = "left";
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16,
      h = lines.length * 17 + 8,
      x = S.cursor.sx + 18,
      y = S.cursor.sy - h - 8;
    ctx.fillStyle = "rgba(20,28,18,0.92)";
    ctx.strokeStyle = "rgba(255,214,107,0.6)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();
    lines.forEach((l, i) => {
      ctx.fillStyle = i === 0 ? "#ffd66b" : "#cfe3dc";
      ctx.font = (i === 0 ? "bold " : "") + "13px system-ui";
      ctx.fillText(l, x + 8, y + 18 + i * 17);
    });
    ctx.restore();
  }
  // the tweezers (holding a pellet, if you took one from the bowl)
  if (S.cursor && S.screen === "tank") {
    const { sx: x, sy: y } = S.cursor;
    ctx.save();
    if (S.drag?.kind === "pellet") {
      ctx.fillStyle = "#8a5a2a";
      ctx.strokeStyle = "#4a2e12";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(x, y, 7, 5.5, 0.3, 0, 6.283);
      ctx.fill();
      ctx.stroke();
    }
    const open = S.drag ? 2 : 6;
    ctx.strokeStyle = "#b8bec6";
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(x + s * open, y);
      ctx.lineTo(x + 26 + s * (open + 5), y - 50);
      ctx.stroke();
    }
    ctx.strokeStyle = "rgba(255,255,255,0.6)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - open + 1, y - 3);
    ctx.lineTo(x + 25 - open - 4, y - 48);
    ctx.stroke();
    ctx.restore();
  }
}

// Scatter food: a pellet from the bowl just in front of every hungry bug you can afford.
export function feedAll() {
  const hungry = save.bugs.filter((b) => b.hunger > 0);
  let n = 0;
  for (const b of hungry) {
    if (save.food < 1) break;
    const c = S.tank.get(b.id);
    if (!c) continue;
    const h = c.heading(),
      H0 = c.nodes[0];
    save.food--;
    n++;
    S.pellets.push({ x: H0.x + Math.cos(h) * c.R * 2, y: H0.y + Math.sin(h) * c.R * 2, a: rnd(0, 3) });
  }
  writeSave();
  sfx("click");
  toast(
    n < hungry.length ? `Dropped ${n} pellets. The bowl's empty.` : `Dropped a pellet in front of each hungry bug.`,
    2,
  );
  renderTank();
}

// The grinder: a bug dropped in the hopper waits there until you confirm (or take it back out).
export function finishGrind() {
  const b = bugById(S.hopper?.id);
  S.grind = null;
  S.hopper = null;
  if (!b) return;
  const price = sellPrice(b);
  save.food += price;
  save.bugs = save.bugs.filter((x) => x.id !== b.id);
  save.love = (save.love || []).filter((id) => id !== b.id);
  if (S.focus === b.id) S.focus = null;
  writeSave();
  syncTank();
  sfx("coin");
  // the pellets tumble out of the spout into the bowl
  const T = tableLayout();
  for (let i = 0; i < Math.min(price, 30); i++)
    S.flying.push({ t: -i * 0.06, life: 0.55, tx: T.bowl.x + rnd(-40, 40), ty: T.bowl.y + rnd(-8, 6) });
  toast(`<b>${b.name}</b> came out as ${price} pellets.`, 2.5);
  log("ground", b.name, "for", price);
  renderTank();
}

// The love tank: two grown bugs that haven't bred today. Breeding lays an egg that hatches tomorrow, and uses both bugs up for the day.
export function breedLove() {
  const pair = (save.love || []).map(bugById).filter(Boolean);
  if (pair.length < 2) return;
  const [a, b] = pair;
  if (
    a.juvenile ||
    b.juvenile ||
    busyToday(a) ||
    busyToday(b) ||
    save.eggs.length >= eggCap() ||
    save.bugs.length + save.eggs.length >= capacity()
  )
    return;
  const egg = breed(a, b, tankBonus("mutate"));
  if (nurture(egg)) egg.mutated.push("nurture");
  egg.hatchDay = save.day + 1;
  save.eggs.push(egg);
  a.busyDay = b.busyDay = save.day;
  writeSave();
  sfx("bubble");
  for (let i = 0; i < 8; i++) {
    const L = loveBox();
    S.bubbles.push({
      x: rnd(L.x0 + 20, L.x1 - 20),
      y: rnd(60, S.scene.H - 60),
      vy: -rnd(15, 35),
      r: rnd(2, 4),
      t: 0,
      life: 1,
    });
  }
  toast(
    `<b>${a.name}</b> and <b>${b.name}</b> laid an egg${egg.mutated.length ? ". It looks a little different..." : "!"} It hatches tomorrow. They're worn out for today.`,
    3.5,
  );
  log("bred", a.name, b.name);
  renderTank();
}

export function toggleSel(id) {
  S.focus = S.focus === id ? null : id;
  sfx("click");
  renderTank();
}

export function showTank() {
  S.screen = "tank";
  S.fight = null;
  ensureStart();
  if (!save.bugs.length && !save.eggs.length) {
    const w = wildBug();
    save.bugs.push(w);
    writeSave();
    toast(`Your tank was empty, but a stray named <b>${w.name}</b> crawled in through the window.`, 4);
  }
  if (!S.scene) buildScene();
  syncTank();
  renderTank();
}

// The terrarium's controls, along the bottom.
export function renderTank() {
  ui.innerHTML = "";
  ui.appendChild(navBar("tank"));
  const bar = el("div", "tankbar");
  const pair = (save.love || []).map(bugById).filter(Boolean);
  const why =
    pair.length < 2
      ? "Put two bugs in the love tank"
      : pair.some((b) => b.juvenile)
        ? "Hatchlings are too young"
        : pair.some(busyToday)
          ? "They've bred today"
          : save.eggs.length >= eggCap()
            ? "The nest is full"
            : save.bugs.length + save.eggs.length >= capacity()
              ? "The tank is full"
              : "";
  bar.appendChild(btn(why || `♥ Breed ${pair[0].name} and ${pair[1].name}`, "small", breedLove, !!why));
  const hungry = save.bugs.filter((b) => b.hunger > 0);
  bar.appendChild(
    btn(
      hungry.length ? `Scatter food (${hungry.length})` : "Everyone's fed",
      "small alt",
      feedAll,
      !hungry.length || save.food < 1,
    ),
  );
  if (S.hopper && !S.grind) {
    const b = bugById(S.hopper.id);
    if (b) {
      bar.appendChild(
        btn(`Grind ${b.name} (+${sellPrice(b)} pellets)`, "small red", () => {
          S.grind = { t: 0 };
          sfx("slam", 0.2);
          renderTank();
        }),
      );
      bar.appendChild(
        btn("Take it back out", "small alt", () => {
          const c = S.tank.get(S.hopper.id);
          S.hopper = null;
          if (c) {
            const box = inLove(c.bug.id) ? loveBox() : mainBox();
            c.moveBy((box.x0 + box.x1) / 2 - c.x, box.y1 / 2 - c.y);
          }
          renderTank();
        }),
      );
    }
  }
  bar.appendChild(
    el(
      "span",
      "muted",
      `🐞 ${save.bugs.length}/${capacity()}   🥚 ${save.eggs.length}/${eggCap()}   ·   Drag bugs and decorations. Drag pellets from the bowl to feed. Drop a bug in the grinder to sell it.`,
    ),
  );
  bar.appendChild(el("span", "spacer"));
  bar.appendChild(
    btn(isMuted() ? "Sound off" : "Sound on", "alt small", () => {
      setMuted(!isMuted());
      renderTank();
    }),
  );
  bar.appendChild(
    btn(S.resetArm ? "Really start over?" : "New game", "red small", () => {
      if (!S.resetArm) {
        S.resetArm = true;
        renderTank();
        setTimeout(() => {
          if (S.resetArm) {
            S.resetArm = false;
            if (S.screen === "tank") renderTank();
          }
        }, 4000);
        return;
      }
      S.resetArm = false;
      resetSave();
      writeSave();
      S.sel = [];
      S.focus = null;
      S.foes = null;
      S.tank.clear();
      S.pellets = [];
      S.hopper = null;
      showTitle();
      toast("A fresh tank: three new starter bugs and 10 food.");
    }),
  );
  const cl = el("a", "muted link", "Credits");
  cl.addEventListener("click", showCredits);
  bar.appendChild(cl);
  ui.appendChild(bar);
}

export function notable(b) {
  const c = D.config,
    g = b.genes,
    base = baseGenes(),
    out = [];
  for (const k of c.numericGenes) if (g[k] !== base[k]) out.push(`${c.geneNames[k]}: ${c.levelNames[k][g[k]]}`);
  for (const s of c.slots) if (g[s] !== base[s]) out.push(T[g[s]].name);
  out.push(...describeParts(g.parts), ...describe(g.morph));
  return out.join(", ") || "nothing special";
}

export function showDetail(bug, wild = false) {
  const det = document.getElementById("detail");
  if (!det) return;
  const b = bug || bugById(S.focus) || bugById(S.sel[S.sel.length - 1]);
  if (!b) {
    det.innerHTML = `<div class="muted">Click a bug to see what it's made of.</div>`;
    return;
  }
  det.innerHTML = `<h2>${b.name} <span class="muted">${wild ? "wild bug" : `gen ${b.gen}`} · ${archetype(b.genes)}</span></h2>
    <div class="muted">${ancestryText(b.genes)}${isPure(b.genes) ? " · can't compete until bred" : ""}</div>
    ${b.parents?.length ? `<div class="muted">Child of ${b.parents.join(" & ")}</div>` : ""}
    ${!wild && b.fights ? `<div class="muted">${b.wins} wins in ${b.fights} fights</div>` : ""}
    ${statsHTML(b)}`;
}

// ---------------------------------------------------------------- title
export function showTitle() {
  S.screen = "title";
  ensureStart();
  buildScene();
  syncTank();
  ui.innerHTML = "";
  const o = el("div", "overlay title"),
    m = el("div", "modal");
  m.appendChild(el("h1", "", document.title));
  m.appendChild(
    btn(save.fights || save.day > 1 ? "Continue" : "Start", "big", () => {
      initAudio();
      showTank();
    }),
  );
  o.appendChild(m);
  ui.appendChild(o);
}
