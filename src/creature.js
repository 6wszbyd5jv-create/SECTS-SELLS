// A bug's physical body: a chain of segments that bends, legs that plant and push,
// and weapons that wobble on springs. Fights, the tank and portraits all use this.

import { clamp, rnd } from "./rng.js";
import { now } from "./shared.js";

const TAU = Math.PI * 2;
const angDiff = (a, b) => ((a - b + Math.PI * 3) % TAU) - Math.PI;
export const DT = 1 / 120;

export class Creature {
  constructor(bug, x, y, facing, R, opts = {}) {
    this.bug = bug;
    this.g = bug.genes;
    this.m = bug.genes.morph;
    this.R = R;
    const m = this.m;
    // segments: head, thorax, then the abdomen segments (tapering a little toward the tail)
    const segs = [
      { kind: "head", l: m.headL, w: m.headW },
      { kind: "thorax", l: m.thoraxL, w: m.thoraxW },
    ];
    for (let i = 0; i < m.abdN; i++) {
      const taper = m.abdN > 1 ? 1 - 0.38 * (i / (m.abdN - 1)) ** 1.3 : 1;
      segs.push({ kind: "abdomen", l: m.abdL / m.abdN, w: m.abdW * taper });
    }
    const flex = clamp(0.04 + 0.03 * (segs.length - 3), 0.04, 0.14); // more segments bend a little more (but never curl up)
    const fx = Math.cos(facing),
      fy = Math.sin(facing);
    let back = -segs[1].l / 2; // running distance behind the thorax centre, in radii
    this.nodes = segs.map((s, i) => {
      let off;
      // a tiny, narrow head sits tucked into the front of the thorax instead of out in front of it
      if (i === 0)
        off = segs[0].l < 0.25 && segs[0].w < segs[1].w * 0.5 ? segs[1].l * 0.42 : (segs[0].l + segs[1].l) / 2;
      else if (i === 1) off = 0;
      else {
        off = back - s.l / 2;
        back -= s.l;
      }
      off *= R;
      const nx = x + fx * off,
        ny = y + fy * off;
      return { ...s, x: nx, y: ny, px: nx, py: ny, mass: Math.max(0.05, s.l * s.w), flex };
    });
    const totalMass = this.nodes.reduce((s, n) => s + n.mass, 0);
    for (const n of this.nodes) n.mass /= totalMass;
    this.links = [];
    // a narrow waist (ants, wasps, spiders) leaves a gap between the thorax and the abdomen, bridged by a thin stalk
    const waist = bug.genes.look?.waist || 0;
    for (let i = 0; i + 1 < this.nodes.length; i++)
      this.links.push({ a: i, b: i + 1, len: ((segs[i].l + segs[i + 1].l) / 2 + (i === 1 ? waist * 0.22 : 0)) * R });
    // long many-segmented bodies (centipedes, caterpillars) move like a snake: the head leads, the body follows its path
    this.serpent = m.abdN >= 5;
    this.bends = [];
    // how far the body can bend: long thin segments flex, short wide ones barely can (or they'd fold into each other)
    for (let i = 0; i + 2 < this.nodes.length; i++) {
      const s0 = segs[i],
        s1 = segs[i + 1],
        s2 = segs[i + 2];
      const slim = clamp((s0.l + s1.l + s2.l) / (s0.w + s1.w + s2.w), 0.1, 1);
      const f = this.serpent ? (i === 0 ? 0.06 : 0.1) : (i === 0 ? 0.04 : flex) * slim;
      this.bends.push({ a: i, b: i + 2, min: (this.links[i].len + this.links[i + 1].len) * (1 - f) });
    }
    // legs
    const alive = bug.legs && bug.legs.length === m.legs.length ? bug.legs : m.legs.map(() => true);
    this.legs = m.legs.map((L, i) => ({
      ...L,
      i,
      alive: opts.allLegs ? true : alive[i],
      fx: 0,
      fy: 0,
      planted: true,
      t: 0,
      sx: 0,
      sy: 0,
      tx: 0,
      ty: 0,
      pair: Math.floor(i / 2),
    }));
    // the hindmost pair (furthest back on the body) is the jumping and kicking pair: the Hind legs gene makes it longer and thicker
    const rear = this.legs.reduce(
      (m, l) => (l.node > m.node || (l.node === m.node && l.at < m.at) ? l : m),
      this.legs[0],
    );
    const hk = (bug.genes.hind || 1) - 1;
    for (const l of this.legs)
      if (rear && l.node === rear.node && Math.abs(l.at - rear.at) < 1e-6) {
        l.hind = true;
        l.upper *= 1 + 0.2 * hk;
        l.lower *= 1 + 0.3 * hk;
        l.thick *= 1 + 0.4 * hk;
        if (bug.genes.parts?.hindLegs === "jumper" || bug.genes.parts?.hindLegs === "kicker") {
          l.fold = true;
          l.upper *= 1.15;
          l.lower *= 1.25;
          l.thick *= 1.3;
        }
      }
    // legs fan out like a real insect's: the front pair reaches forward, the middle out to the side, the hind pair back
    // (many-legged bodies fan only a little: their legs mostly stick straight out)
    {
      const keys = [...new Set(this.legs.map((l) => l.node * 100 - l.at))].sort((a, b) => b - a); // rear first
      const n = keys.length,
        k = n > 4 ? 0.25 : 0.7;
      for (const l of this.legs) {
        const r = keys.indexOf(l.node * 100 - l.at);
        l.fan = n > 1 ? ((r / (n - 1)) * 2 - 1) * k : 0;
        l.grp = (r + (l.side > 0 ? 1 : 0)) % 2;
      }
      // up to four pairs walk in a tripod gait: two alternating sets of legs; longer bodies ripple leg by leg
      this.tripod = n <= 4;
    }
    this.lostSpikes = new Set(); // spikes break off after they pierce something
    this.leapT = 0;
    this.pendingLeap = null; // a leap that is crouching, about to launch
    this.windT = 0;
    this.legs.forEach((l) => {
      const h = this.legHome(l, 0, 0);
      l.fx = h.x;
      l.fy = h.y;
    });
    // armor shells still intact, per segment (thorax first)
    this.armor = (
      bug.armor && bug.armor.length === bug.genes.parts.segs.length
        ? bug.armor
        : bug.genes.parts.segs.map((x) => x.feat === "armor")
    ).slice();
    // weapon and armor springs
    this.wTh = 0;
    this.wOm = 0;
    this.sTh = 0;
    this.sOm = 0;
    this.lastHead = this.heading();
    this.ext = 0; // mantis reach-out
    this.flipped = false;
  }

  heading() {
    const h = this.nodes[0],
      t = this.nodes[1];
    return Math.atan2(h.y - t.y, h.x - t.x);
  }
  get x() {
    return this.nodes[1].x;
  }
  get y() {
    return this.nodes[1].y;
  }
  vel() {
    const n = this.nodes[1];
    return { x: (n.x - n.px) / DT, y: (n.y - n.py) / DT };
  }

  // direction along the body at node i (toward the head)
  nodeDir(i) {
    const N = this.nodes,
      a = N[Math.max(0, i - 1)],
      b = N[Math.min(N.length - 1, i + 1)];
    const dx = a.x - b.x,
      dy = a.y - b.y,
      d = Math.hypot(dx, dy) || 1;
    return { x: dx / d, y: dy / d };
  }
  legAttach(l) {
    const n = this.nodes[l.node],
      d = this.nodeDir(l.node),
      R = this.R;
    const px = -d.y,
      py = d.x; // right-hand side
    const along = l.at * n.l * R,
      side = l.side * n.w * R * 0.42;
    return { x: n.x + d.x * along + px * side, y: n.y + d.y * along + py * side, dx: d.x, dy: d.y };
  }
  legReach(l) {
    return (l.upper + l.lower) * this.R;
  }
  legHome(l, vx, vy) {
    // a curled-up bug tucks its feet in close
    if (l.fold) {
      // jumping legs rest folded along the body, the foot back by the abdomen
      const a0 = this.legAttach(l),
        r0 = this.legReach(l),
        qx = -a0.dy * l.side,
        qy = a0.dx * l.side;
      return { x: a0.x - a0.dx * r0 * 0.28 + qx * r0 * 0.12, y: a0.y - a0.dy * r0 * 0.28 + qy * r0 * 0.12 };
    }
    const a = this.legAttach(l),
      reach = this.legReach(l) * (this.curled ? 0.32 : 0.72);
    const px = -a.dy * l.side,
      py = a.dx * l.side;
    const sp = clamp(l.splay + (l.fan || 0), -1.0, 1.1);
    return {
      x: a.x + (px * Math.cos(sp) + a.dx * Math.sin(sp)) * reach + vx * 0.07,
      y: a.y + (py * Math.cos(sp) + a.dy * Math.sin(sp)) * reach + vy * 0.07,
    };
  }

  // A leap: the bug crouches for a moment (jumping legs tuck in), then the legs kick out and the body launches.
  leap(vx, vy, airTime) {
    if (this.pendingLeap || this.leapT > 0) return;
    this.pendingLeap = { vx, vy, airTime };
    this.windT = 0.09;
  }

  impulse(vx, vy) {
    for (const n of this.nodes) {
      n.px -= vx * DT;
      n.py -= vy * DT;
    }
  }
  moveBy(dx, dy) {
    for (const n of this.nodes) {
      n.x += dx;
      n.y += dy;
      n.px += dx;
      n.py += dy;
    }
    for (const l of this.legs) {
      l.fx += dx;
      l.fy += dy;
      l.pfx = undefined; // the foot was carried along, not stepping
    }
  }

  // One physics step. intent: { ang, thr } from the bug's brain; env: { maxSpeed, turn, stunned, held, W, H, obs }
  step(env, intent) {
    const N = this.nodes,
      R = this.R;
    if (this.pendingLeap) {
      this.windT -= DT;
      if (this.windT <= 0) {
        const p = this.pendingLeap;
        this.pendingLeap = null;
        this.impulse(p.vx, p.vy);
        this.leapT = p.airTime;
      }
    }
    const alive = this.legs.filter((l) => l.alive);
    const planted = alive.filter((l) => l.planted);
    // mid-leap the bug is in the air: no feet on the sand, so nothing slows it or steers it until it lands
    const grip =
      this.leapT > 0 ? 0.02 : this.flipped ? 0.15 : alive.length ? planted.length / Math.max(alive.length, 1) : 0;
    const v = this.vel();
    // ground drag: a bug with feet down grips the sand
    const drag = Math.exp(-(1.5 + 7 * grip) * DT);
    for (const n of N) {
      const vx = (n.x - n.px) * drag,
        vy = (n.y - n.py) * drag;
      n.px = n.x;
      n.py = n.y;
      n.x += vx;
      n.y += vy;
    }
    const canWalk = !this.flipped && !env.stunned && !env.held && alive.length > 0;
    if (canWalk && intent && this.serpent) {
      // the head swings and pulls; each segment behind gets only a little push, so the body trails the head's path
      const h = this.heading();
      this.wig = (this.wig || 0) + DT * 8;
      const err = angDiff(intent.ang, h) + Math.sin(this.wig) * 0.45 * intent.thr;
      const H0 = N[0],
        T0 = N[1],
        da = clamp(err * 4, -Math.min(env.turn, 4), Math.min(env.turn, 4)) * DT * Math.max(0.3, grip);
      const dx = H0.x - T0.x,
        dy = H0.y - T0.y,
        cs = Math.cos(da),
        sn = Math.sin(da);
      H0.x = T0.x + dx * cs - dy * sn;
      H0.y = T0.y + dx * sn + dy * cs;
      const want = env.maxSpeed * intent.thr * (0.4 + 0.6 * Math.max(0, Math.cos(angDiff(intent.ang, h))));
      const k = 9 * grip * DT * DT * (env.force || 1);
      N.forEach((n, i) => {
        const d = this.nodeDir(i),
          nv = { x: (n.x - n.px) / DT, y: (n.y - n.py) / DT };
        const w = i === 0 ? 1.8 : i === 1 ? 1.1 : 0.35;
        n.x += (d.x * want - nv.x) * k * w;
        n.y += (d.y * want - nv.y) * k * w;
      });
    } else if (canWalk && intent) {
      const h = this.heading();
      // legs on one side lost or stunted: the bug veers toward its weak side
      let left = 0,
        right = 0;
      for (const l of alive) l.side < 0 ? (left += l.upper + l.lower) : (right += l.upper + l.lower);
      const bias = (right - left) / Math.max(0.5, right + left);
      let err = angDiff(intent.ang, h) + bias * 0.35;
      // turn toward the aim at no more than the bug's top turning speed (env.turn, radians a second)
      const omega = angDiff(h, this.lastHead) / DT;
      const wantTurn = clamp(err * 3, -env.turn, env.turn);
      this.rotate((wantTurn - omega) * Math.min(1, 8 * DT) * grip * DT);
      // walk mostly the way it faces: legs push it forward, a little sideways at most
      const facingFit = Math.max(0, Math.cos(err));
      const want = env.maxSpeed * intent.thr * (0.3 + 0.7 * facingFit);
      const dvx = Math.cos(h) * want - v.x,
        dvy = Math.sin(h) * want - v.y;
      const k = 9 * grip * DT * DT * (env.force || 1);
      for (const n of N) {
        n.x += dvx * k;
        n.y += dvy * k;
      }
      N[0].x += dvx * k * 0.6;
      N[0].y += dvy * k * 0.6;
    }
    // nothing spins faster than a bug plausibly can, however hard it's knocked
    {
      const omega = angDiff(this.heading(), this.lastHead) / DT,
        cap = 5;
      if (Math.abs(omega) > cap) this.rotate(-(omega - Math.sign(omega) * cap) * DT * 0.6);
    }
    // keep the body in one piece: segment lengths, then limit how far it bends
    for (let it = 0; it < 4; it++) {
      for (const L of this.links) this.solve(N[L.a], N[L.b], L.len, L.len);
      for (const B of this.bends) this.solve(N[B.a], N[B.b], B.min, Infinity);
    }
    // the walls and stones
    this.collideWorld(env);
    // weapon and shell wobble like they're strapped on loosely
    const h = this.heading(),
      dh = angDiff(h, this.lastHead);
    this.lastHead = h;
    const sp = Math.hypot(v.x, v.y);
    this.wOm += (-160 * this.wTh - 7 * this.wOm) * DT - dh * 55 + rnd(-1, 1) * sp * 0.04;
    this.wTh = clamp(this.wTh + this.wOm * DT, -0.9, 0.9);
    this.sOm += (-90 * this.sTh - 6 * this.sOm) * DT - dh * 30 + rnd(-1, 1) * sp * 0.02;
    this.sTh = clamp(this.sTh + this.sOm * DT, -0.35, 0.35);
    this.leapT = Math.max(0, this.leapT - DT);
    this.stepLegs(v, canWalk);
  }

  // Turn the whole body about its middle by a small angle (this changes how fast it spins).
  rotate(da) {
    if (!da) return;
    // pivot about the body's centre of mass, so a big head or abdomen swings naturally
    let mx = 0,
      my = 0;
    for (const n of this.nodes) {
      mx += n.x * n.mass;
      my += n.y * n.mass;
    }
    const c = { x: mx, y: my },
      cs = Math.cos(da),
      sn = Math.sin(da);
    for (const n of this.nodes) {
      const dx = n.x - c.x,
        dy = n.y - c.y;
      n.x = c.x + dx * cs - dy * sn;
      n.y = c.y + dx * sn + dy * cs;
    }
  }

  solve(a, b, min, max) {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      d = Math.hypot(dx, dy) || 0.001;
    let target = d < min ? min : d > max ? max : d;
    if (target === d) return;
    const diff = (d - target) / d,
      wa = b.mass / (a.mass + b.mass),
      wb = a.mass / (a.mass + b.mass);
    a.x += dx * diff * wa;
    a.y += dy * diff * wa;
    b.x -= dx * diff * wb;
    b.y -= dy * diff * wb;
  }

  collideWorld(env) {
    for (const p of this.parts(true)) {
      const n = this.nodes[p.node];
      let px = p.x,
        py = p.y;
      const push = (nx, ny, dep) => {
        n.x += nx * dep;
        n.y += ny * dep;
        this.hitWall = true;
      };
      const left = env.x0 ?? 0; // the tank's love chamber has its own walls
      if (px < left + p.r) push(1, 0, left + p.r - px);
      if (px > env.W - p.r) push(-1, 0, px - (env.W - p.r));
      const top = env.y0 ?? 0,
        bot = env.y1 ?? env.H; // a race lane is its own little wall
      if (py < top + p.r) push(0, 1, top + p.r - py);
      if (py > bot - p.r) push(0, -1, py - (bot - p.r));
      for (const o of env.obs || []) {
        const dx = px - o.x,
          dy = py - o.y,
          d = Math.hypot(dx, dy) || 0.01;
        if (d < o.r + p.r) push(dx / d, dy / d, o.r + p.r - d);
      }
    }
  }

  // Feet step in an orderly rhythm: a leg lifts only while its neighbours stay down.
  stepLegs(v, canWalk) {
    const legs = this.legs,
      R = this.R;
    for (const l of legs) {
      if (!l.alive) continue;
      const a = this.legAttach(l),
        reach = this.legReach(l);
      if (this.flipped) {
        // on its back: legs kick at the air
        const k = Math.sin(now() / 70 + l.i * 1.7);
        const px = -a.dy * l.side,
          py = a.dx * l.side;
        l.fx = a.x + (px * 0.6 + a.dx * k * 0.5) * reach * 0.7;
        l.fy = a.y + (py * 0.6 + a.dy * k * 0.5) * reach * 0.7;
        l.planted = true;
        continue;
      }
      if (l.fold && l.kickT > 0) {
        // a kicking leg shoots out at its target, then folds back
        l.kickT -= DT;
        const dx = l.kx - a.x,
          dy = l.ky - a.y,
          d = Math.hypot(dx, dy) || 1,
          r2 = Math.min(d, reach * 0.98);
        l.fx = a.x + (dx / d) * r2;
        l.fy = a.y + (dy / d) * r2;
        l.planted = true;
        continue;
      }
      if (l.fold) {
        // jumping legs ride folded along the body (knee up, foot by the abdomen) and kick straight back during a jump
        // l.ext goes smoothly: -0.3 crouched, 0 folded, 1 kicked out straight back
        const target = this.pendingLeap ? -0.3 : this.leapT > 0 ? 1 : 0;
        l.ext = l.ext || 0;
        const rate = target > l.ext ? 15 : target < 0 ? 12 : 5; // kicks out fast, folds back slowly
        l.ext += clamp(target - l.ext, -rate * DT, rate * DT);
        const px = -a.dy * l.side,
          py = a.dx * l.side;
        const hm = this.legHome(l, 0, 0);
        const ex = a.x - a.dx * reach * 0.95 + px * reach * 0.12,
          ey = a.y - a.dy * reach * 0.95 + py * reach * 0.12;
        l.fx = hm.x + (ex - hm.x) * l.ext;
        l.fy = hm.y + (ey - hm.y) * l.ext;
        l.planted = true;
        continue;
      }
      if (!l.planted) {
        l.t += DT / l.dur;
        const home = this.legHome(l, v.x, v.y);
        l.tx += (home.x - l.tx) * 0.2;
        l.ty += (home.y - l.ty) * 0.2;
        const t = Math.min(1, l.t);
        l.fx = l.sx + (l.tx - l.sx) * t;
        l.fy = l.sy + (l.ty - l.sy) * t;
        if (l.t >= 1) l.planted = true;
        continue;
      }
      const home = this.legHome(l, v.x, v.y);
      const off = Math.hypot(l.fx - home.x, l.fy - home.y);
      const stretch = Math.hypot(l.fx - a.x, l.fy - a.y);
      const need = off > reach * 0.38 || stretch > reach * 0.98;
      if (!need) continue;
      // wait while the leg ahead or behind on this side, or the opposite leg, is in the air
      const busy = this.tripod
        ? legs.some((o) => o.alive && !o.planted && o.grp !== l.grp)
        : legs.some(
            (o) =>
              o !== l &&
              o.alive &&
              !o.planted &&
              ((o.side === l.side && Math.abs(o.pair - l.pair) === 1) || o.pair === l.pair),
          );
      if (busy && stretch < reach * 1.05) continue;
      l.planted = false;
      l.t = 0;
      l.sx = l.fx;
      l.sy = l.fy;
      l.dur = clamp(0.06 + (reach / R) * 0.035, 0.07, 0.2);
      l.tx = home.x + (home.x - l.fx) * 0.25;
      l.ty = home.y + (home.y - l.fy) * 0.25;
    }
    this.limitFeet();
  }

  // No foot may be farther from its hip than the leg is long, and none may move more than a third of a leg
  // in one step. Without this a knock, a flip or a fast body left feet stretched across the screen.
  limitFeet() {
    for (const l of this.legs) {
      if (!l.alive) continue;
      const a = this.legAttach(l),
        reach = this.legReach(l);
      if (l.pfx !== undefined) {
        const sx = l.fx - l.pfx,
          sy = l.fy - l.pfy,
          sd = Math.hypot(sx, sy),
          lim = reach * 0.33;
        if (sd > lim) {
          l.fx = l.pfx + (sx / sd) * lim;
          l.fy = l.pfy + (sy / sd) * lim;
        }
      }
      const dx = l.fx - a.x,
        dy = l.fy - a.y,
        d = Math.hypot(dx, dy);
      if (d > reach) {
        l.fx = a.x + (dx / d) * reach;
        l.fy = a.y + (dy / d) * reach;
      }
      l.pfx = l.fx;
      l.pfy = l.fy;
    }
  }

  // Circles for collisions and hits. bodyOnly: just the body (for pushing things around).
  parts(bodyOnly = false) {
    const out = [],
      N = this.nodes,
      R = this.R;
    N.forEach((n, i) => {
      const d = this.nodeDir(i),
        rad = Math.max(2, n.w * R * 0.5),
        len = n.l * R;
      const k = Math.max(1, Math.round(len / (rad * 1.6)));
      for (let j = 0; j < k; j++) {
        const t = k === 1 ? 0 : (j / (k - 1) - 0.5) * (len - rad * 1.2);
        out.push({
          x: n.x + d.x * t,
          y: n.y + d.y * t,
          r: rad * (k > 1 ? 0.95 : 1),
          kind: n.kind,
          node: i,
          seg: i - 1,
        });
      }
    });
    if (bodyOnly) return out;
    for (const l of this.legs) {
      if (!l.alive) continue;
      const a = this.legAttach(l),
        kx = (a.x + l.fx) / 2,
        ky = (a.y + l.fy) / 2;
      const r = Math.max(2.5, l.thick * R * 2.2);
      out.push(
        { x: kx, y: ky, r, kind: "leg", leg: l.i, node: l.node },
        { x: l.fx, y: l.fy, r: r * 0.9, kind: "leg", leg: l.i, node: l.node },
      );
    }
    for (const w of this.weaponParts()) out.push(w);
    return out;
  }

  // Everything that can strike: head weapon, arms, and spikes or a stinger on body segments.
  // Each circle says whether touching a body with it kills (lethal), crushes through armor, or catches.
  weaponParts() {
    const P = this.g.parts,
      R = this.R,
      N = this.nodes,
      H = N[0],
      h = this.heading() + this.wTh;
    const base = H.l * R * 0.45,
      out = [],
      sz = P.head.size;
    const at = (dist, side = 0, ang = h) => ({
      x: H.x + Math.cos(ang) * dist - Math.sin(ang) * side,
      y: H.y + Math.sin(ang) * dist + Math.cos(ang) * side,
    });
    const add = (p, r, extra) =>
      out.push({ ...p, r: Math.max(1.8, r), kind: "weapon", node: 0, lethal: true, ...extra });
    switch (P.head.kind) {
      case "mandibles":
        for (const s of [-1, 1]) add(at(base + 0.42 * sz * R, s * 0.2 * sz * R), 0.15 * sz * R, { crush: true });
        break;
      case "horns":
        for (const a of hornAngles(P.head.count))
          for (const f of [0.45, 0.8, 1.12])
            add(at(base + f * sz * R, 0, h + a), (0.17 - f * 0.05) * R, { horn: true });
        break;
      case "stag":
        for (const s of [-1, 1]) add(at(base + 0.55 * sz * R, s * 0.26 * sz * R), 0.19 * sz * R, { stag: true });
        break;
      // a rhino horn lifts and tips rather than stabs
      case "rhino":
        for (const f of [0.35, 0.7])
          add(at(base + f * sz * R), (0.24 - f * 0.08) * sz * R, { lethal: false, lift: true });
        add(at(base + 0.12 * R, 0.22 * R), 0.13 * R, { mouth: true });
        add(at(base + 0.12 * R, -0.22 * R), 0.13 * R, { mouth: true });
        break;
      // snap jaws: long open jaws whose tips snap shut on whatever they touch
      case "trapjaw":
        for (const s of [-1, 1])
          add(at(base + 0.7 * sz * R, s * ((this.snapCd || 0) > 0 ? 0.04 : 0.3) * sz * R), 0.14 * sz * R, {
            crush: true,
            snap: true,
          });
        break;
      case "none":
        break; // a soft mouth can't hurt anything
      default:
        add(at(base + 0.16 * R), 0.17 * R, { mouth: true });
    }
    const AS = P.armSize || 1;
    if (P.arms === "mantis")
      add(at(base + (0.35 + this.ext * 0.75) * R * AS), 0.26 * R * AS, { lethal: false, grab: true, grip: "mantis" });
    // jointed arms: what's on the end decides what they do (claws grab, spikes stab, sprayer claws just shove and spit)
    const tip = P.armTip || "claw";
    if (P.arms === "pincers")
      for (const s of [-1, 1]) {
        if (tip === "spike")
          add(at(base + 0.5 * R * AS, s * 0.58 * R * AS), 0.15 * R * AS, { lethal: true, spike: false });
        else if (tip === "sprayer") add(at(base + 0.3 * R * AS, s * 0.6 * R * AS), 0.22 * R * AS, { lethal: false });
        else
          add(at(base + 0.3 * R * AS, s * 0.6 * R * AS), 0.3 * R * AS, { lethal: false, grab: true, grip: "pincers" });
      }
    // a scorpion tail only reaches past the head while it is striking
    const tailSeg = P.segs[P.segs.length - 1];
    if (tailSeg && tailSeg.feat === "scorpion" && (tailSeg.tip || "stinger") === "stinger" && this.stingT > 0)
      add(at(base + (0.25 + tailSeg.len * 0.9) * R), 0.16 * R, { sting: true });
    // rear pincers: two grabbing tips behind the tail
    if (tailSeg && tailSeg.feat === "forceps") {
      const TN = N[N.length - 1],
        d = this.nodeDir(N.length - 1),
        ang = Math.atan2(d.y, d.x) + this.sTh;
      const dist = TN.l * R * 0.5 + (0.3 + tailSeg.len * 0.5) * R;
      for (const s of [-1, 1])
        out.push({
          x: TN.x - Math.cos(ang) * dist - Math.sin(ang) * s * R * 0.18,
          y: TN.y - Math.sin(ang) * dist + Math.cos(ang) * s * R * 0.18,
          r: Math.max(1.8, 0.16 * R),
          kind: "weapon",
          node: N.length - 1,
          lethal: false,
          grab: true,
          grip: "forceps",
        });
    }
    // spikes stick out from the segment's sides (and back, near the tail); a stinger points straight back
    P.segs.forEach((sg, k) => {
      const i = k + 1,
        n = N[i];
      if (!n || (sg.feat !== "spikes" && sg.feat !== "stinger")) return;
      const d = this.nodeDir(i),
        ang = Math.atan2(d.y, d.x) + this.sTh;
      const last = i === N.length - 1;
      if (sg.feat === "spikes") {
        const dirs =
          k === 0
            ? [Math.PI / 2, -Math.PI / 2]
            : last
              ? [Math.PI / 2, -Math.PI / 2, 2.4, -2.4, Math.PI]
              : [Math.PI / 2, -Math.PI / 2];
        dirs.forEach((a, di) => {
          const sid = i + ":" + di;
          if (this.lostSpikes?.has(sid)) return;
          for (const f of [0.55, 1]) {
            const dist = n.w * R * 0.5 + sg.len * R * f;
            out.push({
              x: n.x + Math.cos(ang + a) * dist,
              y: n.y + Math.sin(ang + a) * dist,
              r: Math.max(1.6, 0.1 * R),
              kind: "weapon",
              node: i,
              lethal: true,
              spike: true,
              sid,
            });
          }
        });
      } else {
        for (const f of [0.5, 1]) {
          const dist = n.l * R * 0.5 + sg.len * R * f;
          out.push({
            x: n.x - Math.cos(ang) * dist,
            y: n.y - Math.sin(ang) * dist,
            r: Math.max(1.8, 0.12 * R),
            kind: "weapon",
            node: i,
            lethal: true,
            spike: true,
          });
        }
      }
    });
    return out;
  }

  // ---------------------------------------------------------------- drawing
  draw(ctx, o = {}) {
    const N = this.nodes,
      R = this.R,
      g = this.g,
      h = this.bug.hue;
    const dark = `hsl(${h},45%,20%)`,
      mid = `hsl(${h},50%,48%)`,
      light = `hsl(${h},65%,70%)`,
      shellC = `hsl(${h},50%,36%)`;
    const hurt = o.hurt || 0;
    ctx.save();
    ctx.globalAlpha = o.alpha ?? 1;
    // shadow, tinted by team
    ctx.fillStyle = o.tint
      ? o.tint
      : o.team === "me"
        ? "rgba(30,90,170,0.26)"
        : o.team === "foe"
          ? "rgba(160,40,30,0.26)"
          : "rgba(40,30,15,0.2)";
    for (const n of N) {
      ctx.beginPath();
      ctx.ellipse(n.x + R * 0.12, n.y + R * 0.22, n.w * R * 0.62, n.w * R * 0.62, 0, 0, TAU);
      ctx.fill();
    }
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const flipped = this.flipped;
    // legs, under the body
    for (const l of this.legs) {
      const a = this.legAttach(l);
      // big hind legs are drawn thick, so you can see a jumper or a kicker
      const lw = Math.max(1.2, l.thick * R * (l.hind && g.move === "hopper" ? 1.3 : 1));
      ctx.strokeStyle = dark;
      ctx.lineWidth = lw;
      if (!l.alive) {
        const px = -a.dy * l.side,
          py = a.dx * l.side;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(a.x + px * l.upper * R * 0.35, a.y + py * l.upper * R * 0.35);
        ctx.stroke();
        continue;
      }
      const k = this.knee(l, a);
      ctx.lineWidth = lw * 1.3;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(k.x, k.y);
      ctx.stroke();
      ctx.lineWidth = lw * 0.8;
      ctx.beginPath();
      ctx.moveTo(k.x, k.y);
      ctx.lineTo(l.fx, l.fy);
      ctx.stroke();
      // a short foot segment angled on from the shin
      const fdx = l.fx - k.x,
        fdy = l.fy - k.y,
        fd = Math.hypot(fdx, fdy) || 1;
      ctx.lineWidth = Math.max(0.8, lw * 0.5);
      ctx.beginPath();
      ctx.moveTo(l.fx, l.fy);
      ctx.lineTo(
        l.fx + (fdx / fd) * lw * 1.6 - (fdy / fd) * lw * 0.6 * l.side,
        l.fy + (fdy / fd) * lw * 1.6 + (fdx / fd) * lw * 0.6 * l.side,
      );
      ctx.stroke();
    }
    // body segments, tail first
    if ((g.look?.waist || 0) > 0.15 && N[2]) {
      const a = N[1],
        b2 = N[2],
        mx = (a.x + b2.x) / 2,
        my = (a.y + b2.y) / 2;
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.ellipse(
        mx,
        my,
        Math.max(1.5, R * 0.16),
        Math.max(1.2, R * 0.12 * (1.4 - g.look.waist)),
        Math.atan2(a.y - b2.y, a.x - b2.x),
        0,
        TAU,
      );
      ctx.fill();
    }
    // a tiny head tucks under the front of the body (a spider's two-part body): draw it before the thorax
    const order = [...N.keys()].reverse();
    if (N[0].l < 0.25 && N[1] && N[0].w < N[1].w * 0.5) {
      order.splice(order.indexOf(0), 1);
      order.splice(order.indexOf(1), 0, 0);
    }
    for (const i of order) {
      const n = N[i],
        d = this.nodeDir(i),
        ang = Math.atan2(d.y, d.x);
      ctx.save();
      ctx.translate(n.x, n.y);
      ctx.rotate(ang);
      const rx = n.l * R * 0.56,
        ry = n.w * R * 0.5;
      if (flipped) ctx.fillStyle = `hsl(${h},30%,78%)`;
      else if (n.kind === "abdomen") {
        const gr = ctx.createRadialGradient(-rx * 0.3, -ry * 0.4, 1, 0, 0, Math.max(rx, ry) * 1.1);
        gr.addColorStop(0, light);
        gr.addColorStop(1, mid);
        ctx.fillStyle = gr;
      } else ctx.fillStyle = n.kind === "head" ? shellC : mid;
      ctx.strokeStyle = dark;
      ctx.lineWidth = Math.max(1, R * 0.06);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
      const look = g.look;
      if (n.kind === "abdomen" && !flipped) {
        // the pattern, in its own color, clipped to the segment
        if (look && look.pattern !== "none") {
          ctx.save();
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
          ctx.clip();
          ctx.fillStyle = look.pcolor;
          const sd = (this.bug.seed || 1) * 3.7 + i;
          if (look.pattern === "stripes")
            for (let k = -1; k <= 1; k++) ctx.fillRect(k * rx * 0.62 - rx * 0.13, -ry, rx * 0.26, ry * 2);
          else if (look.pattern === "bands") ctx.fillRect(-rx, -ry, rx * 0.35, ry * 2);
          else if (look.pattern === "chevrons") {
            ctx.strokeStyle = look.pcolor;
            ctx.lineWidth = Math.max(1.5, ry * 0.22);
            for (const k of [-0.4, 0.25]) {
              ctx.beginPath();
              ctx.moveTo(k * rx - rx * 0.25, -ry);
              ctx.lineTo(k * rx + rx * 0.15, 0);
              ctx.lineTo(k * rx - rx * 0.25, ry);
              ctx.stroke();
            }
          } else
            for (let k = 0; k < 4; k++) {
              const a = sd + k * 1.9;
              ctx.beginPath();
              ctx.arc(Math.cos(a) * rx * 0.45, Math.sin(a * 1.3) * ry * 0.45, Math.max(1, ry * 0.18), 0, TAU);
              ctx.fill();
            }
          ctx.restore();
          ctx.strokeStyle = dark;
          ctx.lineWidth = Math.max(1, R * 0.06);
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
          ctx.stroke();
        }
        if (!(look && look.shell > 0.5)) {
          ctx.strokeStyle = `hsla(${h},40%,25%,0.4)`;
          ctx.lineWidth = 1;
          for (let k = 1; k < 3; k++) {
            ctx.beginPath();
            ctx.ellipse(-rx * 0.25 * k, 0, rx * 0.12, ry * (0.95 - k * 0.15), 0, -1.3, 1.3);
            ctx.stroke();
          }
        }
      }
      // hard wing-cases (beetles): a seam down the back and a glossy shine; a hint of shine on the thorax too
      if (look && look.shell > 0 && !flipped && (n.kind === "abdomen" || n.kind === "thorax")) {
        ctx.fillStyle = `rgba(255,255,255,${0.12 + 0.25 * look.shell})`;
        ctx.beginPath();
        ctx.ellipse(rx * 0.1, -ry * 0.45, rx * 0.55, ry * 0.18, 0, 0, TAU);
        ctx.fill();
        if (n.kind === "abdomen" && look.shell > 0.5) {
          ctx.strokeStyle = dark;
          ctx.lineWidth = Math.max(1, R * 0.05);
          ctx.beginPath();
          ctx.moveTo(rx * 0.95, 0);
          ctx.lineTo(-rx * 0.95, 0);
          ctx.stroke();
        }
      }
      if (hurt > 0.01 && !flipped && n.kind !== "head") {
        ctx.fillStyle = `rgba(45,30,20,${0.1 + hurt * 0.3})`;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
        ctx.fill();
        const sc = Math.ceil(hurt * 3),
          sd = (this.bug.seed || 1) * 7 + i * 3.1;
        ctx.strokeStyle = "rgba(30,15,10,0.75)";
        ctx.lineWidth = Math.max(1, R * 0.05);
        for (let s = 0; s < sc; s++) {
          const a1 = sd + s * 2.3;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a1) * rx * 0.6, Math.sin(a1) * ry * 0.6);
          ctx.lineTo(Math.cos(a1 + 2.5) * rx * 0.3, Math.sin(a1 + 2.5) * ry * 0.5);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    if (!flipped) this.drawGear(ctx, dark, light, shellC, hurt);
    if (o.flash > 0) {
      ctx.globalAlpha = (o.alpha ?? 1) * Math.min(1, o.flash) * 0.75;
      ctx.fillStyle = "#fff";
      for (const n of N) {
        ctx.beginPath();
        ctx.arc(n.x, n.y, Math.max(n.w, n.l) * R * 0.5, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  knee(l, a) {
    // two-bone leg: the knee bends outward and up (top-down, it bows away from the body)
    const R = this.R,
      L1 = l.upper * R,
      L2 = l.lower * R;
    // a folded jumping leg: thigh angled back along the body, knee up at the rear. It opens smoothly into
    // the straight kick as l.ext goes from 0 to 1.
    const fe = l.fold && !(l.kickT > 0) ? clamp(l.ext || 0, 0, 1) : 1;
    let folded = null;
    if (fe < 1) {
      const px = -a.dy * l.side,
        py = a.dx * l.side;
      folded = { x: a.x - a.dx * L1 * 0.92 + px * L1 * 0.32, y: a.y - a.dy * L1 * 0.92 + py * L1 * 0.32 };
      if (fe <= 0) return folded;
    }
    const open = this.kneeOpen(l, a, L1, L2);
    if (!folded) return open;
    return { x: folded.x + (open.x - folded.x) * fe, y: folded.y + (open.y - folded.y) * fe };
  }

  kneeOpen(l, a, L1, L2) {
    const dx = l.fx - a.x,
      dy = l.fy - a.y,
      d = Math.min(Math.hypot(dx, dy) || 1, L1 + L2 - 0.01);
    const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
    const base = Math.atan2(dy, dx),
      ang = base + Math.acos(cosA) * (l.side > 0 ? -1 : 1) * 0.6;
    return { x: a.x + Math.cos(ang) * L1, y: a.y + Math.sin(ang) * L1 };
  }

  drawGear(ctx, dark, light, shellC, hurt) {
    const g = this.g,
      P = g.parts,
      R = this.R,
      N = this.nodes,
      H = N[0],
      h = this.heading();
    const hue = this.bug.hue,
      now = performance.now();
    const lw = (k) => Math.max(1, R * k);
    // glossy chitin: a gradient from a light edge to a dark one, an outline, and a shine
    const chitin = (x0, y0, x1, y1, c0, c1) => {
      const gr = ctx.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, c0);
      gr.addColorStop(1, c1);
      return gr;
    };
    const bone0 = `hsl(${hue},25%,90%)`,
      bone1 = `hsl(${hue},30%,55%)`;
    const limb0 = `hsl(${hue},45%,46%)`,
      limb1 = `hsl(${hue},50%,22%)`;
    // segment features ride on the body with their own little wobble
    P.segs.forEach((sg, k) => {
      const i = k + 1,
        n = N[i];
      if (!n) return;
      const d = this.nodeDir(i),
        ang = Math.atan2(d.y, d.x) + this.sTh;
      const last = i === N.length - 1;
      ctx.save();
      ctx.translate(n.x, n.y);
      ctx.rotate(ang);
      const rx = n.l * R * 0.56,
        ry = n.w * R * 0.5;
      if (sg.feat === "spikes") {
        // curved thorns: wide pale bases sweeping back to dark needle tips
        const dirs =
          k === 0
            ? [Math.PI / 2, -Math.PI / 2]
            : last
              ? [Math.PI / 2, -Math.PI / 2, 2.4, -2.4, Math.PI]
              : [Math.PI / 2, -Math.PI / 2];
        for (const [di, a] of dirs.entries()) {
          if (this.lostSpikes?.has(i + ":" + di)) continue;
          const b0 = ry * 0.85,
            tip = ry + sg.len * R,
            bw = Math.max(1.8, R * 0.13),
            sw = Math.sign(Math.sin(a)) || 1;
          ctx.save();
          ctx.rotate(a);
          ctx.fillStyle = chitin(b0, 0, tip, 0, bone0, "#2a1a10");
          ctx.strokeStyle = dark;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(b0, -bw);
          ctx.quadraticCurveTo((b0 + tip) / 2, -bw * 0.4 - sw * sg.len * R * 0.15, tip, -sw * sg.len * R * 0.22);
          ctx.quadraticCurveTo((b0 + tip) / 2, bw * 0.5 - sw * sg.len * R * 0.1, b0, bw);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      } else if (sg.feat === "stinger") {
        // a glossy tapered barb with a bead of venom at the tip
        const L = sg.len * R,
          w = Math.max(1.8, R * 0.13);
        ctx.fillStyle = chitin(-rx, -w, -rx - L, w, "#4a3020", "#120a06");
        ctx.strokeStyle = "#0d0805";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-rx * 0.8, -w);
        ctx.quadraticCurveTo(-rx - L * 0.5, -w * 0.7, -rx - L, 0);
        ctx.quadraticCurveTo(-rx - L * 0.5, w * 0.7, -rx * 0.8, w);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = "rgba(255,255,255,0.3)";
        ctx.beginPath();
        ctx.moveTo(-rx * 0.9, -w * 0.4);
        ctx.lineTo(-rx - L * 0.7, -w * 0.1);
        ctx.stroke();
        ctx.fillStyle = "rgba(210,240,120,0.85)";
        ctx.beginPath();
        ctx.arc(-rx - L, 0, Math.max(0.8, R * 0.05), 0, TAU);
        ctx.fill();
      } else if (sg.feat === "hairs") {
        // fluffy fuzz: two layers of soft, curling hairs
        for (const [len, al] of [
          [0.22, 0.45],
          [0.14, 0.85],
        ]) {
          ctx.strokeStyle = `hsla(${hue},35%,86%,${al})`;
          ctx.lineWidth = 1;
          for (let a = 0; a < TAU; a += 0.28) {
            const w = Math.sin(now / 220 + a * 3) * 0.15;
            const x0 = Math.cos(a) * rx * 0.85,
              y0 = Math.sin(a) * ry * 0.85;
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.quadraticCurveTo(
              Math.cos(a + 0.2) * (rx + R * len * 0.6),
              Math.sin(a + 0.2) * (ry + R * len * 0.6),
              Math.cos(a + w) * (rx + R * len),
              Math.sin(a + w) * (ry + R * len),
            );
            ctx.stroke();
          }
        }
      } else if (sg.feat === "wings") {
        // two wings a side: a long forewing over a shorter, rounder hindwing; at rest they lie close along the back
        const L = R * (0.55 + g.morph.abdL * 0.62),
          flying = (this.hop || 0) > 0.1,
          flap = flying ? Math.sin(now / 15) * 0.5 * this.hop : 0;
        for (const s of [-1, 1]) {
          for (const [len, wid, ang, al] of [
            [0.8, 0.36, flying ? 0.5 : 0.12, 0.3],
            [1, 0.27, flying ? 0.3 : 0.04, 0.42],
          ]) {
            ctx.save();
            ctx.rotate(Math.PI + s * (ang + flap));
            ctx.fillStyle = `rgba(225,240,255,${al})`;
            ctx.strokeStyle = "rgba(255,255,255,0.75)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.ellipse(L * len * 0.5, 0, L * len * 0.5, L * len * wid * 0.5, 0, 0, TAU);
            ctx.fill();
            ctx.stroke();
            ctx.strokeStyle = "rgba(110,120,140,0.45)";
            ctx.beginPath();
            ctx.moveTo(R * 0.05, 0);
            ctx.quadraticCurveTo(L * len * 0.5, -s * L * len * wid * 0.12, L * len * 0.92, 0);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(L * len * 0.3, -s * L * len * wid * 0.05);
            ctx.lineTo(L * len * 0.55, s * L * len * wid * 0.32);
            ctx.stroke();
            ctx.restore();
          }
        }
      } else if (sg.feat === "scorpion") {
        // drawn after the body, arcing over the top
      } else if (sg.feat === "web") {
        // spinnerets at the tip, with a fine thread of silk trailing behind
        ctx.fillStyle = chitin(-rx, 0, -rx - R * 0.2, 0, `hsl(${hue},30%,60%)`, `hsl(${hue},35%,30%)`);
        ctx.strokeStyle = dark;
        ctx.lineWidth = 1;
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(-rx * 0.85, s * ry * 0.3);
          ctx.lineTo(-rx - R * 0.16, s * ry * 0.12);
          ctx.lineTo(-rx * 0.85, s * ry * 0.05);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.strokeStyle = "rgba(245,245,238,0.6)";
        ctx.beginPath();
        ctx.moveTo(-rx - R * 0.14, 0);
        ctx.quadraticCurveTo(
          -rx - R * 0.5,
          Math.sin(now / 300) * R * 0.2,
          -rx - R * 0.9,
          Math.sin(now / 250 + 1) * R * 0.15,
        );
        ctx.stroke();
      } else if (sg.feat === "bombardier") {
        // a hot chemical chamber glowing under the shell, and a twin nozzle at the tip that swells when it's loaded
        const ready = (this.boomCd ?? 0) <= 0 ? 1 : 0.55,
          pulse = 0.8 + 0.2 * Math.sin(now / 180);
        const gr = ctx.createRadialGradient(-rx * 0.45, 0, 0, -rx * 0.45, 0, ry * 0.9);
        gr.addColorStop(0, `rgba(255,${(190 * ready) | 0},80,${0.95 * pulse})`);
        gr.addColorStop(0.6, `rgba(230,90,30,${0.55 * ready})`);
        gr.addColorStop(1, "rgba(200,60,20,0)");
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.ellipse(-rx * 0.4, 0, rx * 0.55, ry * 0.8, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = chitin(-rx, -R * 0.1, -rx, R * 0.1, "#5a2a12", "#1a0a04");
        ctx.strokeStyle = "#0d0502";
        ctx.lineWidth = 1;
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(-rx * 1.0, s * R * 0.07, R * 0.12, R * 0.07, 0, 0, TAU);
          ctx.fill();
          ctx.stroke();
        }
        if (ready === 1) {
          ctx.fillStyle = "rgba(255,230,160,0.7)";
          for (const s of [-1, 1]) {
            ctx.beginPath();
            ctx.arc(-rx * 1.08, s * R * 0.07, Math.max(0.8, R * 0.035), 0, TAU);
            ctx.fill();
          }
        }
      } else if (sg.feat === "acid") {
        // a swollen green acid sac with bubbles, and a dripping nozzle
        const gr = ctx.createRadialGradient(-rx * 0.55, -ry * 0.15, 0, -rx * 0.45, 0, ry * 0.8);
        gr.addColorStop(0, "rgba(230,255,140,0.95)");
        gr.addColorStop(1, "rgba(120,170,30,0.55)");
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.ellipse(-rx * 0.45, 0, rx * 0.45, ry * 0.6, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,220,0.7)";
        for (let b = 0; b < 3; b++) {
          const t = (now / 900 + b / 3) % 1;
          ctx.beginPath();
          ctx.arc(-rx * (0.25 + t * 0.4), (b - 1) * ry * 0.25, Math.max(0.6, R * 0.035 * (1 - t * 0.5)), 0, TAU);
          ctx.fill();
        }
        ctx.fillStyle = "#4d5a14";
        ctx.strokeStyle = "#2a320a";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-rx * 0.85, -ry * 0.18);
        ctx.lineTo(-rx * 1.15, -ry * 0.05);
        ctx.lineTo(-rx * 1.15, ry * 0.05);
        ctx.lineTo(-rx * 0.85, ry * 0.18);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        const dt0 = (now / 1100) % 1;
        ctx.fillStyle = `rgba(200,240,80,${1 - dt0})`;
        ctx.beginPath();
        ctx.arc(-rx * 1.18 - dt0 * R * 0.15, 0, Math.max(0.8, R * 0.04), 0, TAU);
        ctx.fill();
      } else if (sg.feat === "forceps") {
        // chunky glossy calipers: wide at the base, bowing out, tips curling in to meet, with a tooth on each
        const L = (0.3 + sg.len * 0.5) * R,
          open = 0.3 + 0.15 * Math.sin(now / 200 + (this.bug.seed || 0));
        ctx.strokeStyle = "#140a04";
        ctx.lineWidth = 1;
        for (const s of [-1, 1]) {
          const w = R * 0.12;
          ctx.fillStyle = chitin(-rx, s * ry, -rx - L, 0, "#6a4424", "#1e1008");
          ctx.beginPath();
          ctx.moveTo(-rx * 0.75, s * (ry * 0.35 + w));
          ctx.quadraticCurveTo(-rx - L * 0.55, s * (ry * 0.35 + L * open + w), -rx - L, s * R * 0.02);
          ctx.quadraticCurveTo(
            -rx - L * 0.6,
            s * (ry * 0.35 + L * open - w * 0.9),
            -rx - L * 0.45,
            s * (ry * 0.2 + L * open * 0.5),
          );
          ctx.lineTo(-rx - L * 0.4, s * (ry * 0.1 + L * open * 0.3));
          ctx.quadraticCurveTo(-rx - L * 0.2, s * (ry * 0.3), -rx * 0.75, s * (ry * 0.35 - w * 0.4));
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = "rgba(255,255,255,0.25)";
          ctx.beginPath();
          ctx.moveTo(-rx * 0.85, s * (ry * 0.35 + w * 0.6));
          ctx.quadraticCurveTo(-rx - L * 0.5, s * (ry * 0.35 + L * open + w * 0.5), -rx - L * 0.85, s * R * 0.08);
          ctx.stroke();
          ctx.strokeStyle = "#140a04";
        }
      } else if (sg.feat === "lantern") {
        const glow = 0.45 + 0.35 * Math.sin(now / 300 + (this.bug.seed || 0)) + (this.flashT > 0 ? 1 : 0);
        const gr = ctx.createRadialGradient(-rx * 0.4, 0, 0, -rx * 0.4, 0, rx * 1.3);
        gr.addColorStop(0, `rgba(255,250,150,${Math.min(1, glow)})`);
        gr.addColorStop(1, "rgba(255,240,120,0)");
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(-rx * 0.4, 0, rx * 1.3, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#fff6a0";
        ctx.beginPath();
        ctx.ellipse(-rx * 0.45, 0, rx * 0.45, ry * 0.65, 0, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = "rgba(200,170,60,0.6)";
        ctx.lineWidth = 1;
        for (const k2 of [-0.25, -0.6]) {
          ctx.beginPath();
          ctx.ellipse(k2 * rx, 0, rx * 0.06, ry * 0.55, 0, -1.4, 1.4);
          ctx.stroke();
        }
      }
      // an unbroken armor shell: a glossy bubble over the segment
      if (sg.feat === "armor" && this.armor[k]) {
        const gr = ctx.createLinearGradient(-rx, -ry, rx, ry);
        gr.addColorStop(0, `hsla(${hue},55%,62%,0.95)`);
        gr.addColorStop(0.5, shellC);
        gr.addColorStop(1, dark);
        ctx.fillStyle = gr;
        ctx.strokeStyle = dark;
        ctx.lineWidth = Math.max(1, R * 0.06);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx * 1.08, ry * 1.12, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(rx, 0);
        ctx.lineTo(-rx, 0);
        ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.beginPath();
        ctx.ellipse(0, -ry * 0.5, rx * 0.45, ry * 0.16, 0, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    });
    // a scorpion tail: tapering segments arcing up over the back to a venom bulb and a hooked barb;
    // when it strikes, the tip lunges out past the head
    const tailF = P.segs[P.segs.length - 1];
    if (tailF && tailF.feat === "scorpion") {
      const T0 = N[N.length - 1],
        hd = h + this.wTh,
        base0 = H.l * R * 0.45;
      const strike = Math.min(1, (this.stingT || 0) / 0.15);
      const reach = strike ? (0.25 + tailF.len * 0.9) * R : -H.l * R * 0.2;
      const tipX = H.x + Math.cos(hd) * (base0 + reach),
        tipY = H.y + Math.sin(hd) * (base0 + reach);
      const midX = (T0.x + tipX) / 2 + Math.cos(h + Math.PI / 2) * R * 0.3,
        midY = (T0.y + tipY) / 2 + Math.sin(h + Math.PI / 2) * R * 0.3;
      const at = (u) => ({
        x: (1 - u) * (1 - u) * T0.x + 2 * u * (1 - u) * midX + u * u * tipX,
        y: (1 - u) * (1 - u) * T0.y + 2 * u * (1 - u) * midY + u * u * tipY,
      });
      for (let k = 0; k < 6; k++) {
        const p0 = at(k / 6),
          p1 = at((k + 1) / 6),
          a = Math.atan2(p1.y - p0.y, p1.x - p0.x),
          len = Math.hypot(p1.x - p0.x, p1.y - p0.y);
        ctx.save();
        ctx.translate((p0.x + p1.x) / 2, (p0.y + p1.y) / 2);
        ctx.rotate(a);
        const w = R * (0.17 - k * 0.012);
        ctx.fillStyle = chitin(0, -w, 0, w, `hsl(${hue},45%,${48 - k * 2}%)`, `hsl(${hue},50%,${22 - k}%)`);
        ctx.strokeStyle = dark;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(0, 0, len * 0.62, w, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      // the venom bulb and its curved barb, pointing the way it strikes
      const pb = at(1),
        pa2 = at(0.9),
        ba = Math.atan2(pb.y - pa2.y, pb.x - pa2.x);
      ctx.save();
      ctx.translate(pb.x, pb.y);
      ctx.rotate(ba);
      ctx.fillStyle = chitin(0, -R * 0.15, 0, R * 0.15, `hsl(${hue},55%,52%)`, `hsl(${hue},50%,25%)`);
      ctx.strokeStyle = dark;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(0, 0, R * 0.17, R * 0.13, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
      if ((tailF.tip || "stinger") === "sprayer") {
        ctx.fillStyle = "#6b7a1a";
        ctx.strokeStyle = "#3e4610";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(R * 0.12, -R * 0.06);
        ctx.lineTo(R * 0.34, -R * 0.04);
        ctx.lineTo(R * 0.34, R * 0.04);
        ctx.lineTo(R * 0.12, R * 0.06);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        const t = (now / 900) % 1;
        ctx.fillStyle = `rgba(190,235,60,${0.4 + 0.6 * (1 - t)})`;
        ctx.beginPath();
        ctx.arc(R * (0.37 + t * 0.05), 0, Math.max(0.8, R * 0.05), 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = "#120a06";
        ctx.beginPath();
        ctx.moveTo(R * 0.12, -R * 0.06);
        ctx.quadraticCurveTo(R * 0.32, -R * 0.06, R * 0.36, R * 0.1);
        ctx.quadraticCurveTo(R * 0.24, R * 0.02, R * 0.12, R * 0.06);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    // the head weapon, swung by its wobble
    const wa = h + this.wTh,
      base = H.l * R * 0.45,
      sz = P.head.size;
    ctx.save();
    ctx.translate(H.x, H.y);
    ctx.rotate(wa);
    if (P.head.kind === "horns") {
      // a needle nose: a jointed base, then a long glossy needle
      for (const a of hornAngles(P.head.count)) {
        ctx.save();
        ctx.rotate(a);
        const L = R * 1.25 * sz,
          w = R * 0.07;
        ctx.fillStyle = chitin(base, -w, base, w, "#5a3a24", "#1a0f08");
        ctx.strokeStyle = "#0d0805";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(base - R * 0.05, -w);
        ctx.lineTo(base + L * 0.25, -w * 0.7);
        ctx.lineTo(base + L, 0);
        ctx.lineTo(base + L * 0.25, w * 0.7);
        ctx.lineTo(base - R * 0.05, w);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(base + L * 0.25, -w * 0.7);
        ctx.lineTo(base + L * 0.25, w * 0.7);
        ctx.stroke();
        ctx.strokeStyle = "rgba(255,255,255,0.4)";
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(base + L * 0.28, -w * 0.3);
        ctx.lineTo(base + L * 0.9, -w * 0.05);
        ctx.stroke();
        ctx.restore();
      }
    } else if (P.head.kind === "rhino") {
      // a great curved horn with ridges and a forked tip
      const L = R * 0.95 * sz,
        w = R * 0.22 * sz;
      ctx.fillStyle = chitin(base, -w, base + L, w, "#5a3a22", "#140a04");
      ctx.strokeStyle = "#0d0502";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(base - R * 0.1, -w);
      ctx.quadraticCurveTo(base + L * 0.6, -w * 1.15, base + L, -R * 0.14 * sz);
      ctx.lineTo(base + L * 0.88, R * 0.0);
      ctx.lineTo(base + L, R * 0.14 * sz);
      ctx.quadraticCurveTo(base + L * 0.6, w * 1.15, base - R * 0.1, w);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      for (const f of [0.25, 0.45, 0.65]) {
        ctx.beginPath();
        ctx.moveTo(base + L * f, -w * (1 - f * 0.5));
        ctx.quadraticCurveTo(base + L * f + w * 0.2, 0, base + L * f, w * (1 - f * 0.5));
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(255,255,255,0.28)";
      ctx.beginPath();
      ctx.ellipse(base + L * 0.38, -w * 0.45, L * 0.3, w * 0.2, -0.05, 0, TAU);
      ctx.fill();
    } else if (P.head.kind === "trapjaw") {
      // two long jaws with toothed tips: spread wide while cocked, snapped shut while they reset
      const shut = (this.snapCd || 0) > 0,
        spread = shut ? 0.04 : 0.3;
      for (const s of [-1, 1]) {
        const tx = base + R * 0.72 * sz,
          ty = s * spread * sz * R;
        ctx.fillStyle = chitin(base, 0, tx, 0, "#7a5230", "#2a1608");
        ctx.strokeStyle = "#140a04";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(base - R * 0.05, s * R * 0.18);
        ctx.lineTo(tx, ty + s * R * 0.04);
        ctx.lineTo(tx, ty - s * R * 0.03);
        ctx.lineTo(base - R * 0.05, s * R * 0.07);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // the hooked, toothed tip
        ctx.fillStyle = "#1e1008";
        ctx.beginPath();
        ctx.moveTo(tx, ty + s * R * 0.04);
        ctx.lineTo(tx + R * 0.05, ty - s * R * 0.12);
        ctx.lineTo(tx - R * 0.04, ty - s * R * 0.03);
        ctx.closePath();
        ctx.fill();
      }
    } else if (P.head.kind === "stag") {
      // huge antler-jaws with a tine on the inner edge, glossy and dark
      const close = this.ext * 0.25;
      for (const s of [-1, 1]) {
        ctx.fillStyle = chitin(base, 0, base + R * 0.75 * sz, s * R * 0.4, "#6a3e1e", "#1e1008");
        ctx.strokeStyle = "#0d0502";
        ctx.lineWidth = Math.max(1, R * 0.05);
        ctx.beginPath();
        ctx.moveTo(base - R * 0.05, s * R * 0.12);
        ctx.quadraticCurveTo(
          base + R * 0.35 * sz,
          s * (0.58 - close) * R * sz,
          base + R * 0.78 * sz,
          s * (0.12 - close * 0.4) * R * sz,
        );
        ctx.lineTo(base + R * 0.64 * sz, s * (0.06 - close * 0.3) * R * sz);
        ctx.lineTo(base + R * 0.5 * sz, s * (0.18 - close * 0.4) * R * sz); // the inner tine
        ctx.lineTo(base + R * 0.44 * sz, s * (0.28 - close * 0.5) * R * sz);
        ctx.quadraticCurveTo(base + R * 0.25 * sz, s * (0.36 - close) * R * sz, base, s * R * 0.03);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else if (P.head.kind === "mandibles") {
      // heavy crushing jaws with a row of teeth along the inside
      const open = 0.35 + 0.25 * Math.sin(now / 160 + (this.bug.seed || 0));
      for (const s of [-1, 1]) {
        ctx.fillStyle = chitin(base, s * R * 0.2, base + R * 0.55 * sz, 0, "#6a4424", "#1e1008");
        ctx.strokeStyle = "#0d0502";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(base - R * 0.05, s * R * 0.18);
        ctx.quadraticCurveTo(
          base + R * 0.42 * sz,
          s * (0.22 + open * 0.35) * R * sz,
          base + R * 0.58 * sz,
          s * 0.01 * R,
        );
        for (let t = 3; t >= 1; t--)
          ctx.lineTo(base + R * (0.12 + t * 0.12) * sz, s * (0.06 + open * 0.12 + (t % 2) * 0.05) * R * sz);
        ctx.lineTo(base, s * R * 0.05);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else if (P.head.kind === "plate") {
      // a broad shield over the face: a thick rim, ridges, and a gloss
      const px = H.l * R * 0.62,
        py = Math.max(H.w * R * 0.75, R * 0.55) * sz;
      ctx.fillStyle = chitin(-px * 0.2, -py, px, py, `hsl(${hue},45%,52%)`, `hsl(${hue},50%,22%)`);
      ctx.strokeStyle = dark;
      ctx.lineWidth = Math.max(1.5, R * 0.08);
      ctx.beginPath();
      ctx.ellipse(-H.l * R * 0.05, 0, px, py, 0, -Math.PI / 2, Math.PI / 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "rgba(0,0,0,0.3)";
      ctx.lineWidth = 1;
      for (const f of [0.45, 0.75]) {
        ctx.beginPath();
        ctx.ellipse(-H.l * R * 0.05, 0, px * f, py * f, 0, -Math.PI / 2.4, Math.PI / 2.4);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(255,255,255,0.3)";
      ctx.beginPath();
      ctx.ellipse(px * 0.25, -py * 0.5, px * 0.35, py * 0.14, 0.3, 0, TAU);
      ctx.fill();
    } else if (P.head.kind === "none") {
      ctx.fillStyle = "rgba(40,25,15,0.7)";
      ctx.beginPath();
      ctx.arc(base + R * 0.02, 0, Math.max(1, R * 0.06), 0, TAU);
      ctx.fill();
    } else {
      // small jaws: two little curved blades that nibble open and shut
      const open = 0.3 + 0.2 * Math.sin(now / 120 + (this.bug.seed || 0));
      for (const s of [-1, 1]) {
        ctx.fillStyle = "#3a2410";
        ctx.strokeStyle = "#140a04";
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(base - R * 0.05, s * R * 0.14);
        ctx.quadraticCurveTo(base + R * 0.22, s * (0.14 + open * 0.5) * R, base + R * 0.27, s * 0.02 * R);
        ctx.quadraticCurveTo(base + R * 0.14, s * (0.08 + open * 0.2) * R, base - R * 0.02, s * R * 0.05);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      if (P.head.kind === "sprayer") {
        // a nozzle on the face with a bead of poison at the tip
        ctx.fillStyle = chitin(base, -R * 0.08, base, R * 0.08, "#dbe86a", "#6b7a1a");
        ctx.strokeStyle = "#3e4610";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(base - R * 0.05, -R * 0.09);
        ctx.lineTo(base + R * 0.38, -R * 0.05);
        ctx.lineTo(base + R * 0.38, R * 0.05);
        ctx.lineTo(base - R * 0.05, R * 0.09);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        const t = (now / 900) % 1;
        ctx.fillStyle = `rgba(190,235,60,${0.4 + 0.6 * (1 - t)})`;
        ctx.beginPath();
        ctx.arc(base + R * (0.42 + t * 0.06), 0, Math.max(0.8, R * 0.05), 0, TAU);
        ctx.fill();
      }
    }
    // arms are drawn scaled by their size gene, out from the front of the head
    const armS = P.armSize || 1;
    if (P.arms !== "none") {
      ctx.translate(base, 0);
      ctx.scale(armS, armS);
      ctx.translate(-base, 0);
    }
    if (P.arms === "mantis") {
      // raptorial arms: a thick spiny thigh held up, and a bladed shin folded back against it; they snap open to strike
      const e = this.ext;
      for (const s of [-1, 1]) {
        const sx = -R * 0.12,
          sy = s * R * 0.22; // shoulder
        const kx = base + R * (0.22 + e * 0.35),
          ky = s * R * (0.48 - e * 0.25); // elbow
        const fx = base + R * (0.05 + e * 0.95),
          fy = s * R * (0.12 - e * 0.05); // claw tip: folded back, or flung forward
        // thigh
        ctx.fillStyle = chitin(sx, sy, kx, ky, limb0, limb1);
        ctx.strokeStyle = limb1;
        ctx.lineWidth = 1;
        const nx = -(ky - sy),
          ny = kx - sx,
          nl = Math.hypot(nx, ny) || 1,
          tw = R * 0.1;
        ctx.beginPath();
        ctx.moveTo(sx + (nx / nl) * tw * 0.6, sy + (ny / nl) * tw * 0.6);
        ctx.quadraticCurveTo((sx + kx) / 2 + (nx / nl) * tw * 1.4, (sy + ky) / 2 + (ny / nl) * tw * 1.4, kx, ky);
        ctx.quadraticCurveTo(
          (sx + kx) / 2 - (nx / nl) * tw,
          (sy + ky) / 2 - (ny / nl) * tw,
          sx - (nx / nl) * tw * 0.6,
          sy - (ny / nl) * tw * 0.6,
        );
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // spines along the inner edge of the thigh
        ctx.strokeStyle = "#1e1008";
        ctx.lineWidth = 1;
        for (let t = 0.35; t < 0.95; t += 0.18) {
          const px = sx + (kx - sx) * t,
            py = sy + (ky - sy) * t;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px - (nx / nl) * tw * 1.3 * -s * Math.sign(ny || 1) * 0 + (fx - px) * 0.12, py - s * R * 0.08);
          ctx.stroke();
        }
        // the bladed shin and its hooked claw
        ctx.fillStyle = chitin(kx, ky, fx, fy, limb0, limb1);
        ctx.strokeStyle = limb1;
        ctx.beginPath();
        ctx.moveTo(kx, ky);
        ctx.quadraticCurveTo((kx + fx) / 2 + R * 0.04, (ky + fy) / 2 + s * R * 0.06, fx, fy);
        ctx.lineTo(fx - R * 0.08, fy + s * R * 0.03);
        ctx.quadraticCurveTo((kx + fx) / 2, (ky + fy) / 2 - s * R * 0.01, kx, ky - s * R * 0.04);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#1e1008";
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(fx + R * 0.03, fy - s * R * 0.1);
        ctx.lineTo(fx - R * 0.05, fy - s * R * 0.02);
        ctx.closePath();
        ctx.fill();
      }
    } else if (P.arms === "pincers") {
      // jointed arms like a scorpion's: shoulder, upper arm, forearm, each a glossy segment, then the tip
      const open = 0.25 + 0.2 * Math.sin(now / 260 + (this.bug.seed || 0)),
        sway = Math.sin(now / 700 + (this.bug.seed || 0)) * 0.06;
      const seg = (x0, y0, x1, y1, w) => {
        const a = Math.atan2(y1 - y0, x1 - x0),
          len = Math.hypot(x1 - x0, y1 - y0);
        ctx.save();
        ctx.translate((x0 + x1) / 2, (y0 + y1) / 2);
        ctx.rotate(a);
        ctx.fillStyle = chitin(0, -w, 0, w, limb0, limb1);
        ctx.strokeStyle = dark;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(0, 0, len * 0.58, w, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "rgba(255,255,255,0.22)";
        ctx.beginPath();
        ctx.ellipse(-len * 0.1, -w * 0.4, len * 0.3, w * 0.25, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      };
      const tip = P.armTip || "claw";
      for (const s of [-1, 1]) {
        const sx = -R * 0.08,
          sy = s * R * 0.26; // shoulder
        const ex = base - R * 0.15,
          ey = s * R * (0.62 + sway); // elbow, out to the side
        const wx = base + R * 0.12,
          wy = s * R * (0.62 - sway); // wrist
        const cx = base + R * 0.3,
          cy = s * R * 0.6; // where the tip sits (matches the hitbox)
        seg(sx, sy, ex, ey, R * 0.1);
        seg(ex, ey, wx, wy, R * 0.09);
        for (const [jx, jy] of [
          [ex, ey],
          [wx, wy],
        ]) {
          ctx.fillStyle = limb1;
          ctx.beginPath();
          ctx.arc(jx, jy, R * 0.05, 0, TAU);
          ctx.fill();
        }
        if (tip === "spike") {
          // a long jabbing spike instead of a claw
          ctx.fillStyle = chitin(wx, wy, base + R * 0.62, cy, bone0, "#1e1008");
          ctx.strokeStyle = dark;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(wx, wy - R * 0.09);
          ctx.lineTo(base + R * 0.64, cy - s * R * 0.03);
          ctx.lineTo(wx, wy + R * 0.09);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (tip === "sprayer") {
          // a bulb with a nozzle and a bead of poison
          ctx.fillStyle = chitin(cx, cy - R * 0.15, cx, cy + R * 0.15, "#dbe86a", "#6b7a1a");
          ctx.strokeStyle = "#3e4610";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(cx, cy, R * 0.2, R * 0.15, 0, 0, TAU);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(cx + R * 0.15, cy - R * 0.05);
          ctx.lineTo(cx + R * 0.32, cy - R * 0.03);
          ctx.lineTo(cx + R * 0.32, cy + R * 0.03);
          ctx.lineTo(cx + R * 0.15, cy + R * 0.05);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          const t = (now / 900) % 1;
          ctx.fillStyle = `rgba(190,235,60,${0.4 + 0.6 * (1 - t)})`;
          ctx.beginPath();
          ctx.arc(cx + R * (0.35 + t * 0.05), cy, Math.max(0.8, R * 0.045), 0, TAU);
          ctx.fill();
        } else {
          // the claw: a fat glossy palm with a fixed finger and a moving one
          ctx.fillStyle = chitin(
            cx - R * 0.2,
            cy - s * R * 0.15,
            cx + R * 0.2,
            cy + s * R * 0.15,
            `hsl(${hue},50%,52%)`,
            limb1,
          );
          ctx.strokeStyle = dark;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(cx, cy, R * 0.25, R * 0.18, 0, 0, TAU);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = chitin(cx, cy, cx + R * 0.5, cy, limb0, "#1e1008");
          ctx.beginPath();
          ctx.moveTo(cx + R * 0.12, cy + s * R * 0.14);
          ctx.quadraticCurveTo(cx + R * 0.42, cy + s * R * 0.12, cx + R * 0.5, cy - s * R * 0.02);
          ctx.quadraticCurveTo(cx + R * 0.36, cy + s * R * 0.04, cx + R * 0.15, cy + s * R * 0.04);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          const oy = -s * open * R * 0.5;
          ctx.beginPath();
          ctx.moveTo(cx + R * 0.14, cy - s * R * 0.06);
          ctx.quadraticCurveTo(cx + R * 0.38, cy - s * R * 0.12 + oy * 0.6, cx + R * 0.47, cy - s * R * 0.04 + oy);
          ctx.quadraticCurveTo(cx + R * 0.3, cy + oy * 0.4, cx + R * 0.15, cy);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "rgba(255,255,255,0.3)";
          ctx.beginPath();
          ctx.ellipse(cx - R * 0.05, cy - s * R * 0.07, R * 0.1, R * 0.04, 0, 0, TAU);
          ctx.fill();
        }
      }
    }
    ctx.restore();
    // eyes and antennae on the head itself
    ctx.save();
    ctx.translate(H.x, H.y);
    ctx.rotate(h);
    // compound eyes: big on hunters and flyers, tiny on caterpillars (an inherited look gene)
    const eye = g.look?.eyes ?? 1;
    for (const s of [-1, 1]) {
      ctx.fillStyle = "#111";
      ctx.beginPath();
      ctx.ellipse(
        H.l * R * 0.18,
        s * H.w * R * (0.28 + 0.06 * eye),
        Math.max(1.2, 0.07 * R * eye),
        Math.max(1.2, 0.06 * R * eye),
        0,
        0,
        TAU,
      );
      ctx.fill();
      if (eye > 1.2) {
        ctx.fillStyle = "rgba(255,255,255,0.35)";
        ctx.beginPath();
        ctx.arc(H.l * R * 0.2, s * H.w * R * (0.28 + 0.06 * eye) - R * 0.02, Math.max(0.6, 0.025 * R * eye), 0, TAU);
        ctx.fill();
      }
    }
    {
      // antenna length is a gene: longer antennae notice foes from further away
      const al = P.antennae ?? 1;
      ctx.strokeStyle = dark;
      ctx.lineWidth = Math.max(1, R * 0.04);
      for (const s of [-1, 1]) {
        const w = Math.sin(now / 300 + s) * 0.1;
        if (hurt > 0.3 && s === 1) {
          ctx.beginPath();
          ctx.moveTo(H.l * R * 0.3, R * 0.12);
          ctx.lineTo(H.l * R * 0.3 + R * 0.2, R * 0.32);
          ctx.lineTo(H.l * R * 0.3 + R * 0.15, R * 0.55);
          ctx.stroke();
          continue;
        }
        ctx.beginPath();
        ctx.moveTo(H.l * R * 0.3, s * R * 0.12);
        ctx.quadraticCurveTo(
          H.l * R * 0.3 + R * 0.35 * al,
          s * (0.2 + (0.15 + w) * al) * R,
          H.l * R * 0.3 + R * 0.6 * al,
          s * (0.2 + (0.35 + w) * al) * R,
        );
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}
// Horn spread by count: one straight ahead, two in a V, three like a trident.
export function hornAngles(n) {
  return n === 1 ? [0] : n === 2 ? [-0.32, 0.32] : [-0.5, 0, 0.5];
}

// A still picture of a bug for cards: build it standing, then draw it facing up.
export function standingCreature(bug, R) {
  const c = new Creature(bug, 0, 0, -Math.PI / 2, R);
  return c;
}
export function bounds(c) {
  let x0 = 1e9,
    y0 = 1e9,
    x1 = -1e9,
    y1 = -1e9;
  for (const p of c.parts()) {
    x0 = Math.min(x0, p.x - p.r);
    y0 = Math.min(y0, p.y - p.r);
    x1 = Math.max(x1, p.x + p.r);
    y1 = Math.max(y1, p.y + p.r);
  }
  return { x0, y0, x1, y1 };
}
