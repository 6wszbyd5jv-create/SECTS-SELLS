// The terrarium floor: random maps, top-down physics, pathfinding and fights.
import { D } from "./data.js";
import { seeded, rnd, rint, weighted, clamp } from "./rng.js";
import { stats } from "./genome.js";
import { drawBlob } from "./drawblob.js";
import { sfx } from "./audio.js";

const TAU = Math.PI * 2;
const CELL = 20;

// ---------- geometry
function segPointDist(ax, ay, bx, by, px, py) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  const cx = ax + dx * t, cy = ay + dy * t;
  return { d: Math.hypot(px - cx, py - cy), cx, cy };
}
function segSegDist(a, b, c, d) {
  // approximate: min of endpoint-to-segment distances, 0 if they cross
  const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0))) return 0;
  return Math.min(
    segPointDist(c[0], c[1], d[0], d[1], a[0], a[1]).d, segPointDist(c[0], c[1], d[0], d[1], b[0], b[1]).d,
    segPointDist(a[0], a[1], b[0], b[1], c[0], c[1]).d, segPointDist(a[0], a[1], b[0], b[1], d[0], d[1]).d);
}
function obstDist(o, px, py) {
  if (o.kind === "circle") return Math.hypot(px - o.x, py - o.y) - o.r;
  return segPointDist(o.ax, o.ay, o.bx, o.by, px, py).d - o.r;
}
function segHitsObstacle(o, x1, y1, x2, y2, pad) {
  if (o.kind === "circle") return segPointDist(x1, y1, x2, y2, o.x, o.y).d < o.r + pad;
  return segSegDist([x1, y1], [x2, y2], [o.ax, o.ay], [o.bx, o.by]) < o.r + pad;
}

// ---------- maps
export function genMap(seed) {
  const c = D.config;
  const W = c.arenaW, H = c.arenaH;
  for (let attempt = 0; attempt < 30; attempt++) {
    const r = seeded(seed + attempt * 7919);
    const obs = [];
    const n = rint(6, 10, r);
    let tries = 0;
    while (obs.length < n && tries++ < 400) {
      const type = weighted(D.obstacles, (o) => o.weight, r);
      const rad = rnd(type.minR, type.maxR, r);
      const x = rnd(50, W - 50, r), y = rnd(c.enemyBottom - 110, c.deployTop + 110, r);
      const o = { type: type.id, kind: type.kind, color: type.color, x, y, r: rad };
      if (type.kind === "capsule") {
        const len = rnd(type.minLen, type.maxLen, r), a = rnd(0, Math.PI, r);
        o.ax = x - Math.cos(a) * len / 2; o.ay = y - Math.sin(a) * len / 2;
        o.bx = x + Math.cos(a) * len / 2; o.by = y + Math.sin(a) * len / 2;
        if (Math.min(o.ax, o.bx) < 30 || Math.max(o.ax, o.bx) > W - 30) continue;
      }
      // keep the very back rows of each side clear
      if (y - rad < c.enemyBottom - 150 || y + rad > c.deployTop + 150) continue;
      const span = o.kind === "capsule" ? Math.hypot(o.bx - o.ax, o.by - o.ay) / 2 + rad : rad;
      if (obs.some((p) => {
        const ps = p.kind === "capsule" ? Math.hypot(p.bx - p.ax, p.by - p.ay) / 2 + p.r : p.r;
        return Math.hypot(p.x - x, p.y - y) < ps + span + 38;
      })) continue;
      if (type.kind === "circle") {
        const k = type.id === "coral" ? 9 : 11;
        o.pts = [];
        for (let i = 0; i < k; i++) o.pts.push(rnd(0.82, 1.08, r));
        o.rot = rnd(0, TAU, r);
      }
      obs.push(o);
    }
    const map = { seed, W, H, obstacles: obs, deco: [] };
    buildNav(map);
    if (!reachable(map)) continue;
    const dr = seeded(seed ^ 0x9e3779b9);
    for (let i = 0; i < 70; i++) map.deco.push({ x: rnd(0, W, dr), y: rnd(0, H, dr), r: rnd(1.5, 5, dr), k: rint(0, 3, dr), a: rnd(0, TAU, dr) });
    for (let i = 0; i < 14; i++) {
      const side = i % 2;
      map.deco.push({ plant: true, x: side ? rnd(W - 22, W - 4, dr) : rnd(4, 22, dr), y: rnd(30, H - 30, dr), h: rnd(18, 40, dr), hue: rint(90, 140, dr), a: rnd(0, TAU, dr) });
    }
    map.bg = null;
    return map;
  }
  return { seed, W, H, obstacles: [], deco: [], ...buildNav({ W, H, obstacles: [] }) };
}

function buildNav(map) {
  map.gw = Math.ceil(map.W / CELL); map.gh = Math.ceil(map.H / CELL);
  map.block = new Uint8Array(map.gw * map.gh);
  for (let gy = 0; gy < map.gh; gy++) for (let gx = 0; gx < map.gw; gx++) {
    const px = gx * CELL + CELL / 2, py = gy * CELL + CELL / 2;
    let b = px < 8 || py < 8 || px > map.W - 8 || py > map.H - 8;
    for (const o of map.obstacles) if (obstDist(o, px, py) < 13) { b = true; break; }
    map.block[gy * map.gw + gx] = b ? 1 : 0;
  }
  return map;
}

function flow(map, tx, ty) {
  const { gw, gh, block } = map;
  const dist = new Float32Array(gw * gh).fill(1e9);
  const sx = clamp(Math.floor(tx / CELL), 0, gw - 1), sy = clamp(Math.floor(ty / CELL), 0, gh - 1);
  const q = [sy * gw + sx];
  let qh = 0;
  dist[sy * gw + sx] = 0;
  while (qh < q.length) {
    const i = q[qh++], x = i % gw, y = (i / gw) | 0, d = dist[i];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
      const j = ny * gw + nx;
      if (block[j]) continue;
      if (dx && dy && (block[y * gw + nx] || block[ny * gw + x])) continue;
      const nd = d + (dx && dy ? 1.414 : 1);
      if (nd < dist[j]) { dist[j] = nd; q.push(j); }
    }
  }
  return dist;
}

function reachable(map) {
  const c = D.config;
  const d = flow(map, map.W / 2, c.deployTop + 140);
  for (const x of [100, map.W / 2, map.W - 100]) {
    const i = Math.floor((c.enemyBottom - 140) / CELL) * map.gw + Math.floor(x / CELL);
    if (d[i] >= 1e9) return false;
  }
  return true;
}

export function mapBackground(map, scale) {
  const cv = document.createElement("canvas");
  cv.width = Math.ceil(map.W * scale); cv.height = Math.ceil(map.H * scale);
  const ctx = cv.getContext("2d");
  ctx.scale(scale, scale);
  const g = ctx.createLinearGradient(0, 0, 0, map.H);
  g.addColorStop(0, "#d9c79f"); g.addColorStop(1, "#cfb98c");
  ctx.fillStyle = g; ctx.fillRect(0, 0, map.W, map.H);
  const cols = ["rgba(120,100,70,0.25)", "rgba(255,250,235,0.35)", "rgba(150,130,95,0.3)", "rgba(90,80,60,0.2)"];
  for (const d of map.deco) {
    if (d.plant) continue;
    ctx.fillStyle = cols[d.k];
    ctx.beginPath(); ctx.ellipse(d.x, d.y, d.r, d.r * 0.7, d.a, 0, TAU); ctx.fill();
  }
  // sand ripples
  ctx.strokeStyle = "rgba(160,135,95,0.18)"; ctx.lineWidth = 2;
  const r = seeded(map.seed + 3);
  for (let i = 0; i < 26; i++) {
    const y = r() * map.H, x = r() * map.W, w = 40 + r() * 80;
    ctx.beginPath(); ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x, y - 6, x + w, y); ctx.stroke();
  }
  return cv;
}

export function drawObstacle(ctx, o) {
  if (o.kind === "circle") {
    ctx.save(); ctx.translate(o.x, o.y);
    ctx.fillStyle = "rgba(50,35,15,0.25)";
    ctx.beginPath(); ctx.ellipse(o.r * 0.15, o.r * 0.2, o.r * 1.05, o.r, 0, 0, TAU); ctx.fill();
    const k = o.pts ? o.pts.length : 0;
    const path = (s) => {
      ctx.beginPath();
      for (let i = 0; i <= k; i++) {
        const a = (i / k) * TAU + o.rot, rr = o.r * o.pts[i % k] * s;
        i ? ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
    };
    if (o.type === "coral") {
      ctx.fillStyle = o.color;
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU + o.rot;
        ctx.beginPath(); ctx.arc(Math.cos(a) * o.r * 0.55, Math.sin(a) * o.r * 0.55, o.r * 0.42, 0, TAU); ctx.fill();
      }
      ctx.fillStyle = "#f59a88";
      ctx.beginPath(); ctx.arc(0, 0, o.r * 0.5, 0, TAU); ctx.fill();
      ctx.fillStyle = "#ffd0c4";
      for (let i = 0; i < 9; i++) { const a = i * 2.4 + o.rot; ctx.beginPath(); ctx.arc(Math.cos(a) * o.r * 0.6, Math.sin(a) * o.r * 0.6, 2.2, 0, TAU); ctx.fill(); }
    } else {
      const gr = ctx.createRadialGradient(-o.r * 0.35, -o.r * 0.4, 2, 0, 0, o.r * 1.1);
      gr.addColorStop(0, "#b3aa9b"); gr.addColorStop(1, o.color);
      ctx.fillStyle = gr; path(1); ctx.fill();
      ctx.strokeStyle = "rgba(50,40,30,0.5)"; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = "rgba(110,150,80,0.35)";
      ctx.beginPath(); ctx.ellipse(o.r * 0.25, o.r * 0.3, o.r * 0.3, o.r * 0.18, 0.6, 0, TAU); ctx.fill();
    }
    ctx.restore();
  } else {
    const ang = Math.atan2(o.by - o.ay, o.bx - o.ax), len = Math.hypot(o.bx - o.ax, o.by - o.ay);
    ctx.save(); ctx.translate((o.ax + o.bx) / 2, (o.ay + o.by) / 2); ctx.rotate(ang);
    ctx.fillStyle = "rgba(50,35,15,0.25)";
    ctx.beginPath(); ctx.roundRect(-len / 2 - o.r + 4, -o.r + 5, len + o.r * 2, o.r * 2, o.r); ctx.fill();
    ctx.fillStyle = o.color;
    ctx.beginPath(); ctx.roundRect(-len / 2 - o.r, -o.r, len + o.r * 2, o.r * 2, o.r); ctx.fill();
    if (o.type === "log") {
      ctx.strokeStyle = "rgba(60,35,15,0.5)"; ctx.lineWidth = 2;
      for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(-len / 2 + 10, i * o.r * 0.3); ctx.lineTo(len / 2 - 10, i * o.r * 0.3 + 1); ctx.stroke(); }
      ctx.fillStyle = "#b88a58"; ctx.beginPath(); ctx.ellipse(len / 2 + o.r * 0.4, 0, o.r * 0.5, o.r * 0.9, 0, 0, TAU); ctx.fill();
    } else {
      ctx.strokeStyle = "rgba(150,120,80,0.6)"; ctx.lineWidth = 2;
      for (let i = -len / 2; i < len / 2; i += 10) { ctx.beginPath(); ctx.moveTo(i, -o.r); ctx.lineTo(i + 5, o.r); ctx.stroke(); }
    }
    ctx.restore();
  }
}

function drawPlants(ctx, map, t) {
  for (const d of map.deco) {
    if (!d.plant) continue;
    ctx.strokeStyle = `hsl(${d.hue},45%,32%)`; ctx.lineWidth = 3; ctx.lineCap = "round";
    for (let k = 0; k < 3; k++) {
      const sway = Math.sin(t * 1.3 + d.a + k) * 6;
      const dir = d.x < map.W / 2 ? 1 : -1;
      ctx.beginPath(); ctx.moveTo(d.x, d.y + k * 4);
      ctx.quadraticCurveTo(d.x + dir * d.h * 0.5, d.y + k * 4 - 6 + sway, d.x + dir * d.h + sway, d.y + k * 5 - 4);
      ctx.stroke();
    }
  }
}

// ---------- fighters
export function makeFighter(member, team, x, y) {
  const st = stats(member.g, member.items);
  return {
    member, g: member.g, st, team, x, y, vx: 0, vy: 0,
    hp: st.maxHp, cd: 0.4 + Math.random() * 0.5, lungeT: 0, lungeHit: false,
    target: null, retarget: 0, hopT: Math.random() * 0.6, poisonDps: 0, poisonT: 0,
    buff: 0, healT: D.config.healPulseSeconds * Math.random(), flash: 0,
    facing: team === "me" ? -Math.PI / 2 : Math.PI / 2, dead: false, deathAt: 0, thornT: 0, wob: Math.random() * 10,
    field: null, path: null, moving: 0,
  };
}

export class Fight {
  constructor(map, mine, foes) {
    this.map = map;
    this.f = [...mine, ...foes];
    this.t = 0;
    this.proj = [];
    this.parts = [];
    this.texts = [];
    this.fieldT = 0;
    this.over = false;
    this.winner = null;
    this.deaths = [];
    this.shake = 0;
  }

  alive(team) { return this.f.filter((c) => !c.dead && c.team === team); }

  los(a, b, pad) {
    for (const o of this.map.obstacles) if (segHitsObstacle(o, a.x, a.y, b.x, b.y, pad)) return false;
    return true;
  }

  damage(target, amount, src, kind = "hit") {
    if (target.dead || amount <= 0) return;
    target.hp -= amount;
    target.flash = 1;
    if (src) src.dealt = (src.dealt || 0) + amount;
    this.texts.push({ x: target.x + rnd(-6, 6), y: target.y - target.st.radius, v: Math.round(amount), t: 0, col: kind === "poison" ? "#b24ee0" : kind === "slam" ? "#ffb02e" : kind === "thorns" ? "#ddd" : "#fff" });
    if (target.hp <= 0) this.kill(target);
  }

  kill(c) {
    c.dead = true; c.hp = 0; c.deathAt = this.t;
    this.deaths.push(c);
    sfx("squelch");
    this.shake = Math.max(this.shake, 6);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * TAU, s = rnd(40, 200);
      this.parts.push({ x: c.x, y: c.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.4, 0.9), t: 0, r: rnd(2, 5), col: `hsl(${c.g.hue},55%,${rint(40, 70)}%)` });
    }
  }

  step(dt) {
    if (this.over) return;
    const c = D.config;
    this.t += dt;
    this.shake = Math.max(0, this.shake - dt * 30);

    this.fieldT -= dt;
    if (this.fieldT <= 0) {
      this.fieldT = 0.3;
      for (const f of this.f) f.field = f.dead ? null : flow(this.map, f.x, f.y);
    }

    // auras
    for (const f of this.f) f.buff = 0;
    for (const s of this.f) {
      if (s.dead || !s.st.buff) continue;
      for (const f of this.f) if (!f.dead && f.team === s.team && Math.hypot(f.x - s.x, f.y - s.y) < s.st.aura) f.buff = Math.max(f.buff, s.st.buff);
    }

    for (const f of this.f) {
      if (f.dead) continue;
      const st = f.st;
      f.flash = Math.max(0, f.flash - dt * 5);
      f.wob += dt;
      // status
      if (f.poisonT > 0) {
        f.poisonT -= dt;
        f.poisonAcc = (f.poisonAcc || 0) + f.poisonDps * dt;
        if (f.poisonAcc >= 1) { const d = Math.floor(f.poisonAcc); f.poisonAcc -= d; this.damage(f, d, f.poisonSrc, "poison"); if (f.dead) continue; }
      }
      if (st.regen > 0) f.hp = Math.min(st.maxHp, f.hp + st.regen * dt);
      if (st.heal > 0) {
        f.healT -= dt;
        if (f.healT <= 0) {
          f.healT = c.healPulseSeconds;
          let any = false;
          for (const a of this.f) if (!a.dead && a.team === f.team && Math.hypot(a.x - f.x, a.y - f.y) < st.aura + a.st.radius) {
            if (a.hp < a.st.maxHp) any = true;
            a.hp = Math.min(a.st.maxHp, a.hp + st.heal);
          }
          this.parts.push({ ring: true, x: f.x, y: f.y, r: st.aura, t: 0, life: 0.6, col: "120,255,160" });
          if (any) sfx("heal", 0.2);
        }
      }

      // targeting
      f.retarget -= dt;
      if (!f.target || f.target.dead || f.retarget <= 0) {
        f.retarget = 0.6;
        let best = null, bd = 1e9;
        for (const e of this.f) {
          if (e.dead || e.team === f.team) continue;
          let d = Math.hypot(e.x - f.x, e.y - f.y);
          if (e.field) { const gi = Math.floor(f.y / CELL) * this.map.gw + Math.floor(f.x / CELL); const fd = e.field[gi]; if (fd < 1e9) d = fd * CELL; }
          if (d < bd) { bd = d; best = e; }
        }
        f.target = best;
      }
      const tg = f.target;
      let dx = 0, dy = 0;
      if (tg) {
        const tx = tg.x - f.x, ty = tg.y - f.y;
        const dist = Math.hypot(tx, ty) || 1;
        const gap = dist - st.radius - tg.st.radius;
        const clear = this.los(f, tg, st.radius * 0.7);
        if (clear) { dx = tx / dist; dy = ty / dist; }
        else if (tg.field) {
          const gx = Math.floor(f.x / CELL), gy = Math.floor(f.y / CELL);
          let bd = 1e9, bx = 0, by = 0;
          for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
            const nx = gx + ox, ny = gy + oy;
            if (nx < 0 || ny < 0 || nx >= this.map.gw || ny >= this.map.gh) continue;
            const v = tg.field[ny * this.map.gw + nx];
            if (v < bd) { bd = v; bx = nx; by = ny; }
          }
          const cx = bx * CELL + CELL / 2 - f.x, cy = by * CELL + CELL / 2 - f.y;
          const cl = Math.hypot(cx, cy) || 1;
          dx = cx / cl; dy = cy / cl;
        }
        if (st.ranged) {
          if (gap < st.reach * 0.45 && clear) { dx = -tx / dist; dy = -ty / dist; }
          else if (gap < st.reach * 0.85 && clear) { dx *= 0.1; dy *= 0.1; }
        }
        // steer away from teammates a bit
        for (const a of this.f) {
          if (a === f || a.dead || a.team !== f.team) continue;
          const ax = f.x - a.x, ay = f.y - a.y, ad = Math.hypot(ax, ay);
          const want = st.radius + a.st.radius + 14;
          if (ad < want && ad > 0.01) { dx += (ax / ad) * 0.5 * (1 - ad / want); dy += (ay / ad) * 0.5 * (1 - ad / want); }
        }
        const fa = Math.atan2(ty, tx);
        let df = ((fa - f.facing + Math.PI * 3) % TAU) - Math.PI;
        f.facing += df * Math.min(1, dt * 8);

        // attack
        f.cd -= dt;
        if (f.cd <= 0 && clear) {
          if (st.ranged && gap <= st.reach) {
            f.cd = st.cooldown;
            const sp = c.projectileSpeed;
            const lead = dist / sp;
            const ax = tg.x + tg.vx * lead * 0.5 - f.x, ay = tg.y + tg.vy * lead * 0.5 - f.y, al = Math.hypot(ax, ay) || 1;
            this.proj.push({ x: f.x + (ax / al) * st.radius, y: f.y + (ay / al) * st.radius, vx: (ax / al) * sp, vy: (ay / al) * sp, src: f, life: 1.2 });
            f.vx -= (ax / al) * 30; f.vy -= (ay / al) * 30;
            f.lungeT = 0.15;
            sfx("spit");
          } else if (!st.ranged && gap <= st.reach + 6) {
            f.cd = st.cooldown;
            f.lungeT = 0.25; f.lungeHit = false;
            f.vx += (tx / dist) * c.lungeSpeed; f.vy += (ty / dist) * c.lungeSpeed;
          }
        }
        if (f.lungeT > 0 && !f.lungeHit && !st.ranged && gap <= st.reach + 3) {
          f.lungeHit = true;
          const dmg = Math.max(1, st.dmg * (1 + f.buff) - tg.st.armor);
          const ratio = clamp(st.mass / tg.st.mass, 0.35, 2.5);
          const kb = st.knock * ratio;
          tg.vx += (tx / dist) * kb; tg.vy += (ty / dist) * kb;
          f.vx -= (tx / dist) * 40; f.vy -= (ty / dist) * 40;
          this.damage(tg, dmg, f);
          if (st.poison > 0 && !tg.dead) { tg.poisonDps = Math.max(tg.poisonDps * (tg.poisonT > 0 ? 1 : 0), st.poison); tg.poisonT = c.poisonSeconds; tg.poisonSrc = f; }
          if (tg.st.thorns > 0) this.damage(f, tg.st.thorns, tg, "thorns");
          sfx(kb > 250 ? "bigHit" : "hit");
          if (kb > 250) this.shake = Math.max(this.shake, 4);
          for (let i = 0; i < 8; i++) {
            const a = Math.atan2(ty, tx) + rnd(-0.8, 0.8), s = rnd(60, 160);
            this.parts.push({ x: tg.x - (tx / dist) * tg.st.radius, y: tg.y - (ty / dist) * tg.st.radius, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.35, t: 0, r: rnd(1.5, 3), col: "#fff6d8" });
          }
        }
      }
      f.lungeT = Math.max(0, f.lungeT - dt);

      // movement
      const dl = Math.hypot(dx, dy);
      if (dl > 1) { dx /= dl; dy /= dl; }
      f.moving = Math.min(1, Math.hypot(f.vx, f.vy) / 60);
      if (st.hop > 0) {
        f.hopT -= dt;
        if (f.hopT <= 0 && dl > 0.3) {
          f.hopT = 1.0;
          f.vx += dx * st.hop; f.vy += dy * st.hop;
          sfx("hop", 0.15);
        }
      }
      f.vx += dx * st.speed * st.friction * dt;
      f.vy += dy * st.speed * st.friction * dt;
      const drag = Math.max(0, 1 - st.friction * dt);
      f.vx *= drag; f.vy *= drag;
      f.x += f.vx * dt; f.y += f.vy * dt;
      if (Math.hypot(f.vx, f.vy) > 25 && !tg) f.facing = Math.atan2(f.vy, f.vx);
    }

    this.collide();

    // projectiles
    for (const p of this.proj) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
      if (p.x < 0 || p.y < 0 || p.x > this.map.W || p.y > this.map.H) p.life = 0;
      for (const o of this.map.obstacles) if (obstDist(o, p.x, p.y) < 4) { p.life = 0; this.splat(p.x, p.y, "#b8f04a"); break; }
      if (p.life <= 0) continue;
      for (const e of this.f) {
        if (e.dead || e.team === p.src.team) continue;
        if (Math.hypot(e.x - p.x, e.y - p.y) < e.st.radius + 5) {
          const s = p.src.st;
          const dmg = Math.max(1, s.dmg * (1 + p.src.buff) - e.st.armor);
          const sp = Math.hypot(p.vx, p.vy) || 1;
          const kb = s.knock * clamp(1 / e.st.mass, 0.4, 2);
          e.vx += (p.vx / sp) * kb; e.vy += (p.vy / sp) * kb;
          this.damage(e, dmg, p.src);
          if (s.poison > 0 && !e.dead) { e.poisonDps = Math.max(e.poisonDps, s.poison); e.poisonT = c.poisonSeconds; e.poisonSrc = p.src; }
          sfx("hit");
          this.splat(p.x, p.y, "#b8f04a");
          p.life = 0; break;
        }
      }
    }
    this.proj = this.proj.filter((p) => p.life > 0);

    for (const p of this.parts) { p.t += dt; if (!p.ring) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.92; } }
    this.parts = this.parts.filter((p) => p.t < p.life);
    for (const tx of this.texts) { tx.t += dt; tx.y -= 30 * dt; }
    this.texts = this.texts.filter((tx) => tx.t < 0.9);

    const me = this.alive("me").length, foe = this.alive("foe").length;
    if (!me || !foe) { this.over = true; this.winner = me ? "me" : "foe"; this.reason = "knockout"; }
    else if (this.t >= c.fightSeconds) {
      const frac = (team) => this.f.filter((x) => x.team === team).reduce((s, x) => s + Math.max(0, x.hp) / x.st.maxHp, 0);
      this.over = true; this.winner = frac("me") > frac("foe") ? "me" : "foe"; this.reason = "time";
    }
  }

  splat(x, y, col) {
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * TAU, s = rnd(30, 90);
      this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.3, t: 0, r: 2, col });
    }
  }

  impact(f, speed) {
    const c = D.config;
    if (speed > c.slamSpeed) {
      const dmg = (speed - c.slamSpeed) * c.slamDamage * Math.sqrt(f.st.mass) - f.st.armor * 0.5;
      if (dmg >= 1) {
        this.damage(f, dmg, null, "slam");
        sfx("slam", 0.08);
        this.shake = Math.max(this.shake, 3);
      }
    }
  }

  collide() {
    const c = D.config, e = c.restitution;
    const L = this.f.filter((x) => !x.dead);
    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
        const a = L[i], b = L[j];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01;
        const min = a.st.radius + b.st.radius;
        if (d >= min) continue;
        const nx = dx / d, ny = dy / d, over = min - d;
        const ia = 1 / a.st.mass, ib = 1 / b.st.mass, it = ia + ib;
        a.x -= nx * over * (ia / it); a.y -= ny * over * (ia / it);
        b.x += nx * over * (ib / it); b.y += ny * over * (ib / it);
        const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rv < 0) {
          const jimp = (-(1 + e) * rv) / it;
          a.vx -= jimp * ia * nx; a.vy -= jimp * ia * ny;
          b.vx += jimp * ib * nx; b.vy += jimp * ib * ny;
          if (a.team !== b.team && -rv > 50 && iter === 0) {
            if (b.st.thorns > 0 && this.t - a.thornT > 0.5) { a.thornT = this.t; this.damage(a, b.st.thorns, b, "thorns"); }
            if (a.st.thorns > 0 && this.t - b.thornT > 0.5) { b.thornT = this.t; this.damage(b, a.st.thorns, a, "thorns"); }
          }
        }
      }
      for (const f of L) {
        if (f.dead) continue;
        const r = f.st.radius;
        for (const o of this.map.obstacles) {
          let nx, ny, d;
          if (o.kind === "circle") {
            const dx = f.x - o.x, dy = f.y - o.y; d = Math.hypot(dx, dy) || 0.01;
            if (d >= o.r + r) continue;
            nx = dx / d; ny = dy / d; d -= o.r;
          } else {
            const s = segPointDist(o.ax, o.ay, o.bx, o.by, f.x, f.y);
            if (s.d >= o.r + r) continue;
            const dd = s.d || 0.01;
            nx = (f.x - s.cx) / dd; ny = (f.y - s.cy) / dd; d = s.d - o.r;
          }
          const over = r - d;
          f.x += nx * over; f.y += ny * over;
          const vn = f.vx * nx + f.vy * ny;
          if (vn < 0) {
            if (iter === 0) this.impact(f, -vn);
            f.vx -= (1 + e) * vn * nx; f.vy -= (1 + e) * vn * ny;
          }
        }
        // glass walls
        const W = this.map.W, H = this.map.H;
        const wall = (cond, nx, ny, fix) => {
          if (!cond) return;
          fix();
          const vn = f.vx * nx + f.vy * ny;
          if (vn < 0) { if (iter === 0) this.impact(f, -vn); f.vx -= (1 + e) * vn * nx; f.vy -= (1 + e) * vn * ny; }
        };
        wall(f.x < r, 1, 0, () => (f.x = r));
        wall(f.x > W - r, -1, 0, () => (f.x = W - r));
        wall(f.y < r, 0, 1, () => (f.y = r));
        wall(f.y > H - r, 0, -1, () => (f.y = H - r));
      }
    }
  }
}

// ---------- drawing
export function arenaView(cw, ch, map, area) {
  // area: {x, y, w, h} in CSS pixels where the arena should fit
  const s = Math.min(area.w / map.W, area.h / map.H);
  return { s, ox: area.x + (area.w - map.W * s) / 2, oy: area.y + (area.h - map.H * s) / 2 };
}

export function drawArena(ctx, map, view, t, opts = {}) {
  const { s, ox, oy } = view;
  const dpr = opts.dpr || 1;
  if (!map.bg || map.bgScale !== s * dpr) { map.bg = mapBackground(map, s * dpr); map.bgScale = s * dpr; }
  ctx.save();
  const shake = opts.shake || 0;
  ctx.translate(ox + rnd(-shake, shake), oy + rnd(-shake, shake));
  // glass rim
  ctx.fillStyle = "rgba(200,235,255,0.25)";
  ctx.beginPath(); ctx.roundRect(-10, -10, map.W * s + 20, map.H * s + 20, 18); ctx.fill();
  ctx.strokeStyle = "rgba(230,250,255,0.7)"; ctx.lineWidth = 2; ctx.stroke();
  ctx.save();
  ctx.beginPath(); ctx.roundRect(0, 0, map.W * s, map.H * s, 10); ctx.clip();
  ctx.drawImage(map.bg, 0, 0, map.W * s, map.H * s);
  ctx.scale(s, s);
  if (opts.zones) {
    ctx.fillStyle = "rgba(70,170,255,0.13)"; ctx.fillRect(0, D.config.deployTop, map.W, map.H - D.config.deployTop);
    ctx.fillStyle = "rgba(255,80,70,0.1)"; ctx.fillRect(0, 0, map.W, D.config.enemyBottom);
    ctx.setLineDash([10, 8]); ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(70,170,255,0.6)"; ctx.beginPath(); ctx.moveTo(0, D.config.deployTop); ctx.lineTo(map.W, D.config.deployTop); ctx.stroke();
    ctx.strokeStyle = "rgba(255,80,70,0.5)"; ctx.beginPath(); ctx.moveTo(0, D.config.enemyBottom); ctx.lineTo(map.W, D.config.enemyBottom); ctx.stroke();
    ctx.setLineDash([]);
  }
  drawPlants(ctx, map, t);
  for (const o of map.obstacles) drawObstacle(ctx, o);
  const fight = opts.fight;
  const fighters = opts.fighters || (fight ? fight.f : []);
  // corpses
  for (const f of fighters) if (f.dead) {
    const k = Math.min(1, ((fight?.t ?? 0) - f.deathAt) * 2);
    ctx.fillStyle = `hsla(${f.g.hue},40%,40%,${0.45 * k})`;
    ctx.beginPath(); ctx.ellipse(f.x, f.y, f.st.radius * 1.3, f.st.radius, f.facing, 0, TAU); ctx.fill();
  }
  if (fight) for (const p of fight.parts) if (p.ring) {
    ctx.strokeStyle = `rgba(${p.col},${0.5 * (1 - p.t / p.life)})`; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.3 + 0.7 * p.t / p.life), 0, TAU); ctx.stroke();
  }
  for (const f of fighters) {
    if (f.dead) continue;
    if (f.buff > 0) { ctx.fillStyle = "rgba(255,110,190,0.18)"; ctx.beginPath(); ctx.arc(f.x, f.y, f.st.radius * 1.6, 0, TAU); ctx.fill(); }
    if (f.poisonT > 0) { ctx.fillStyle = "rgba(170,70,220,0.25)"; ctx.beginPath(); ctx.arc(f.x, f.y, f.st.radius * 1.25, 0, TAU); ctx.fill(); }
    drawBlob(ctx, f.g, { x: f.x, y: f.y, t: f.wob + t * 0.2, facing: f.facing, flash: f.flash, team: f.team, lunge: f.lungeT > 0 ? Math.min(1, f.lungeT / 0.12) : 0, moving: Math.max(0.15, f.moving), alpha: opts.ghost === f ? 0.6 : 1 });
  }
  if (fight) {
    for (const p of fight.proj) {
      ctx.fillStyle = "#b8f04a"; ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, TAU); ctx.fill();
      ctx.fillStyle = "rgba(184,240,74,0.3)"; ctx.beginPath(); ctx.arc(p.x - p.vx * 0.02, p.y - p.vy * 0.02, 4, 0, TAU); ctx.fill();
    }
    for (const p of fight.parts) if (!p.ring) {
      ctx.globalAlpha = 1 - p.t / p.life; ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // health bars
  for (const f of fighters) {
    if (f.dead) continue;
    const w = Math.max(28, f.st.radius * 2), y = f.y - f.st.radius - 16;
    ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.fillRect(f.x - w / 2 - 1, y - 1, w + 2, 7);
    ctx.fillStyle = f.team === "me" ? "#4fb3ff" : "#ff5a4e";
    ctx.fillRect(f.x - w / 2, y, w * clamp(f.hp / f.st.maxHp, 0, 1), 5);
  }
  if (fight) {
    ctx.font = "bold 15px system-ui, sans-serif"; ctx.textAlign = "center";
    for (const tx of fight.texts) {
      ctx.globalAlpha = 1 - tx.t / 0.9;
      ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,0.6)"; ctx.strokeText(tx.v, tx.x, tx.y);
      ctx.fillStyle = tx.col; ctx.fillText(tx.v, tx.x, tx.y);
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  // glass shine
  const gl = ctx.createLinearGradient(0, 0, map.W * s, map.H * s);
  gl.addColorStop(0, "rgba(255,255,255,0.10)"); gl.addColorStop(0.3, "rgba(255,255,255,0)"); gl.addColorStop(0.7, "rgba(255,255,255,0)"); gl.addColorStop(1, "rgba(255,255,255,0.06)");
  ctx.fillStyle = gl; ctx.fillRect(0, 0, map.W * s, map.H * s);
  ctx.restore();
}

export function screenToWorld(view, x, y) {
  return { x: (x - view.ox) / view.s, y: (y - view.oy) / view.s };
}
