// 1v1 bug fights between walking, wobbling bodies: brains aim (badly), legs carry them,
// and hits land on whichever body part the weapon actually touches.
import { D, T } from "./data.js";
import { rnd, rint, pick, seeded, clamp } from "./rng.js";
import { maxHp, strengthOf, massOf, radiusOf, recoverTime, hitDamage, hurtSpeedMul, legLoss, legSpeed, flipVulnOf, awarenessOf } from "./bug.js";
import { Creature, DT } from "./creature.js";
import { sfx } from "./audio.js";

const TAU = Math.PI * 2;
export const TEAM_TINTS = ["rgba(30,90,170,0.3)", "rgba(170,40,30,0.3)", "rgba(40,150,60,0.3)", "rgba(190,140,20,0.32)", "rgba(140,60,180,0.3)", "rgba(30,160,160,0.3)"];
export const TEAM_COLORS = ["#8ccfff", "#ff9a8a", "#9be39b", "#ffd66b", "#d4a6ff", "#7fe0d8"];
const SHOW_HITBOXES = typeof location !== "undefined" && location.search.includes("hitboxes");
const SHOW_WORDS = typeof location !== "undefined" && location.search.includes("words");
const angDiff = (a, b) => ((a - b + Math.PI * 3) % TAU) - Math.PI;
// ---------------------------------------------------------------- arena
export function genArena(seed, W = D.config.arenaW, H = D.config.arenaH) {
  const c = D.config, r = seeded(seed);
  const obs = [];
  const n = rint(0, 2, r) + Math.floor((W * H) / (190 * 190) / 2);
  let tries = 0;
  while (obs.length < n && tries++ < 200) {
    const rad = rnd(10, 18, r);
    const x = rnd(40, W - 40, r), y = rnd(80, H - 80, r);
    if (obs.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + rad + 45)) continue;
    const pts = Array.from({ length: 10 }, () => rnd(0.82, 1.08, r));
    obs.push({ x, y, r: rad, pts, rot: rnd(0, TAU, r), kind: r() < 0.3 ? "twig" : "pebble" });
  }
  const deco = [];
  for (let i = 0; i < 60; i++) deco.push({ x: rnd(0, W, r), y: rnd(0, H, r), r: rnd(1.5, 4.5, r), k: rint(0, 3, r), a: rnd(0, TAU, r) });
  const leaves = [];
  for (let i = 0; i < 6; i++) leaves.push({ x: rnd(0, W, r), y: rnd(0, H, r), a: rnd(0, TAU, r), s: rnd(14, 26, r) });
  return { seed, W, H, obs, deco, leaves, bg: null };
}

export function sandCanvas(map, scale) {
  const cv = document.createElement("canvas");
  cv.width = Math.ceil(map.W * scale); cv.height = Math.ceil(map.H * scale);
  const ctx = cv.getContext("2d");
  ctx.scale(scale, scale);
  const g = ctx.createRadialGradient(map.W / 2, map.H / 2, 20, map.W / 2, map.H / 2, Math.max(map.W, map.H) * 0.75);
  g.addColorStop(0, "#dcc9a0"); g.addColorStop(1, "#c4ad80");
  ctx.fillStyle = g; ctx.fillRect(0, 0, map.W, map.H);
  const cols = ["rgba(120,100,70,0.25)", "rgba(255,250,235,0.35)", "rgba(150,130,95,0.3)", "rgba(90,80,60,0.2)"];
  for (const d of map.deco) { ctx.fillStyle = cols[d.k]; ctx.beginPath(); ctx.ellipse(d.x, d.y, d.r, d.r * 0.7, d.a, 0, TAU); ctx.fill(); }
  for (const l of map.leaves || []) {
    ctx.save(); ctx.translate(l.x, l.y); ctx.rotate(l.a);
    ctx.fillStyle = "rgba(130,110,60,0.35)";
    ctx.beginPath(); ctx.ellipse(0, 0, l.s, l.s * 0.45, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = "rgba(90,70,40,0.35)"; ctx.beginPath(); ctx.moveTo(-l.s, 0); ctx.lineTo(l.s, 0); ctx.stroke();
    ctx.restore();
  }
  return cv;
}

export function drawStone(ctx, o) {
  ctx.save(); ctx.translate(o.x, o.y);
  ctx.fillStyle = "rgba(50,35,15,0.25)";
  ctx.beginPath(); ctx.ellipse(o.r * 0.15, o.r * 0.2, o.r * 1.05, o.r, 0, 0, TAU); ctx.fill();
  if (o.kind === "twig") {
    ctx.rotate(o.rot);
    ctx.fillStyle = "#8a6038"; ctx.beginPath(); ctx.arc(0, 0, o.r, 0, TAU); ctx.fill();
    ctx.strokeStyle = "rgba(60,35,15,0.6)"; ctx.lineWidth = 2;
    for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.arc(0, 0, o.r * i / 4, 0, TAU); ctx.stroke(); }
  } else {
    const k = o.pts.length;
    const gr = ctx.createRadialGradient(-o.r * 0.35, -o.r * 0.4, 2, 0, 0, o.r * 1.1);
    gr.addColorStop(0, "#b3aa9b"); gr.addColorStop(1, "#7d7468");
    ctx.fillStyle = gr; ctx.beginPath();
    for (let i = 0; i <= k; i++) { const a = (i / k) * TAU + o.rot, rr = o.r * o.pts[i % k]; i ? ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(50,40,30,0.5)"; ctx.lineWidth = 2; ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- brains
// A brain picks where the bug wants to go. Bugs try, but they're clumsy: they aim late,
// drift off line and overshoot.
export function brain(c, dt, enemy, bounds, calm = 1) {
  const g = c.g;
  const ai = c.ai || (c.ai = { heading: c.heading(), t: 0, hopT: rnd(0.4, 1.2), dir: Math.random() < 0.5 ? 1 : -1, wingT: rnd(2, 4), err: 0, aim: c.heading() });
  ai.t -= dt;
  // clumsiness: a wandering aiming error
  ai.err += rnd(-1, 1) * dt * 3; ai.err *= 1 - dt * 0.6; ai.err = clamp(ai.err, -0.9, 0.9);
  const x = c.x, y = c.y;
  const toE = enemy ? Math.atan2(enemy.y - y, enemy.x - x) : null;
  const dE = enemy ? Math.hypot(enemy.x - x, enemy.y - y) : 1e9;
  // a shadow overhead: run! (zigzaggers zigzag, leapers leap, everyone else just bolts)
  if (enemy?.isShadow) {
    let away = Math.atan2(y - enemy.y, x - enemy.x) + ai.err * 0.6;
    // don't flee into a wall: near an edge, veer along it toward open ground
    const m = c.R * 3, edge = x < bounds.x0 + m || x > bounds.x1 - m || y < bounds.y0 + m || y > bounds.y1 - m;
    if (edge) away += angDiff(Math.atan2((bounds.y0 + bounds.y1) / 2 - y, (bounds.x0 + bounds.x1) / 2 - x), away) * 0.65;
    if (g.escape === "zigzag") { ai.zz = (ai.zz || 0) - dt; if (ai.zz <= 0) { ai.zz = rnd(0.15, 0.3); ai.zig = -(ai.zig || 1); } away += ai.zig * 0.6; }
    if (g.escape === "leapaway" || g.parts?.hindLegs === "jumper") { ai.pieceCd = (ai.pieceCd || 0) - dt; if (ai.pieceCd <= 0) { ai.pieceCd = rnd(1.3, 2.2); const sp = Math.max(70, D.config.speeds[g.speed]) * (g.parts?.hindLegs === "jumper" ? 1.3 + 0.5 * (g.hind || 1) : 0.9); c.impulse(Math.cos(away) * sp, Math.sin(away) * sp); c.leapT = 0.3; c.hop = 1; } }
    c.dashing = true; ai.aim = away; c.intent = { ang: away, thr: calm };
    return;
  }
  // reflexes: what it does when a foe gets close
  ai.rxCd = (ai.rxCd || 0) - dt;
  const rx = g.reflex || "calm";
  if (rx !== "calm" && rx !== "kick" && enemy && !enemy.isGoal && !ai.rxT && ai.rxCd <= 0 && dE < c.R * 3.2 + (enemy.r || 0) * 2.2) {
    ai.rxT = { thrash: 1.2, curl: 1.6, bolt: 0.9, rear: 1.3, turn: 1.8 }[rx]; ai.rxCd = ai.rxT + 2.5; c.curlUsed = false;
    if (c.inFight && c.say) c.say({ thrash: "thrashes!", curl: "curls up", bolt: "bolts!", rear: "rears up" }[rx]);
  }
  c.thrash = c.curled = c.bolting = c.braced = false;
  if (ai.rxT > 0) {
    ai.rxT = Math.max(0, ai.rxT - dt);
    if (ai.rxT === 0) ai.rxT = 0;
    const h = c.heading();
    if (rx === "thrash") {
      c.thrash = true;
      ai.flail = (ai.flail || 0) - dt;
      if (ai.flail <= 0) { ai.flail = rnd(0.12, 0.25); ai.flailDir = Math.random() < 0.5 ? -1 : 1; }
      c.wOm += rnd(-40, 40);
      c.intent = { ang: h + ai.flailDir * 1.6, thr: 0.5 };
    } else if (rx === "curl") {
      c.curled = true; c.intent = { ang: h, thr: 0 };
    } else if (rx === "turn") {
      // swing the rear toward the foe, so stingers and sprays face it
      c.intent = { ang: toE + Math.PI, thr: 0.12 };
    } else if (rx === "bolt") {
      c.bolting = true; c.intent = { ang: toE + Math.PI + ai.err * 0.5, thr: 1 };
    } else {
      c.braced = true; c.wOm *= 0.7; c.wTh *= 0.9;
      c.intent = { ang: toE, thr: 0 };
    }
    ai.aim = c.intent.ang;
    c.hop = Math.max(0, (c.hop || 0) - dt * 3);
    return;
  }
  let ang = c.heading(), thr = 1;
  // aggression: how hard it pulls toward the enemy (mild drifts that way, savage beelines)
  let aggro = enemy ? (enemy.isGoal ? 0.7 : D.config.aggressionPull[g.aggression || 1]) : 0;
  if (enemy?.isPrey && !c.isPrey) aggro = Math.max(aggro, 0.6);  // a cricket in sight: even a mild bug goes for it
  // a foe that is down (flipped, webbed, stunned or held) draws a bug in, if it has any fight in it at all
  if (enemy && (enemy.flipped || enemy.webT > 0 || enemy.stunT > 0 || enemy.heldBy) && aggro > 0.1) aggro = Math.min(1, aggro + 0.35);
  const lean = (a, k = aggro) => (enemy ? a + angDiff(toE, a) * k : a);
  // Behavior pieces: when a foe is sensed, a mild bug uses its Escape and a pushier one its Approach (if it has one);
  // otherwise it just wanders its own way (its movement style). Each piece is inherited on its own.
  const foe = enemy && !enemy.isGoal ? enemy : null;
  let piece = null;
  ai.escT = (ai.escT || 0) - dt; ai.pieceCd = (ai.pieceCd || 0) - dt;
  if (foe) {
    const close = dE < c.R * 4.5 + (foe.r || 0);
    if (g.escape && g.escape !== "noescape" && aggro < 0.3 && (close || ai.escT > 0)) piece = "escape";
    else if (g.approach && g.approach !== "noapproach" && aggro >= 0.3) piece = "approach";
  }
  if (piece === "escape") {
    if (ai.escT <= 0) ai.escT = rnd(0.8, 1.5);   // once it starts running, it keeps going a moment
    const away = toE + Math.PI;
    switch (g.escape) {
      case "runaway": ang = away + ai.err * 0.4; thr = 1; c.dashing = true; break;
      case "zigzag": ai.zz = (ai.zz || 0) - dt; if (ai.zz <= 0) { ai.zz = rnd(0.18, 0.32); ai.zig = -(ai.zig || 1); } ang = away + ai.zig * 0.8; thr = 1; c.dashing = true; break;
      case "freeze": ang = c.heading(); thr = 0; c.dashing = false; ai.escT = Math.min(ai.escT, 0.3); break;
      case "leapaway":
        ang = away; thr = 0.4;
        if (ai.pieceCd <= 0 && !c.flipped) {
          ai.pieceCd = rnd(1.2, 2);
          const sp = Math.max(70, D.config.speeds[g.speed]) * (g.parts?.hindLegs === "jumper" ? 1.3 + 0.5 * (g.hind || 1) : 0.9) * calm;
          const a = away + rnd(-0.6, 0.6);
          c.impulse(Math.cos(a) * sp, Math.sin(a) * sp); c.leapT = 0.3; c.hop = 1;
          if (c.inFight) sfx("hop", 0.12);
        }
        break;
    }
  } else if (piece === "approach") {
    const gap = dE - (foe.r || 0) - c.R;
    c.dashing = false;
    switch (g.approach) {
      case "beeline": ang = toE; thr = 1; break;
      case "sprint":
        ai.runT = (ai.runT ?? 0.4) - dt;
        if (ai.runT <= 0) { ai.running = !ai.running; ai.runT = ai.running ? rnd(0.4, 0.8) : rnd(0.12, 0.3); if (ai.running) ai.heading = toE + rnd(-0.3, 0.3); }
        ang = ai.heading; thr = ai.running ? 1 : 0.05; c.dashing = ai.running;
        break;
      case "stalk": {
        // creep, freezing while watched or while the prey moves; pounce when close and lined up
        if (ai.rearArmed === undefined) { const P = g.parts, tf = P?.segs[P.segs.length - 1]?.feat; ai.rearArmed = ["jaws", "none", "plate", "sprayer"].includes(P?.head.kind) && P?.arms === "none" && ["stinger", "forceps", "bombardier", "acid", "spikes"].includes(tf); }
        const face = ai.rearArmed ? toE + Math.PI : toE;
        const watched = foe.heading && Math.abs(angDiff(foe.heading(), toE + Math.PI)) < 0.7;
        const ev = foe.vel ? foe.vel() : { x: 0, y: 0 }, moving = Math.hypot(ev.x, ev.y) > 25;
        if (gap < c.R * 2.4 && ai.pieceCd <= 0 && Math.abs(angDiff(face, c.heading())) < 0.5) {
          ai.pieceCd = rnd(1.4, 2.2);
          const sp = Math.max(90, D.config.speeds[g.speed]) * 3 * calm;
          c.impulse(Math.cos(toE) * sp, Math.sin(toE) * sp); c.lungeT = 0.35;
          if (c.inFight) sfx("hop", 0.15);
        }
        ang = face + (watched || moving ? Math.sin(performance.now() / 260 + c.R) * 0.25 : 0);
        thr = ai.pieceCd > 1 ? 0.05 : watched || moving ? 0.02 : 0.32;
        break;
      }
      case "rush":
        ai.rushT = (ai.rushT || 0) - dt; ai.backT = (ai.backT || 0) - dt;
        if (gap < c.R * 5 && ai.rushT <= -1.2 && ai.backT <= 0) ai.rushT = rnd(0.45, 0.7);
        if (ai.rushT > 0) { ang = toE; thr = 1; c.dashing = true; if (ai.rushT < dt * 2) ai.backT = rnd(0.8, 1.4); }
        else if (ai.backT > 0) { ang = toE + Math.PI; thr = 0.35; }
        else { ang = toE; thr = 0.02; }
        break;
      case "circle":
        // orbit at a distance, then dive straight in
        ai.diveT = (ai.diveT || 0) - dt;
        if (ai.diveT <= -rnd(1.5, 2.5) && gap < c.R * 7) ai.diveT = rnd(0.4, 0.6);
        if (ai.diveT > 0) { ang = toE; thr = 1; c.dashing = true; }
        else { ang = toE + (ai.dir || 1) * (gap > c.R * 4 ? 1.1 : 1.6); thr = 0.8; }
        break;
    }
  }  if (!piece && ai.lastPiece && g.move !== "darter") c.dashing = false;  // done chasing or fleeing: back to its normal pace
  ai.lastPiece = piece;
  if (!piece) switch (g.move) {
    case "scuttle":
      if (ai.t <= 0) {
        ai.t = rnd(0.4, 1.1);
        ai.heading = lean(ai.heading + rnd(-2, 2));
        ai.s = Math.random() < 0.15 * (1 - aggro) ? 0.1 : rnd(0.5, 1);
      }
      ang = ai.heading; thr = ai.s ?? 1;
      break;
    case "bouncer": {
      if (ai.t <= 0) { ai.t = rnd(1.5, 3); ai.heading += rnd(-0.15, 0.15); if (Math.random() < 0.35) ai.sniffT = rnd(0.25, 0.6); }
      // now and then an ant stops to sweep its antennae, then carries on
      if (ai.sniffT > 0) { ai.sniffT -= dt; thr = 0.03; }
      // its straight line bends toward the enemy as fast as its temper allows
      if (enemy) ai.heading += angDiff(toE, ai.heading) * Math.max(0.25, aggro) * dt * 2;
      const H = c.nodes[0], m = c.R * 1.2;
      if ((H.x < bounds.x0 + m && Math.cos(ai.heading) < 0) || (H.x > bounds.x1 - m && Math.cos(ai.heading) > 0)) ai.heading = Math.PI - ai.heading;
      if ((H.y < bounds.y0 + m && Math.sin(ai.heading) < 0) || (H.y > bounds.y1 - m && Math.sin(ai.heading) > 0)) ai.heading = -ai.heading;
      ang = ai.heading;
      break;
    }
    case "hopper":
      thr = 0.25;
      ang = lean(ai.heading);
      ai.hopT -= dt;
      if (ai.hopT <= 0 && !c.flipped) {
        ai.hopT = rnd(0.7, 1.4);
        // aims its jump at the enemy as hard as its temper says, but jumps full strength: it often sails right past
        const a = lean(rnd(0, TAU)) + rnd(-0.3, 0.3);
        const sp = D.config.speeds[g.speed] * (0.8 + 0.35 * (g.hind || 1));
        c.impulse(Math.cos(a) * sp, Math.sin(a) * sp);
        ai.heading = a; c.hop = 1; c.leapT = 0.3;
        if (c.inFight) sfx("hop", 0.12);
      }
      break;
    case "chaser": {
      // a hunter runs in sprints and stops to re-aim, like a tiger beetle (they go nearly blind at full speed)
      ai.runT = (ai.runT ?? rnd(0.3, 0.7)) - dt;
      if (ai.runT <= 0) { ai.running = !ai.running; ai.runT = ai.running ? rnd(0.4, 0.8) : rnd(0.12, 0.3); if (ai.running) ai.heading = lean(ai.heading + rnd(-0.8, 0.8), Math.min(1, aggro + 0.35)); }
      ang = ai.heading; thr = ai.running ? 1 : 0.05; c.dashing = ai.running && !!enemy && !enemy.isGoal;
      break;
    }
    case "stalker": {
      // creeps toward prey, freezing whenever it turns this way; sways while frozen; pounces when close.
      // A bug whose only weapon is on its rear stalks the same way, then turns and backs into its prey.
      ai.pounceCd = (ai.pounceCd || 0) - dt;
      if (ai.rearArmed === undefined) { const P = g.parts, tf = P?.segs[P.segs.length - 1]?.feat; ai.rearArmed = ["jaws", "none", "plate", "sprayer"].includes(P?.head.kind) && P?.arms === "none" && ["stinger", "forceps", "bombardier", "acid", "spikes"].includes(tf); }
      if (enemy && !enemy.isGoal) {
        const face = ai.rearArmed ? toE + Math.PI : toE;
        const eh = enemy.heading ? enemy.heading() : 0, watched = Math.abs(angDiff(eh, toE + Math.PI)) < 0.7;
        const ev = enemy.vel ? enemy.vel() : { x: 0, y: 0 }, moving = Math.hypot(ev.x, ev.y) > 25;
        const gap = dE - (enemy.r || 0) - c.R;
        if (gap < c.R * 2.4 && ai.pounceCd <= 0 && Math.abs(angDiff(face, c.heading())) < 0.5) {
          // pounce: a burst straight at the prey (and the arms shoot out, if it has grabbing arms)
          ai.pounceCd = rnd(1.4, 2.2);
          const sp = Math.max(90, D.config.speeds[g.speed]) * 3 * calm;
          c.impulse(Math.cos(toE) * sp, Math.sin(toE) * sp); c.lungeT = 0.35;
          if (c.inFight) sfx("hop", 0.15);
        }
        ang = face + (watched || moving ? Math.sin(performance.now() / 260 + c.R) * 0.25 : 0);
        thr = ai.pounceCd > 1 ? 0.05 : watched || moving ? 0.02 : 0.32;
      } else {
        if (ai.t <= 0) { ai.t = rnd(1.2, 2.5); ai.heading += rnd(-1, 1); ai.creep = Math.random() < 0.5; }
        ang = ai.heading; thr = ai.creep ? 0.3 : 0.02;
      }
      break;
    }
    case "scurrier": {
      // bursts and stops, preferring the walls; zigzags away when something comes close
      ai.runT = (ai.runT ?? rnd(0.2, 0.6)) - dt; ai.zig ||= 1;
      const threat = enemy && !enemy.isGoal && dE < 95;
      if (ai.runT <= 0) { ai.running = threat || !ai.running; ai.runT = ai.running ? rnd(0.35, 1.1) : rnd(0.25, 0.9); ai.zig = (ai.zig || 1) * -1; }
      if (threat) { ang = toE + Math.PI + ai.zig * 0.7; ai.running = true; }
      else {
        const dl = x - bounds.x0, dr = bounds.x1 - x, dtp = y - bounds.y0, db = bounds.y1 - y, m = Math.min(dl, dr, dtp, db);
        let nx = 0, ny = 0;
        if (m === dl) nx = -1; else if (m === dr) nx = 1; else if (m === dtp) ny = -1; else ny = 1;
        if (ai.t <= 0) { ai.t = rnd(2, 5); if (Math.random() < 0.5) ai.dir *= -1; }
        ang = m > c.R * 3 ? lean(Math.atan2(ny, nx) + rnd(-0.3, 0.3), aggro) : Math.atan2(nx * ai.dir, -ny * ai.dir);
        ai.hugging = m < c.R * 3;
      }
      thr = ai.running ? 1 : 0.02; c.dashing = ai.running;
      break;
    }
    case "ambusher": {
      // sits and waits; rushes prey that wanders close; then backs off and waits again
      ai.rushT = (ai.rushT || 0) - dt; ai.backT = (ai.backT || 0) - dt;
      if (enemy && !enemy.isGoal && dE < c.R * 6 + (enemy.r || 0) && ai.rushT <= -1.2 && ai.backT <= 0) { ai.rushT = rnd(0.45, 0.7); }
      if (ai.rushT > 0) { ang = toE; thr = 1; c.dashing = true; if (ai.rushT < dt * 2) ai.backT = rnd(0.8, 1.4); }
      else if (ai.backT > 0 && enemy) { ang = toE + Math.PI; thr = 0.35; c.dashing = false; }
      else {
        c.dashing = false;
        if (ai.t <= 0) { ai.t = rnd(2.5, 5); ai.heading += rnd(-1.4, 1.4); ai.creep = Math.random() < 0.3; }
        ang = enemy && !enemy.isGoal ? toE : ai.heading; thr = enemy?.isGoal ? 0.6 : ai.creep ? 0.4 : 0.02;
      }
      break;
    }
    case "hider":
      // runs in short bursts when a foe gets close, then goes back to wandering for a while
      ai.fleeCd = (ai.fleeCd || 0) - dt;
      if (enemy && !enemy.isGoal && dE < 130 && ai.fleeCd <= 0 && !(ai.fleeT > 0)) { ai.fleeT = rnd(1, 1.6); ai.fleeCd = ai.fleeT + rnd(2.5, 4); }
      if (ai.fleeT > 0 && enemy) {
        ai.fleeT -= dt;
        ang = lean(toE + Math.PI + ai.dir * 0.3, aggro * 0.5);
      } else {
        ai.fleeT = 0;
        if (ai.t <= 0) { ai.t = rnd(0.8, 1.6); ai.heading += rnd(-1.5, 1.5); }
        ang = lean(ai.heading, aggro * 0.6); thr = 0.5;
      }
      break;
    case "darter":
      // sits, then dashes; an aggressive darter dashes at its foe
      ai.dartT = (ai.dartT ?? rnd(0.3, 1)) - dt;
      if (ai.dartT <= 0) {
        if (c.dashing) { c.dashing = false; ai.dartT = rnd(0.6, 1.5); }
        else { c.dashing = true; ai.dartT = rnd(0.3, 0.5); ai.heading = lean(rnd(0, TAU)) + rnd(-0.25, 0.25); }
      }
      ang = c.dashing ? ai.heading : enemy ? lean(c.heading(), aggro * 0.5) : c.heading();
      thr = c.dashing ? 1 : 0.04;
      break;
    case "lurker":
      // holds still and watches; turns to face anything close, and creeps now and then
      if (ai.t <= 0) { ai.t = rnd(1, 2.5); ai.creep = Math.random() < 0.3; ai.heading += rnd(-1, 1); }
      // a foe in sight gets stalked: it creeps toward it, then the arms do the rest
      ang = enemy && dE < 170 ? toE : ai.heading;
      thr = enemy && dE < 170 ? 0.3 + aggro * 0.3 : ai.creep ? 0.35 : 0.03;
      break;
    case "flyer":
      // short wavering flights, then a rest on the ground; a fierce flyer flies at its foe
      ai.flyT = (ai.flyT ?? rnd(0.3, 1)) - dt;
      if (ai.flyT <= 0) { c.flying = !c.flying; ai.flyT = c.flying ? rnd(0.7, 1.5) : rnd(0.5, 1.3); if (c.flying) ai.heading = lean(ai.heading + rnd(-1.5, 1.5)); }
      ang = (c.flying ? lean(ai.heading, aggro * 0.8) : ai.heading) + Math.sin(performance.now() / 180 + c.R) * 0.6;
      thr = c.flying ? 1 : 0.1;
      if (c.flying) c.hop = 1;
      break;
    case "crawler":
      // drags itself along in long, lazy curves
      if (ai.t <= 0) { ai.t = rnd(2, 4); ai.turnRate = rnd(-0.4, 0.4); }
      ai.heading += (ai.turnRate || 0) * dt;
      ang = lean(ai.heading, aggro * 0.3); thr = 0.45 + 0.4 * Math.max(0, Math.sin(performance.now() / 420 + c.R));  // crawls in surges
      break;
    case "hugger": {
      const dl = x - bounds.x0, dr = bounds.x1 - x, dt_ = y - bounds.y0, db = bounds.y1 - y;
      const m = Math.min(dl, dr, dt_, db);
      if (ai.t <= 0) { ai.t = rnd(4, 8); if (Math.random() < 0.5) ai.dir *= -1; }
      let nx = 0, ny = 0;
      if (m === dl) nx = -1; else if (m === dr) nx = 1; else if (m === dt_) ny = -1; else ny = 1;
      const along = Math.atan2(nx * ai.dir, -ny * ai.dir);
      ang = m > c.R * 2 ? Math.atan2(ny, nx) : along;
      ai.hugging = true;
      // an aggressive wall crawler leaves the wall to go after a foe that comes near
      if (enemy && dE < 70 + aggro * 90 && aggro > 0.3) { ang = lean(ang, Math.min(1, aggro + 0.2)); ai.hugging = false; }
      break;
    }
  }
  // pauses: now and then a bug just stops for a moment, unless it's hunting a foe up close or the style already stops
  ai.pauseCd = (ai.pauseCd ?? rnd(1, 5)) - dt;
  if (ai.pauseT > 0) { ai.pauseT -= dt; thr = 0.02; }
  else if (ai.pauseCd <= 0) {
    ai.pauseCd = rnd(3, 7);
    const hunting = !!piece || (enemy && !enemy.isGoal && dE < 120 && aggro > 0.4);
    if (!hunting && !["hopper", "darter", "flyer", "lurker", "stalker", "scurrier", "ambusher", "chaser"].includes(g.move)) ai.pauseT = enemy?.isGoal ? rnd(0.3, 0.8) : rnd(0.6, 2);
  }
  // a long body with no foe in sense winds about in slow curves and coils
  if (c.serpent && !enemy) {
    if (ai.t <= 0) { ai.t = rnd(1.5, 3.5); ai.coil = rnd(-1.3, 1.3); }
    ai.heading += (ai.coil || 0) * dt; ang = ai.heading; thr = Math.max(thr, 0.6);
  }
  // look ahead: steer off walls and stones instead of ploughing into them
  if (!ai.hugging && g.move !== "bouncer") {
    const H = c.nodes[0], look = c.R * 2.6, m = c.R * 1.4;
    const px = H.x + Math.cos(ang) * look, py = H.y + Math.sin(ang) * look;
    let block = px < bounds.x0 + m || px > bounds.x1 - m || py < bounds.y0 + m || py > bounds.y1 - m;
    if (!block && c.ring && Math.hypot(px - c.ring.x, py - c.ring.y) > c.ring.r - m * 0.6) block = true;
    if (!block && c.obs) for (const o of c.obs) if (Math.hypot(px - o.x, py - o.y) < o.r + c.R * 0.8) { block = true; break; }
    if (block) {
      const cx = c.ring ? c.ring.x : (bounds.x0 + bounds.x1) / 2, cy = c.ring ? c.ring.y : (bounds.y0 + bounds.y1) / 2;
      ang += angDiff(Math.atan2(cy - y, cx - x), ang) * 0.7;
      thr *= 0.45;
      if (g.move === "scuttle" || g.move === "hider") ai.heading = ang;
    }
  }
  ai.hugging = false;
  // stuck: pushing hard but going nowhere for a while, so pick a new way out
  const v = c.vel();
  if (thr > 0.5 && Math.hypot(v.x, v.y) < 12) ai.stuck = (ai.stuck || 0) + dt; else ai.stuck = 0;
  if (ai.stuck > 0.8) { ai.stuck = 0; ai.heading = enemy?.isGoal ? toE + (Math.random() < 0.5 ? -1 : 1) * rnd(0.9, 1.5) : c.heading() + Math.PI + rnd(-0.8, 0.8); ai.aim = ai.heading; ai.err = 0; }
  if (ai.stuck > 0.4) { ang = c.heading() + Math.PI * 0.6 * ai.dir; thr = 0.6; }
  if (enemy && aggro > 0.4 && Math.abs(angDiff(toE, c.heading())) < 0.6) thr = Math.max(thr, 0.6 + aggro * 0.4);
  // the aim drifts; a hunting bug gets the general idea but rarely lines up cleanly
  ai.aim += angDiff(ang + ai.err, ai.aim) * Math.min(1, dt * 4);
  // never let a bad number through: a broken heading would teleport the bug (and anything it bumps) to nowhere
  if (!isFinite(ai.aim)) ai.aim = c.heading();
  if (!isFinite(ai.heading)) ai.heading = c.heading();
  c.intent = { ang: ai.aim, thr: isFinite(thr) ? thr * calm : 0 };
  // jumping legs: every few seconds, a darting leap the way the bug is trying to go
  if (g.parts?.hindLegs === "jumper" && g.move !== "hopper" && !c.flipped) {
    ai.leapCd = (ai.leapCd ?? rnd(0.8, 2.5)) - dt;
    if (ai.leapCd <= 0 && c.intent.thr > 0.15) {
      ai.leapCd = rnd(2, 3.8);
      const a = c.intent.ang + rnd(-0.2, 0.2), sp = Math.max(60, D.config.speeds[g.speed]) * (1.3 + 0.5 * (g.hind || 1));
      c.impulse(Math.cos(a) * sp, Math.sin(a) * sp); c.leapT = 0.36; c.hop = 1;
      if (c.inFight) sfx("hop", 0.12);
    }
  }
  // wings: a flutter now and then on top of everything else
  if (g.parts && g.parts.segs[0]?.feat === "wings") {
    ai.wingT -= dt;
    if (ai.wingT <= 0 && !c.flipped) {
      ai.wingT = rnd(2.5, 4.5);
      // flutter away from a nearby foe, or at it if the bug is spoiling for a fight
      const a = enemy && dE < 140 ? (aggro > 0.4 ? toE : toE + Math.PI) + rnd(-0.5, 0.5) : rnd(0, TAU), sp = Math.max(D.config.speeds[g.speed], 60) * 2.4;
      c.impulse(Math.cos(a) * sp, Math.sin(a) * sp); c.hop = 1;
    }
  }
  c.hop = Math.max(0, (c.hop || 0) - dt * 3);
}

// ---------------------------------------------------------------- fight
let uid = 0;
const PREY = 99;  // the team number crickets are on in a hunt
function makeBodies(bug, team, x, y, facing) {
  const g = bug.genes;
  const R = radiusOf(g);
  const c = new Creature(bug, x, y, facing, R);
  const full = maxHp(g);
  Object.assign(c, {
    id: uid++, team, swarm: false, m: massOf(g), r: R,
    hp: full, hpMax: full, hurt: 0, dead: false, out: false,
    flipT: 0, recoverT: 0, immune: 0, stunT: 0, holding: null, heldBy: null, holdT: 0, holdType: null, heldLeg: -1, squirmT: 0, biteT: 0,
    poisonT: 0, webT: 0, flash: 0, lungeT: 0, cd: rnd(0.3, 0.8), sprayCd: rnd(0.5, 1.5), webCd: rnd(1, 2.5), boomCd: rnd(0.5, 1.5), hop: 0, inFight: true,
  });
  return [c];
}
export class Fight {
  // bugs: one bug per team (two for a duel, four for a free-for-all, many for the sandbox)
  constructor(map, bugs, opts = {}) {
    this.map = map;
    const n = bugs.length, W = map.W, H = map.H;
    // sumo: a ring in the middle of the sand; first one out (or pinned) loses, and every weapon is foam-padded
    this.sumo = !!opts.sumo;
    this.ring = this.sumo ? { x: W / 2, y: H / 2, r: Math.min(W, H) * 0.4 } : null;
    // races: a long track left to right; "lanes" walls each bug into its own channel
    this.race = opts.race || null;
    this.padded = this.sumo || !!this.race;
    this.pull = this.race === "pull";   // weight pulling: a lane event where each bug hauls a sled
    if (this.pull) this.finishX = W - 150;  // far enough from the wall that a sled on its rope can actually cross
    this.finishX = W - 70; this.finishOrder = [];
    const laneH = H / n;
    this.sides = bugs.map((bug, i) => {
      let x, y, f;
      if (this.race) { x = this.pull ? 90 : 34; y = (i + 0.5) * laneH; f = 0; }
      else if (opts.stomp) { x = W / 2; y = H / 2; f = rnd(0, TAU); }
      else if (this.sumo) { const a = (i / n) * TAU + Math.PI / 2, rr = this.ring.r * 0.5; x = W / 2 + Math.cos(a) * rr; y = H / 2 + Math.sin(a) * rr; f = a + Math.PI; }
      else if (n === 2) { x = W / 2; y = i === 0 ? H - 45 : 45; f = i === 0 ? -Math.PI / 2 : Math.PI / 2; }
      else { const a = (i / n) * TAU + Math.PI / 4, rr = Math.min(W, H) * 0.36; x = W / 2 + Math.cos(a) * rr; y = H / 2 + Math.sin(a) * rr; f = a + Math.PI; }
      return { bug, bodies: makeBodies(bug, i, x, y, f + (this.race ? rnd(-0.15, 0.15) : rnd(-0.5, 0.5))), taken: 0, struck: 0, dealt: 0 };
    });
    this.all = this.sides.flatMap((s) => s.bodies);
    // Stompathon: one bug, and a giant shoe that keeps coming down, faster every time
    this.stomp = !!opts.stomp;
    if (this.stomp) { this.stompN = 0; this.survived = 0; this.shoe = null; this.shoeWait = 1.2; }
    // a cricket hunt: crickets (prey) scattered in the middle; the contestants are padded against each other
    this.hunt = !!opts.hunt;
    if (this.hunt) {
      for (const s of this.sides) { s.kills = 0; s.killT = 999; }
      this.prey = (opts.prey || []).map((bug) => { const c = makeBodies(bug, PREY, W / 2 + rnd(-0.22, 0.22) * W, H / 2 + rnd(-0.22, 0.22) * H, rnd(0, TAU))[0]; c.isPrey = true; return c; });
      this.all = this.all.concat(this.prey);
    }
    for (const b of this.all) {
      b.say = (s) => this.text(b.x, b.y - b.r - 14, s, "#e8e0ff");  // (sumo bugs don't know the ring is there: they can wander right out)
      if (this.race) {
        const y0 = b.team * laneH;
        b.lane = this.race !== "open" ? { y0, y1: y0 + laneH } : null;
        if (this.pull) b.sled = { x: b.x - b.R * 3.6, y: b.y, moving: 0 };
        b.goal = { isGoal: true, x: W + 80, y: y0 + laneH / 2, r: 0 };
      }
    }
    this.t = 0; this.afterT = 0;
    this.parts = []; this.texts = []; this.globs = [];
    this.hitCd = new Map();
    this.over = false; this.result = null;
    this.firstHit = null;
    this.shake = 0;
    this.quiet = !!opts.quiet;
    this.bounds = { x0: 0, y0: 0, x1: map.W, y1: map.H };
  }

  soft(b) { return this.padded || (this.hunt && !b.isPrey); }
  hpOf(team) { return this.sides[team].bodies.reduce((s, b) => s + Math.max(0, b.hp), 0); }
  // status words are off by default: the bugs should be read, not labelled (?words turns them on)
  text(x, y, s, col) { if (SHOW_WORDS) this.texts.push({ x, y, s, col, t: 0 }); }
  first(team) { if (this.firstHit == null) this.firstHit = team; }

  damage(b, halves, kind = "hit", src = null) {
    if (b.dead || halves <= 0) return;
    const side = this.sides[b.team];   // (crickets in a hunt belong to no side)
    if (side) side.struck += halves;
    if (src != null && src !== b.team && this.sides[src]) this.sides[src].dealt += halves;
    b.hp -= halves; if (side) side.taken += halves;
    b.hurt = clamp(1 - b.hp / b.hpMax, 0, 1);
    b.flash = 1;
    if (b.hp <= 0) {
      b.hp = 0; b.dead = true;
      if (b.heldBy) this.release(b);
      sfx("squelch");
      this.shake = Math.max(this.shake, 5);
      for (let i = 0; i < 18; i++) { const a = rnd(0, TAU), s = rnd(40, 160); this.parts.push({ x: b.x, y: b.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.4, 0.8), t: 0, r: rnd(1.5, 4), col: `hsl(${b.bug.hue},50%,${rint(30, 60)}%)` }); }
    }
  }

  flip(b, by) {
    if (b.flipped || b.immune > 0 || b.dead || b.out) return;
    if (b.heldBy) this.release(b);
    const st = (this.stats ||= { me: {}, foe: {} });
    const fk = by ? by.team : b.team; st[fk] ||= {}; st[fk].flips = (st[fk].flips || 0) + 1;
    b.flipped = true; b.flipT = 0; b.downT = this.downTime(b, by, 3);
    this.text(b.x, b.y - b.r - 14, "FLIPPED!", "#ffd66b");
    sfx("flip");
    this.shake = Math.max(this.shake, 3);
  }

  // One shared knockdown timer for flips, webs, flashes and holds: a bigger attacker keeps a smaller
  // victim down longer, plus a random -1 to +3 seconds rolled once when it lands.
  downTime(b, by, base = 3) {
    const size = by ? clamp(((by.R || by.r) - b.R) / b.R * 3, -1.5, 2) : 0;
    return Math.max(1, base + size + rnd(-1, 3));
  }

  poison(b, src = null) {
    if (b.dead) return;
    b.poisonFrom = src;
    if (b.poisonT <= 0) this.text(b.x, b.y - b.r - 14, "poisoned", "#b5e14a");
    b.poisonT = D.config.poisonDelay;
  }

  severLeg(b, li, why = "leg torn off!") {
    const l = b.legs[li];
    if (this.soft(b) || b.swarm || !l || !l.alive) return false;
    l.alive = false;
    this.text(b.x, b.y - b.r - 14, why, "#ffb3a0");
    sfx("bigHit");
    const a = b.legAttach(l);
    this.parts.push({ leg: true, x: (a.x + l.fx) / 2, y: (a.y + l.fy) / 2, vx: (l.fx - a.x) * 3, vy: (l.fy - a.y) * 3, life: 1.6, t: 0, r: (l.upper + l.lower) * b.R * 0.4, a: rnd(0, TAU), col: `hsl(${b.bug.hue},45%,20%)` });
    return true;
  }

  release(b) {
    const a = b.heldBy;
    if (!a) return;
    a.holding = null; a.cd = Math.max(a.cd, 1.4); a.gripCd = 1.2; a.biteT = undefined;
    b.heldBy = null; b.holdType = null; b.immune = Math.max(b.immune, 0.4);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    b.impulse(Math.cos(ang) * 90, Math.sin(ang) * 90);
  }

  // One hit kills. A strike that lands on a leg takes the leg; on an armored segment it cracks
  // the armor off; on a plated head from the front it glances away; anywhere else on the body, the bug pops.
  // (The hearts and damage code above stays, unused, in case we go back to it.)
  // A clear "that landed" mark: an expanding ring, a starburst of streaks, and a flash on the bug that was hit.
  impact(x, y, col = "#ffffff", size = 1) {
    this.parts.push({ ring: true, x, y, vx: 0, vy: 0, life: 0.28, t: 0, r: 9 * size, col });
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + rnd(-0.3, 0.3), s = rnd(140, 240) * size; this.parts.push({ streak: true, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.16, t: 0, r: 1.6 * size, col }); }
    this.shake = Math.max(this.shake, 2 * size);
  }

  hit(a, b, pa, pb, nx, ny, speed) {
    this.contact = true;
    this.first(a.team);
    this.impact(pb.x, pb.y, pa.grab ? "#c8f0ff" : "#fff6c8", pa.lift || pa.horn || pa.crush ? 1.4 : 1);
    b.flash = Math.max(b.flash, 0.6);
    // a spike that pierces anything (leg, armor or body) snaps off and stays behind
    if (pa.sid && !this.padded) { a.lostSpikes.add(pa.sid); for (let i = 0; i < 3; i++) { const an = rnd(0, TAU), s2 = rnd(30, 90); this.parts.push({ shard: true, x: pa.x, y: pa.y, vx: Math.cos(an) * s2, vy: Math.sin(an) * s2, life: 0.7, t: 0, r: rnd(1.5, 2.5), a: rnd(0, TAU), col: "#e8e2cf" }); } }
    let zone = b.flipped ? "belly" : pb.kind === "mouth" ? "head" : pb.kind;
    if (b.curled && zone === "leg") zone = "thorax";
    const st = (this.stats ||= {});
    st[a.team] ||= {}; st[a.team][zone] = (st[a.team][zone] || 0) + 1;
    a.wOm += rnd(-6, 6);
    const knock = (k) => {
      const kb = (k + 40 * a.g.strength) * clamp(Math.sqrt(a.m / b.m), 0.5, 1.8) * (b.braced ? 0.45 : 1) * (a.thrash ? 1.3 : 1);
      b.impulse(nx * kb * 0.6 / Math.sqrt(b.m), ny * kb * 0.6 / Math.sqrt(b.m));
      a.impulse(-nx * 25, -ny * 25);
    };
    const spark = (col, n = 7) => { for (let i = 0; i < n; i++) { const ang = Math.atan2(ny, nx) + rnd(-0.9, 0.9), s = rnd(60, 150); this.parts.push({ x: pb.x, y: pb.y, vx: Math.cos(ang) * s, vy: Math.sin(ang) * s, life: 0.3, t: 0, r: rnd(1.5, 3), col }); } };
    // sumo: everything is padded, so weapons shove instead of hurting; flippers still flip and grabbers still grab
    if (this.soft(b) && !pa.grab) {
      // a head plate takes a frontal shove like a shield: the attacker bounces off and the plated bug barely budges
      if (pb.seg === -1 && b.g.parts.head.kind === "plate" && !b.flipped && Math.abs(angDiff(Math.atan2(-ny, -nx), b.heading())) < 1.1) {
        a.impulse(-nx * 200 / Math.sqrt(a.m), -ny * 200 / Math.sqrt(a.m)); b.impulse(nx * 25, ny * 25);
        spark("#cfe8ff", 4); sfx("slam", 0.1);
        return;
      }
      if ((pa.lift || pa.stag) && !b.flipped && Math.random() < 0.5 * flipVulnOf(b.g) * (b.braced ? 0.5 : 1)) this.flip(b, a);
      knock(pa.spike ? 110 : pa.lift || pa.stag || pa.horn ? 190 : 150);
      spark("#fff6d8", 3);
      return;
    }
    // a rhino horn gets under a bug and tips it over (heavier lifters tip more); otherwise it just shoves
    if (pa.lift) {
      // ...and gores one that is already on its back
      if (b.flipped) { this.kill(b, a); return; }
      if (zone !== "leg" && !b.flipped && Math.random() < clamp(0.55 * Math.sqrt(a.m / b.m), 0.2, 0.9) * flipVulnOf(b.g) * (b.braced ? 0.5 : 1)) { this.flip(b, a); knock(60); }
      else knock(150);
      spark("#e8d8b0", 4);
      return;
    }
    // snap jaws: one huge snap, then several seconds to reopen; sometimes the timing is off and it only shoves
    if (pa.snap) {
      if ((a.snapCd || 0) > 0) { knock(30); return; }
      a.snapCd = 3.5; sfx("bigHit");
      if (Math.random() < 0.2) { knock(220); spark("#fff6d8", 5); return; }
      pa = { ...pa, crush: true };
    }
    // mantis arms and pincers snatch rather than strike
    if (pa.grab) {
      const ready = pa.grip === "mantis" ? a.lungeT > 0 : (a.gripCd || 0) <= 0;
      if (ready && !a.holding && !b.heldBy && !b.flipped && !b.out) {
        a.holding = b; b.heldBy = a; b.holdT = 0; b.squirmT = 0.45; b.reel = 0; b.grip = pa.grip;
        // a fumbled catch only gets a leg (mantis claws fumble more than pincers)
        if (pa.grip === "forceps") { b.holdType = "rear"; b.holdMax = this.downTime(b, a, 1.5); b.pinchT = 0.8; sfx("bigHit"); return; }
        const fumble = zone === "leg" || Math.random() < (pa.grip === "mantis" ? 0.2 : 0.15);
        const alive = b.legs.filter((l) => l.alive);
        if (fumble && alive.length) {
          b.holdType = "leg"; b.heldLeg = zone === "leg" ? pb.leg : pick(alive).i;
          if (pa.grip === "mantis" && Math.random() < 0.3) this.severLeg(b, b.heldLeg);
        } else b.holdType = "body";
        sfx("bigHit");
      } else knock(40);
      return;
    }    if (zone === "leg") {
      if (this.severLeg(b, pb.leg)) this.sides[a.team].dealt++;
      knock(60); spark("#fff6d8", 4);
      return;
    }
    // a head plate turns aside blows that come at it from the front
    if (pb.seg === -1 && b.g.parts.head.kind === "plate" && !b.flipped && Math.abs(angDiff(Math.atan2(-ny, -nx), b.heading())) < 1.1 && !pa.crush) {
      this.text(pb.x, pb.y - 10, "glanced off", "#cfe8ff"); spark("#cfe8ff"); sfx("slam", 0.1);
      a.impulse(-nx * 260 / Math.sqrt(a.m), -ny * 260 / Math.sqrt(a.m));
      if (!a.flipped && Math.random() < 0.3 * flipVulnOf(a.g)) this.flip(a, b);
      return;
    }
    // a curled-up bug shrugs off one blow each time it curls
    if (b.curled && !b.curlUsed && zone !== "belly") { b.curlUsed = true; knock(120); spark("#e8e0ff"); sfx("slam", 0.1); return; }
    // armor takes one hit and pops off (mandibles crush straight through)
    if (pb.seg >= 0 && b.armor[pb.seg] && !pa.crush && zone !== "belly") {
      b.armor[pb.seg] = false; this.sides[a.team].dealt++;
      this.text(pb.x, pb.y - 10, "armor cracked!", "#9fd6ff"); knock(140); spark("#cfe8ff", 10); sfx("bigHit");
      for (let i = 0; i < 6; i++) { const an = rnd(0, TAU), s = rnd(40, 120); this.parts.push({ shard: true, x: pb.x, y: pb.y, vx: Math.cos(an) * s, vy: Math.sin(an) * s, life: 0.8, t: 0, r: rnd(2, 4), a: rnd(0, TAU), col: `hsl(${b.bug.hue},45%,35%)` }); }
      return;
    }
    this.kill(b, a);
  }

  kill(b, by) {
    if (b.dead) return;
    // a cricket caught counts for whoever caught it
    if (this.hunt && b.isPrey && by && this.sides[by.team]) { this.sides[by.team].kills++; this.sides[by.team].killT = this.t; }
    if (this.soft(b)) {
      if (b.heldBy) this.release(b);
      if (by) { const an = Math.atan2(b.y - by.y, b.x - by.x); b.impulse(Math.cos(an) * 220 / Math.sqrt(b.m), Math.sin(an) * 220 / Math.sqrt(b.m)); }
      return;
    }
    if (by && this.sides[by.team]) this.sides[by.team].dealt += 3;
    this.damage(b, Math.max(1, b.hp), "hit", by ? by.team : null);
    if (b.holding) { b.holding.heldBy = null; b.holding = null; }
    // a loud pop of bug bits
    for (let i = 0; i < 26; i++) { const a = rnd(0, TAU), s = rnd(60, 220); this.parts.push({ x: b.x + rnd(-b.r, b.r) * 0.5, y: b.y + rnd(-b.r, b.r) * 0.5, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.4, 0.9), t: 0, r: rnd(1.5, 4.5), col: `hsl(${b.bug.hue},50%,${rint(30, 65)}%)` }); }
    if (by) this.text(b.x, b.y - b.r - 14, "POP!", "#ffffff");
  }

  // weapon meets weapon: both bounce off; stag pincers pry the other bug over
  clash(x, y, px, py, nx, ny) {
    x.impulse(-nx * 110, -ny * 110); y.impulse(nx * 110, ny * 110);
    x.wOm += rnd(-14, 14); y.wOm += rnd(-14, 14);
    this.impact(py.x, py.y, "#ffe08a", 1.2);
    for (let k = 0; k < 8; k++) { const an = rnd(0, TAU), s = rnd(80, 180); this.parts.push({ x: py.x, y: py.y, vx: Math.cos(an) * s, vy: Math.sin(an) * s, life: 0.25, t: 0, r: rnd(1, 2.2), col: "#fff2a8" }); }
    this.text(py.x, py.y - 12, "clash!", "#fff2a8");
    sfx("slam", 0.15);
    const pry = (s, o, part) => { if ((part.stag || part.lift) &&!o.flipped && Math.random() < 0.55 * (o.curled ? 0.4 : 1) * (o.braced ? 0.5 : 1) * flipVulnOf(o.g)) this.flip(o, s); };
    pry(x, y, px); pry(y, x, py);
  }

  step(dt) {
    const c = D.config;
    if (this.over) {
      // the fight is decided: survivors just wander about for a moment
      this.afterT += dt;
      const env = { W: this.map.W, H: this.map.H, obs: this.map.obs, maxSpeed: 40, turn: 2.5 };
      for (const b of this.all) {
        if (b.dead) continue;
        b.flash = Math.max(0, b.flash - dt * 5);
        if (b.out || b.flipped) { b.step(env, null); continue; }
        brain(b, dt, null, this.bounds, 0.6);
        b.step(env, b.intent);
      }
      this.tickBits(dt);
      return;
    }
    this.t += dt;
    this.shake = Math.max(0, this.shake - dt * 25);
    const env = { W: this.map.W, H: this.map.H, obs: this.map.obs };
    for (const b of this.all) {
      if (b.dead) continue;
      b.flash = Math.max(0, b.flash - dt * 5);
      b.immune = Math.max(0, b.immune - dt);
      b.lungeT = Math.max(0, b.lungeT - dt);
      b.webT = Math.max(0, b.webT - dt * (b.thrash ? 2 : 1));
      b.stingT = Math.max(0, (b.stingT || 0) - dt); b.stingCd = (b.stingCd || 0) - dt; b.gripCd = (b.gripCd || 0) - dt;
      b.snapCd = (b.snapCd || 0) - dt; b.armSprayCd = (b.armSprayCd ?? 1) - dt; for (const l of b.legs) if (l.kickCd > 0) l.kickCd -= dt; b.lanternCd = (b.lanternCd ?? 2) - dt; b.flashT = (b.flashT || 0) - dt;
      b.obs = this.map.obs;
      b.ext += ((b.lungeT > 0 || b.holding ? 1 : 0) - b.ext) * Math.min(1, dt * 14);
      if (b.poisonT > 0) { b.poisonT -= dt * 0.75; if (b.poisonT <= 0) { this.text(b.x, b.y - b.r - 14, "the poison takes it", "#b5e14a"); this.kill(b, this.sides[b.poisonFrom ?? b.team] && b.poisonFrom != null ? this.sides[b.poisonFrom].bodies[0] : null); continue; } }
      const legsAlive = b.legs.map((l) => l.alive);
      const P = b.g.parts;
      const hornLoad = P.head.kind === "horns" ? P.head.size * P.head.count * 0.12 : P.head.kind === "mandibles" || P.head.kind === "stag" ? P.head.size * 0.1 : 0;
      env.maxSpeed = c.speeds[b.g.speed] * legSpeed(b.g, legsAlive) * (b.webT > 0 ? 0.08 : 1) * (b.dashing ? 1.9 : 1) / (1 + hornLoad * 0.5);
      env.turn = 3.4 * clamp(legsAlive.filter(Boolean).length / 6, 0.45, 1.25) * (b.thrash ? 1.7 : 1) / (1 + hornLoad);
      if (b.bolting) env.maxSpeed *= 2;
      if (b.g.move === "hider" && b.ai && b.ai.fleeT > 0) env.maxSpeed *= 1.5;
      if (b.g.move === "bouncer") env.maxSpeed *= 1.2;
      if (b.flying) env.maxSpeed *= 1.7;
      if (this.pull) env.maxSpeed = 100 * (b.webT > 0 ? 0.08 : 1);  // in a pull everyone strains equally: pulling power decides
      if (b.g.move === "crawler") env.maxSpeed *= 0.55;
      env.stunned = b.stunT > 0; env.held = !!b.heldBy;
      // pushing power in the ring: strength, and legs on the ground to push with
      env.force = this.sumo ? (0.55 + 0.3 * b.g.strength) * clamp(legsAlive.filter(Boolean).length / 6, 0.6, 1.4) : this.pull ? 3 : 1;  // pullers dig in hard
      env.y0 = b.lane ? b.lane.y0 : undefined; env.y1 = b.lane ? b.lane.y1 : undefined;
      if (b.out) { b.step(env, null); continue; }
      if (b.flipped) {
        b.flipT += dt; b.recoverT -= dt;
        // a flipped bug just lies there, open to attack, for a fixed time
        if (b.flipT >= (b.downT || 4)) { b.flipped = false; b.immune = 0.6; sfx("hop"); }
        b.step(env, null);
        continue;
      }
      if (b.heldBy) { this.updateHeld(b, dt); b.step(env, null); continue; }
      if (b.stunT > 0) { b.stunT -= dt; b.step(env, null); continue; }
      const enemies = this.hunt ? this.all.filter((e) => !e.dead && !e.out && (b.isPrey ? !e.isPrey : e.isPrey)) : this.all.filter((e) => e.team !== b.team && !e.dead && !e.out);
      let enemy = null, bd = 1e9;
      for (const e of enemies) { const d = Math.hypot(e.x - b.x, e.y - b.y); if (d < bd) { bd = d; enemy = e; } }
      if (this.stomp) enemy = this.shoe && !this.shoe.down && this.shoe.t >= this.shoe.notice ? { isShadow: true, x: this.shoe.x, y: this.shoe.y, r: this.shoe.rx } : null;
      // a bug only notices foes within reach of its senses (longer antennae, further); a bug that is touched always knows
      if (enemy && !enemy.isShadow && bd > awarenessOf(b.g, b.R) + enemy.r && !b.heldBy) enemy = null;
      let bounds = this.bounds;
      if (this.race) {
        // racing: head for the finish, unless a fierce bug spots a rival right next to it (open track only)
        // lane walls stop the body, but the brain doesn't steer off them like an arena wall
        if (b.lane) { enemy = null; bounds = { x0: 0, y0: b.lane.y0 - b.R * 2, x1: this.map.W + 200, y1: b.lane.y1 + b.R * 2 }; }
        else bounds = { x0: 0, y0: 0, x1: this.map.W + 200, y1: this.map.H };
        if (!b.lane) b.goal.y = clamp(b.y, 20, this.map.H - 20);
        // in a "wander" race nothing pulls them toward the finish: each just does what it always does
        if (this.race === "wander") enemy = null;
        else if (!(enemy && bd < 55 && (b.g.aggression || 1) >= 3)) enemy = b.goal;
      }
      brain(b, dt, enemy, bounds);
      if (b.holding) { b.intent.thr *= 0.6; if (b.holding.dead || b.holding.heldBy !== b) b.holding = null; }
      b.step(env, b.intent);
      b.cd -= dt; b.sprayCd -= dt; b.webCd -= dt; b.boomCd -= dt;
      if (enemy && !enemy.isGoal && !enemy.isShadow && b.webT <= 0) this.abilities(b, enemy, c);
    }
    this.collide();
    this.updateGlobs(dt);
    if (this.sumo) this.sumoRules(dt);
    if (this.stomp) this.stompRules(dt);
    if (this.pull) this.pullSleds(dt);
    if (this.race) for (const b of this.all) if (!b.finished && (this.pull ? b.sled.x : b.nodes[0].x) >= this.finishX) { b.finished = true; this.finishOrder.push(b.team); sfx("coin"); }
    this.tickBits(dt);
    this.checkEnd();
  }

  tickBits(dt) {
    for (const p of this.parts) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; const f = p.leg || p.shard ? 0.97 : 0.92; p.vx *= f; p.vy *= f; }
    this.parts = this.parts.filter((p) => p.t < p.life);
    for (const s of this.texts) { s.t += dt; s.y -= 22 * dt; }
    this.texts = this.texts.filter((s) => s.t < 1.1);
  }

  // Mantis lunges, poison spray, web shots and bombardier blasts.
  abilities(b, enemy, c) {
    const P = b.g.parts, N = b.nodes, H = N[0], h = b.heading();
    const ang = Math.atan2(enemy.y - H.y, enemy.x - H.x), gap = Math.hypot(enemy.x - H.x, enemy.y - H.y) - enemy.r;
    if (P.arms === "mantis" && !b.holding && b.cd <= 0 && gap < 85 && Math.abs(angDiff(ang, h)) < 0.8) {
      b.cd = 1; b.lungeT = 0.35;
      b.impulse(Math.cos(h) * 240, Math.sin(h) * 240);
      sfx("spit");
    }
    if (P.head.kind === "sprayer" && b.sprayCd <= 0 && gap < 120 && Math.abs(angDiff(ang, h)) < 0.6) {
      b.sprayCd = 4.5;
      const wa = h + b.wTh, mx = H.x + Math.cos(wa) * H.l * b.R, my = H.y + Math.sin(wa) * H.l * b.R, v = b.vel();
      for (let i = 0; i < 3; i++) {
        const a2 = wa + rnd(-0.5, 0.5), s = c.globSpeed * rnd(0.7, 1.15);
        this.globs.push({ kind: "poison", x: mx, y: my, vx: Math.cos(a2) * s + v.x * 0.3, vy: Math.sin(a2) * s + v.y * 0.3, r: Math.max(2.5, H.w * b.R * 0.35), team: b.team, life: 120 / c.globSpeed * 1.2 });
      }
      b.wOm -= 8;
      sfx("spit");
    }
    const tail = N[N.length - 1], td = b.nodeDir(N.length - 1), back = Math.atan2(-td.y, -td.x);
    const tx = tail.x - td.x * tail.l * b.R * 0.5, ty = tail.y - td.y * tail.l * b.R * 0.5;
    const tAng = Math.atan2(enemy.y - ty, enemy.x - tx), tGap = Math.hypot(enemy.x - tx, enemy.y - ty) - enemy.r;
    // a web spinner shoots from its tail at a foe within range, whichever way it's facing
    if (P.segs.some((s) => s.feat === "web") && b.webCd <= 0 && tGap < 180) {
      b.webCd = 3;
      const s = 170;
      this.globs.push({ kind: "web", x: tx, y: ty, vx: Math.cos(tAng) * s, vy: Math.sin(tAng) * s, r: Math.max(3.5, b.R * 0.32), team: b.team, by: b, life: 1.2 });
      sfx("spit");
    }
    const tf0 = P.segs[P.segs.length - 1], behind = Math.abs(angDiff(tAng, back)) < 1.2;
    // an acid butt sprays a fan of poison backward at anything chasing it (no turning needed)
    if (tf0?.feat === "acid" && b.boomCd <= 0 && behind && tGap < b.R * (1.5 + tf0.len * 3)) {
      b.boomCd = 3;
      const sp = 150, life = (b.R * (1.5 + tf0.len * 3)) / sp + 0.15;
      for (let i = 0; i < 7; i++) { const a2 = back + (i / 6 - 0.5) * 1.4 + rnd(-0.08, 0.08); this.globs.push({ kind: "poison", x: tx, y: ty, vx: Math.cos(a2) * sp, vy: Math.sin(a2) * sp, r: Math.max(2, b.R * 0.15), team: b.team, life }); }
      sfx("spit");
    }
    // a bombardier butt lobs a bomb over its back that lands where the foe was, like a mortar
    const lobRange = tf0 ? b.R * (2 + tf0.len * 4) : 0;
    if (tf0?.feat === "bombardier" && b.boomCd <= 0 && behind && tGap < lobRange) {
      b.boomCd = 9;
      const ex = enemy.x + rnd(-1, 1) * b.R * 1.6, ey = enemy.y + rnd(-1, 1) * b.R * 1.6, dist = Math.hypot(ex - tx, ey - ty);
      this.globs.push({ kind: "bomb", sx: tx, sy: ty, tx: ex, ty: ey, x: tx, y: ty, z: 0, h: 18 + dist * 0.35, t: 0, dur: 0.45 + dist / 260, r: Math.max(3, b.R * 0.22), team: b.team, by: b, vx: 0, vy: 0, life: 9 });
      b.impulse(Math.cos(h) * 40, Math.sin(h) * 40);
      sfx("spit");
    }
    // a glow lantern flashes when bugs come close, stunning everyone nearby but itself
    if (tf0?.feat === "lantern" && (b.lanternCd ?? 2) <= 0 && Math.hypot(enemy.x - tail.x, enemy.y - tail.y) < b.R * (3 + tf0.len * 2)) {
      b.lanternCd = 7; b.flashT = 0.5;
      const rad = b.R * (3 + tf0.len * 2);
      for (const e of this.all) if (e !== b && !e.dead && !e.out && Math.hypot(e.x - tail.x, e.y - tail.y) < rad + e.r) e.stunT = Math.max(e.stunT, this.downTime(e, b, 1));
      this.parts.push({ x: tail.x, y: tail.y, vx: 0, vy: 0, life: 0.35, t: 0, r: rad, col: "rgba(255,250,170,0.35)" });
      sfx("bubble");
    }
    // a kicker kicks with its hind legs, each on its own: a leg kicks at a foe within its reach on its side or behind,
    // and only if that leg is still attached. Kicking Legs kick hard; ordinary legs only shove.
    if (b.g.reflex === "kick") {
      const kicker = P.hindLegs === "kicker", parts = enemy.parts(true);
      for (const l of b.legs) {
        if (!l.alive || !l.hind || (l.kickCd || 0) > 0) continue;
        l.kickCd = (l.kickCd || 0);
        const at = b.legAttach(l), reach = b.legReach(l) * 1.05;
        let best = null, bd = 1e9;
        for (const q of parts) { const d = Math.hypot(q.x - at.x, q.y - at.y) - q.r; if (d < bd) { bd = d; best = q; } }
        if (!best || bd > reach) continue;
        const side = ((best.x - at.x) * -at.dy + (best.y - at.y) * at.dx) * l.side;  // >0: out on this leg's side
        const ahead = (best.x - at.x) * at.dx + (best.y - at.y) * at.dy;            // >0: in front of the hip
        if (ahead > reach * 0.3 || side < -reach * 0.15) continue;
        l.kickT = 0.18; l.kx = best.x; l.ky = best.y; l.kickCd = 1.6;
        const ka = Math.atan2(best.y - at.y, best.x - at.x), f = (110 + 120 * (b.g.hind || 1)) * (kicker ? 1.4 : 0.7) / Math.sqrt(enemy.m);
        enemy.impulse(Math.cos(ka) * f, Math.sin(ka) * f);
        if (!enemy.flipped && Math.random() < (kicker ? 0.14 : 0.05) * ((b.g.hind || 1) - 0.5) * flipVulnOf(enemy.g)) this.flip(enemy, b);
        this.contact = true;
        sfx("slam", 0.12);
      }
    }
    // sprayer claws spit poison from both claw tips at a foe in front
    if (P.arms === "pincers" && P.armTip === "sprayer" && (b.armSprayCd ?? 1) <= 0 && gap < 110 && Math.abs(angDiff(ang, h)) < 0.6) {
      b.armSprayCd = 4;
      const AS = P.armSize || 1, base = H.l * b.R * 0.45;
      for (const s2 of [-1, 1]) {
        const cx = H.x + Math.cos(h) * (base + 0.62 * b.R * AS) - Math.sin(h) * s2 * 0.6 * b.R * AS, cy = H.y + Math.sin(h) * (base + 0.62 * b.R * AS) + Math.cos(h) * s2 * 0.6 * b.R * AS;
        const a2 = ang + rnd(-0.15, 0.15), sp = c.globSpeed * rnd(0.8, 1.1);
        this.globs.push({ kind: "poison", x: cx, y: cy, vx: Math.cos(a2) * sp, vy: Math.sin(a2) * sp, r: Math.max(2.5, b.R * 0.16), team: b.team, life: 0.8 });
      }
      sfx("spit");
    }
    // a scorpion tail stabs over the back at whatever is in front (or, with a sprayer tip, spits poison over it)
    const tf = P.segs[P.segs.length - 1];
    if (tf?.feat === "scorpion" && tf.tip === "sprayer" && (b.stingCd || 0) <= 0 && gap < 120 && Math.abs(angDiff(ang, h)) < 0.6) {
      b.stingCd = 3.2;
      for (let i = 0; i < 3; i++) { const a2 = ang + rnd(-0.3, 0.3), sp = c.globSpeed * rnd(0.8, 1.1); this.globs.push({ kind: "poison", x: H.x, y: H.y, vx: Math.cos(a2) * sp, vy: Math.sin(a2) * sp, r: Math.max(2.5, b.R * 0.18), team: b.team, life: 0.9 }); }
      sfx("spit");
    }
    if (tf?.feat === "scorpion" && tf.tip !== "sprayer" && (b.stingCd || 0) <= 0 && gap < (0.5 + tf.len * 0.9) * b.R + H.l * b.R * 0.45 && Math.abs(angDiff(ang, h)) < 0.7) {
      b.stingCd = 1.3; b.stingT = 0.3;
      sfx("spit");
    }
  }
  updateHeld(b, dt) {
    const c = D.config, a = b.heldBy;
    if (a.dead || a.out || a.flipped) { this.release(b); return; }
    b.holdT += dt;
    // rear pincers: the victim is held behind the tail and pinched now and then (legs come off), then let go
    if (b.holdType === "rear") {
      const last = a.nodes.length - 1, T0 = a.nodes[last], d = a.nodeDir(last);
      const dist = T0.l * a.R * 0.5 + a.R * 0.6 + b.r * 0.8;
      const n = b.nodes[0];
      b.moveBy((T0.x - d.x * dist - n.x) * Math.min(1, dt * 14), (T0.y - d.y * dist - n.y) * Math.min(1, dt * 14));
      b.pinchT -= dt;
      if (b.pinchT <= 0) {
        b.pinchT = 0.9;
        const alive = b.legs.filter((l) => l.alive);
        const r = Math.random();
        if (r < 0.15) { this.contact = true; this.first(a.team); this.kill(b, a); a.holding = null; return; }
        if (alive.length && r < 0.5) this.severLeg(b, pick(alive).i, "pinched off!");
      }
      if (b.holdT > b.holdMax || Math.random() < dt * 0.15 * (1 + b.g.strength - a.g.strength)) this.release(b);
      return;
    }
    const body = b.holdType === "body";
    const ratio = clamp(a.R / b.R, 0.6, 2.5);
    if (body) b.reel = Math.min(1, b.reel + dt / (0.8 / ratio + 0.2));
    const H = a.nodes[0], h = a.heading();
    const far = H.l * a.R * 0.6 + a.R * 1.1 + b.r * 0.5, near = H.l * a.R * 0.5 + b.r * 0.75;
    const dist = body ? far + (near - far) * b.reel : far;
    const tx = H.x + Math.cos(h) * dist, ty = H.y + Math.sin(h) * dist;
    const n = b.nodes[1];
    b.moveBy((tx - n.x) * Math.min(1, dt * 18), (ty - n.y) * Math.min(1, dt * 18));
    b.squirmT -= dt;
    if (b.squirmT <= 0) {
      b.squirmT = 0.4;
      b.wOm += rnd(-10, 10);
      const pull = 0.07 * (b.g.strength - a.g.strength) + 0.08 * (b.g.size - a.g.size) + (b.thrash ? 0.15 : 0);
      const base = body ? (b.grip === "pincers" ? 0.07 : 0.13) : (b.grip === "pincers" ? 0.2 : 0.32);
      if (Math.random() < base + pull) {
        if (!body && Math.random() < 0.55) this.severLeg(b, b.heldLeg);
        this.release(b); return;
      }
    }
    // a scorpion stings whatever its pincers are holding: the tail arcs over and stabs (sometimes it misses)
    const tailF = a.g.parts.segs[a.g.parts.segs.length - 1];
    if (tailF?.feat === "scorpion" && tailF.tip === "sprayer" && (a.stingCd || 0) <= 0 && b.holdT > 0.35) { a.stingCd = 2; this.poison(b, a.team); sfx("spit"); }
    if (tailF?.feat === "scorpion" && tailF.tip !== "sprayer" && (a.stingCd || 0) <= 0 && b.holdT > 0.35) {
      a.stingCd = 1.3; a.stingT = 0.3; sfx("spit");
      if (Math.random() < 0.65) {
        this.contact = true; this.first(a.team);
        const seg = b.armor.findIndex((x) => x);
        if (seg >= 0 && Math.random() < 0.5) { b.armor[seg] = false; sfx("bigHit"); }
        else { this.kill(b, a); a.holding = null; return; }
      }
    }
    if (body && b.reel >= 1) {
      const kind = a.g.parts.head.kind;
      if (kind === "horns" || kind === "mandibles" || kind === "stag") { this.contact = true; this.first(a.team); this.kill(b, a); a.holding = null; return; }
      if (kind === "none") { if (b.holdT > 1.5) this.release(b); return; }  // nothing to bite with
      a.biteT = (a.biteT ?? c.biteEvery) - dt;
      if (a.biteT <= 0) {
        a.biteT = c.biteEvery;
        this.contact = true; this.first(a.team);
        const seg = b.armor.findIndex((x) => x);
        if (seg >= 0) { b.armor[seg] = false; sfx("bigHit"); }
        else { this.kill(b, a); a.holding = null; return; }
      }
    }
    if (b.holdT > 1.6 * ratio + (body ? 0.8 : 0)) this.release(b);
  }
  // A bombardier blast: dead center kills (or pops armor and flips), the wider ring flips, and everything nearby is thrown back.
  explode(gl) {
    const R = gl.by.R, core = R * 0.25, ring = R * 0.8, push = R * 1.8;
    for (const e of this.all) {
      if (e.dead || e.out || e.team === gl.team) continue;
      const parts = e.parts(true);
      const d = Math.min(...parts.map((p) => Math.hypot(p.x - gl.x, p.y - gl.y) - p.r));
      if (d > push) continue;
      this.contact = true; this.first(gl.team);
      const ang = Math.atan2(e.y - gl.y, e.x - gl.x), f = 180 * (1 - Math.max(0, d) / push) / Math.sqrt(e.m);
      e.impulse(Math.cos(ang) * f, Math.sin(ang) * f);
      if (d < core) {
        const p = parts.reduce((m, q) => (Math.hypot(q.x - gl.x, q.y - gl.y) < Math.hypot(m.x - gl.x, m.y - gl.y) ? q : m));
        if (p.seg >= 0 && e.armor[p.seg]) { e.armor[p.seg] = false; this.flip(e, gl.by); }
        else this.kill(e, gl.by);
      } else if (d < ring) this.flip(e, gl.by);
    }
    this.parts.push({ x: gl.x, y: gl.y, vx: 0, vy: 0, life: 0.3, t: 0, r: ring, col: "rgba(255,200,120,0.3)" });
    for (let i = 0; i < 16; i++) { const a = rnd(0, TAU), s = rnd(60, 200); this.parts.push({ x: gl.x, y: gl.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.3, 0.5), t: 0, r: rnd(2, 4.5), col: i % 2 ? "rgba(255,170,60,0.9)" : "rgba(255,240,200,0.85)" }); }
    this.shake = Math.max(this.shake, 4);
    sfx("slam", 0.2);
  }

  updateGlobs(dt) {
    for (const gl of this.globs) {
      if (gl.kind === "bomb") {
        // flies over everything in an arc, then goes off where it lands
        gl.t += dt;
        const u = Math.min(1, gl.t / gl.dur);
        gl.x = gl.sx + (gl.tx - gl.sx) * u; gl.y = gl.sy + (gl.ty - gl.sy) * u; gl.z = Math.sin(u * Math.PI) * gl.h;
        if (u >= 1) { this.explode(gl); gl.dead = true; }
        continue;
      }
      gl.x += gl.vx * dt; gl.y += gl.vy * dt; gl.life -= dt;
      gl.vx *= 1 - 0.6 * dt; gl.vy *= 1 - 0.6 * dt;
      let splat = gl.life <= 0 || gl.x < gl.r || gl.y < gl.r || gl.x > this.map.W - gl.r || gl.y > this.map.H - gl.r;
      if (!splat) for (const o of this.map.obs) if (Math.hypot(gl.x - o.x, gl.y - o.y) < o.r + gl.r) { splat = true; break; }
      if (!splat) for (const e of this.all) {
        if (e.dead || e.out || e.team === gl.team) continue;
        if (Math.hypot(e.x - gl.x, e.y - gl.y) > e.r * 4) continue;
        const hitPart = e.parts(true).find((p) => Math.hypot(p.x - gl.x, p.y - gl.y) < p.r + gl.r);
        if (!hitPart) continue;
        splat = true;
        this.contact = true; this.first(gl.team);
        // hairs catch poison and webs before they stick
        if (e.g.parts.segs.some((s) => s.feat === "hairs")) { this.text(e.x, e.y - e.r - 14, "caught in its hairs", "#e8e0ff"); break; }
        if (hitPart.seg >= 0 && e.armor[hitPart.seg]) break;
        if (gl.kind === "web") { e.webT = this.downTime(e, gl.by, 2); this.text(e.x, e.y - e.r - 14, "webbed!", "#ffffff"); }
        else if (e.poisonT <= 0) { e.poisonT = D.config.poisonDelay; e.poisonFrom = gl.team; this.text(e.x, e.y - e.r - 14, "poisoned", "#b5e14a"); }
        break;
      }
      if (splat) { gl.dead = true; for (let i = 0; i < 4; i++) { const a = rnd(0, TAU), s = rnd(20, 60); this.parts.push({ x: gl.x, y: gl.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.35, t: 0, r: gl.r * 0.5, col: gl.kind === "web" ? "rgba(245,245,240,0.9)" : "rgba(170,225,60,0.8)" }); } }
    }
    this.globs = this.globs.filter((gl) => !gl.dead);
  }

  collide() {
    const c = D.config;
    const L = this.all.filter((b) => !b.dead);
    const P = new Map(), B = new Map();
    for (const b of L) { P.set(b, b.parts()); B.set(b, b.parts(true)); }
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j];
      if (a.holding === b || b.holding === a) continue;
      if (this.sumo && (a.flipped || b.flipped)) continue;
      if (a.lane && b.lane && a.lane !== b.lane) continue;  // separate lanes: a wall between them, so no touching, no hits
      if (Math.hypot(b.x - a.x, b.y - a.y) > (a.r + b.r) * 7) continue;
      // bodies shove each other apart, segment by segment
      for (const pa of B.get(a)) for (const pb of B.get(b)) {
        const dx = pb.x - pa.x, dy = pb.y - pa.y, d = Math.hypot(dx, dy) || 0.01, dep = pa.r + pb.r - d;
        if (dep <= 0) continue;
        const nx = dx / d, ny = dy / d, wa = b.m / (a.m + b.m), wb = a.m / (a.m + b.m);
        const na = a.nodes[pa.node], nb = b.nodes[pb.node];
        na.x -= nx * dep * wa; na.y -= ny * dep * wa; nb.x += nx * dep * wb; nb.y += ny * dep * wb;
      }
      if (a.team === b.team) continue;
      const key = a.id < b.id ? a.id + ":" + b.id : b.id + ":" + a.id;
      const last = this.hitCd.get(key) ?? -9;
      if (this.t - last < c.hitCooldown) continue;
      // each bug's deepest strike on the other: any weapon (horns, jaws, spikes, stinger...) touching any part
      const strike = (x, y) => {
        if (x.flipped || x.out || x.stunT > 0 || x.heldBy) return null;
        let best = null;
        for (const px of P.get(x)) {
          if (px.kind !== "weapon") continue;
          for (const py of P.get(y)) {
            const dx = py.x - px.x, dy = py.y - px.y, d = Math.hypot(dx, dy), dep = px.r + py.r - d;
            if (dep > 0 && (!best || dep > best.dep)) best = { px, py, dep, nx: dx / (d || 1), ny: dy / (d || 1) };
          }
        }
        return best;
      };
      const sa = strike(a, b), sb = strike(b, a);
      if (!sa && !sb) continue;
      this.hitCd.set(key, this.t);
      this.contact = true;
      // weapon on weapon is a clash; otherwise both strikes land (two pops at once is a double knockout)
      if (sa && sa.py.kind === "weapon") { this.clash(a, b, sa.px, sa.py, sa.nx, sa.ny); continue; }
      if (sb && sb.py.kind === "weapon") { this.clash(b, a, sb.px, sb.py, sb.nx, sb.ny); continue; }
      const va = a.vel(), vb = b.vel();
      if (sa) this.hit(a, b, sa.px, sa.py, sa.nx, sa.ny, Math.max(20, (va.x - vb.x) * sa.nx + (va.y - vb.y) * sa.ny));
      if (sb) this.hit(b, a, sb.px, sb.py, sb.nx, sb.ny, Math.max(20, (vb.x - va.x) * sb.nx + (vb.y - va.y) * sb.ny));
    }
  }

  // Out of the ring (its middle past the rope) is out; a bug that stands on a flipped one for a moment pins it.
  sumoRules(dt) {
    const R = this.ring;
    for (const b of this.all) {
      if (b.dead || b.out) continue;
      if (Math.hypot(b.x - R.x, b.y - R.y) > R.r || b.legs.some((l) => l.alive && Math.hypot(l.fx - R.x, l.fy - R.y) > R.r)) { b.out = true; sfx("lose"); continue; }
      if (!b.flipped) { b.pinT = 0; continue; }
      const on = this.all.some((e) => e.team !== b.team && !e.dead && !e.out && !e.flipped && Math.hypot(e.x - b.x, e.y - b.y) < b.R * 0.9);
      b.pinT = on ? (b.pinT || 0) + dt : 0;
      if (b.pinT > 0.6) { b.out = true; b.pinned = true; sfx("lose"); }
    }
  }

  // Each bug drags a sled on a rope. When the rope is taut, the bug's pulling power against the sled's weight decides
  // how much the sled slides forward and how much the bug is dragged back. Power: strength, legs on the ground (thick
  // legs grip better), and body weight; a flipped bug can't pull at all.
  pullSleds(dt) {
    const SLED = 0.9;
    for (const b of this.all) {
      if (b.dead || !b.sled) continue;
      const s = b.sled, T = b.nodes[b.nodes.length - 1], L = b.R * 3.6;
      const dx = T.x - s.x, dy = T.y - s.y, d = Math.hypot(dx, dy) || 1;
      s.moving = Math.max(0, s.moving - dt * 3);
      if (d <= L) continue;
      const legs = b.legs.filter((l) => l.alive), thick = legs.reduce((a, l) => a + l.thick, 0) / Math.max(1, legs.length);
      const power = b.flipped ? 0 : (0.5 + 0.35 * b.g.strength) * clamp(legs.length / 6, 0.5, 1.6) ** 0.7 * clamp(thick / 0.08, 0.6, 1.6) ** 0.5 * clamp(b.m, 0.4, 3) ** 0.35;
      // the sled creeps forward only as fast as the bug can drag it; the rest of the slack yanks the bug back
      // (moving just its position, not its momentum, so the rope really does slow it down)
      const ex = d - L, ux = dx / d, uy = dy / d;
      const adv = Math.min(ex * power / (power + SLED), power * 20 * dt);
      s.x += ux * adv; s.y += uy * adv * 0.4;
      if (b.lane) s.y = clamp(s.y, b.lane.y0 + 8, b.lane.y1 - 8);
      const back = ex - adv;
      for (const n of b.nodes) { n.x -= ux * back; n.y -= uy * back; }
      if (adv > 0.05) { s.moving = 1; if (Math.random() < 0.15) this.parts.push({ x: s.x - 8, y: s.y + rnd(-5, 5), vx: -rnd(10, 30), vy: rnd(-8, 8), life: 0.5, t: 0, r: rnd(1.5, 3), col: "rgba(150,120,80,0.5)" }); }
    }
  }

  // How likely a bug is to live through being stepped on: hard wing-cases, intact armor, a tough build and a small
  // body all help (a cockroach is the champion), but nothing is safe.
  squashResist(b) {
    const g = b.g, look = g.look || {};
    const armor = b.armor.filter(Boolean).length;
    return clamp(0.04 + (look.shell || 0) * 0.5 + armor * 0.15 + ((g.hearts || 1) - 1) * 0.12 + (g.size === 1 ? 0.1 : 0) + (g.parts.segs.some((s) => s.feat === "hairs") ? 0.04 : 0), 0, 0.85);
  }
  // Each stomp: a shadow appears where the bug is (or is heading), grows darker, then the shoe slams down.
  // The bug may notice the shadow in time to run: longer antennae notice sooner. Every stomp comes faster.
  stompRules(dt) {
    const b = this.sides[0].bodies[0];
    if (b.dead) return;
    if (!this.shoe) {
      this.shoeWait -= dt;
      if (this.shoeWait > 0) return;
      const v = b.vel(), tele = Math.max(0.42, 2.3 * Math.pow(0.86, this.stompN)), lead = rnd(0, 0.6);
      const aware = clamp(awarenessOf(b.g, b.R) / (b.R * 14), 0.1, 0.95);
      this.shoe = { x: b.x + v.x * lead * tele + rnd(-1, 1) * b.R, y: b.y + v.y * lead * tele + rnd(-1, 1) * b.R, a: rnd(0, TAU), rx: 34 + this.stompN * 0.8, ry: 20, t: 0, tele, notice: tele * (1 - aware) * rnd(0.5, 1.3), down: 0 };
      return;
    }
    const s = this.shoe;
    s.t += dt;
    if (s.t >= s.tele && !s.down) {
      // SLAM
      s.down = 0.45; this.stompN++; this.shake = 9; sfx("slam", 0.3);
      const inShoe = (px, py) => { const dx = px - s.x, dy = py - s.y, c = Math.cos(-s.a), sn = Math.sin(-s.a), lx = dx * c - dy * sn, ly = dx * sn + dy * c; return (lx / s.rx) ** 2 + (ly / s.ry) ** 2 < 1; };
      for (const l of b.legs) if (l.alive && inShoe(l.fx, l.fy) && Math.random() < 0.7) this.severLeg(b, l.i, "stomped!");
      const bodyHit = b.parts(true).some((p) => inShoe(p.x, p.y));
      if (this.trace) console.log("[trace] slam", this.stompN, "hit", bodyHit, "resist", this.squashResist(b).toFixed(2), "flipped", b.flipped, "dist", Math.hypot(b.x - s.x, b.y - s.y).toFixed(0));
      if (bodyHit) {
        this.impact(b.x, b.y, "#ffffff", 2);
        if (Math.random() < this.squashResist(b)) {
          // it lives, barely: armor cracks, and it gets flattened onto its back for a moment
          const k = b.armor.findIndex((x) => x); if (k >= 0) b.armor[k] = false;
          this.flip(b, null); b.downT = Math.min(b.downT || 2, 1.4);
          this.text(b.x, b.y - b.r - 14, "survived!", "#ffd66b");
        } else this.kill(b, null);
      }
      if (!b.dead) this.survived = this.stompN;
    }
    if (s.down) { s.down -= dt; if (s.down <= 0) { this.shoe = null; this.shoeWait = rnd(0.2, 0.5) * Math.pow(0.9, this.stompN); } }
  }

  checkEnd() {
    const n = this.sides.length;
    if (this.stomp) { if (this.sides[0].bodies[0].dead) { this.over = true; this.result = { winner: null, how: "stomp", survived: this.survived }; } return; }
    if (this.hunt) {
      if (this.prey.every((p) => p.dead) || this.t >= this.limit()) {
        const order = this.ranking();
        this.over = true; this.result = { winner: this.sides[order[0]].kills > 0 ? order[0] : null, how: "hunt" };
      }
      return;
    }
    if (this.race) {
      // first across the line wins; on time, whoever got furthest
      if (this.finishOrder.length) { this.over = true; this.result = { winner: this.finishOrder[0], how: "finish" }; }
      else if (this.t >= this.limit()) {
        const far = (i) => (this.pull ? this.sides[i].bodies[0].sled.x : this.sides[i].bodies[0].nodes[0].x);
        this.over = true; this.result = { winner: this.sides.map((s, i) => i).sort((a, b) => far(b) - far(a))[0], how: "time" };
      }
      return;
    }
    const standing = this.sides.map((s, i) => i).filter((i) => this.sides[i].bodies.some((b) => !b.dead && !b.out));
    // remember when each bug was knocked out, for ranking free-for-alls
    this.sides.forEach((s, i) => { if (s.outAt == null && !standing.includes(i)) s.outAt = this.t; });
    const allDead = (i) => this.sides[i].bodies.every((b) => b.dead);
    let r = null;
    if (standing.length === 1) {
      const w = standing[0];
      const others = this.sides.map((s, i) => i).filter((i) => i !== w);
      r = { winner: w, how: others.every(allDead) ? "ko" : "pin" };
    } else if (standing.length === 0) r = { winner: null, how: this.sides.every((s, i) => allDead(i)) ? "ko" : "pin" };
    else if (this.sumo && this.t >= this.limit()) {
      // sumo on time: whoever is standing closest to the middle of the ring
      const d = (i) => Math.min(...this.sides[i].bodies.filter((b) => !b.dead && !b.out).map((b) => Math.hypot(b.x - this.ring.x, b.y - this.ring.y) + (b.flipped ? 999 : 0)));
      r = { winner: standing.slice().sort((x, y) => d(x) - d(y))[0], how: "time", why: "center" };
    }
    else if (this.t >= this.limit()) {
      // time: anyone still on its back loses; of the rest, most damage dealt, then the first hit
      const up = standing.filter((i) => this.sides[i].bodies.some((b) => !b.dead && !b.out && !b.flipped));
      if (up.length === 1) r = { winner: up[0], how: "time", why: "flipped" };
      else {
        const pool = up.length ? up : standing;
        let winner = null, why = "nocontact";
        if (this.contact) {
          const best = Math.max(...pool.map((i) => this.sides[i].dealt));
          const top = pool.filter((i) => this.sides[i].dealt === best);
          if (best > 0 && top.length === 1) { winner = top[0]; why = "damage"; }
          else if (this.firstHit != null && pool.includes(this.firstHit)) { winner = this.firstHit; why = "first"; }
          else why = "even";
        }
        r = { winner, how: "time", why };
      }
    }
    if (r) { this.over = true; this.result = r; }
  }
  // Everyone, best first: the winner, then whoever was still standing (by damage dealt), then the last knocked out.
  ranking() {
    const idx = this.sides.map((s, i) => i);
    if (this.hunt) return idx.sort((a, b) => this.sides[b].kills - this.sides[a].kills || this.sides[a].killT - this.sides[b].killT);
    const w = this.result?.winner;
    return idx.sort((a, b) => {
      if (a === w) return -1; if (b === w) return 1;
      const oa = this.sides[a].outAt ?? 1e9, ob = this.sides[b].outAt ?? 1e9;
      if (oa !== ob) return ob - oa;
      return this.sides[b].dealt - this.sides[a].dealt;
    });
  }
  limit() { if (this.stomp) return 999; if (this.hunt) return 40; if (this.pull) return 35; if (this.race) return 60; if (this.sumo) return 40; return Math.min(90, D.config.fightSeconds * (this.sides.length > 2 ? 1 + 0.25 * (this.sides.length - 2) : 1)); }
}
export function fmtHalves(h) {
  if (!h) return "0♥";
  const whole = Math.floor(h / 2), half = h % 2;
  return (whole ? whole : "") + (half ? "½" : "") + "♥";
}

// ---------------------------------------------------------------- drawing
export function fitView(map, area) {
  const s = Math.min(area.w / map.W, area.h / map.H);
  return { s, ox: area.x + (area.w - map.W * s) / 2, oy: area.y + (area.h - map.H * s) / 2 };
}

export function drawFight(ctx, f, view, dpr, t) {
  const map = f.map, { s, ox, oy } = view;
  if (!map.bg || map.bgScale !== s * dpr) { map.bg = sandCanvas(map, s * dpr); map.bgScale = s * dpr; }
  ctx.save();
  const sh = f.shake;
  ctx.translate(ox + rnd(-sh, sh), oy + rnd(-sh, sh));
  ctx.fillStyle = "rgba(200,235,255,0.25)";
  ctx.beginPath(); ctx.roundRect(-10, -10, map.W * s + 20, map.H * s + 20, 18); ctx.fill();
  ctx.strokeStyle = "rgba(230,250,255,0.7)"; ctx.lineWidth = 2; ctx.stroke();
  ctx.save();
  ctx.beginPath(); ctx.roundRect(0, 0, map.W * s, map.H * s, 10); ctx.clip();
  ctx.drawImage(map.bg, 0, 0, map.W * s, map.H * s);
  ctx.scale(s, s);
  if (f.race) {
    ctx.strokeStyle = "rgba(255,255,255,0.7)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(22, 0); ctx.lineTo(22, map.H); ctx.stroke();
    const sq = 8;
    for (let y = 0, k = 0; y < map.H; y += sq, k++) for (let j = 0; j < 2; j++) { ctx.fillStyle = (k + j) % 2 ? "#222" : "#f4f0e0"; ctx.fillRect(f.finishX + j * sq, y, sq, sq); }
    if (f.race === "lanes" || f.race === "wander") {
      ctx.strokeStyle = "#7a5a32"; ctx.lineWidth = 3;
      for (let i = 1; i < f.sides.length; i++) { const y = (map.H / f.sides.length) * i; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(map.W, y); ctx.stroke(); }
    }
  }
  if (f.ring) {
    ctx.fillStyle = "rgba(255,245,220,0.35)"; ctx.beginPath(); ctx.arc(f.ring.x, f.ring.y, f.ring.r, 0, TAU); ctx.fill();
    ctx.strokeStyle = "#8a6a3a"; ctx.lineWidth = 4; ctx.setLineDash([7, 5]); ctx.stroke(); ctx.setLineDash([]);
  }
  for (const o of map.obs) drawStone(ctx, o);
  for (const b of f.all) if (b.sled && !b.dead) {
    const s = b.sled, T = b.nodes[b.nodes.length - 1], taut = Math.hypot(T.x - s.x, T.y - s.y) > b.R * 3.5;
    ctx.strokeStyle = "#7a5a32"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(T.x, T.y);
    if (taut) ctx.lineTo(s.x + 8, s.y); else ctx.quadraticCurveTo((T.x + s.x) / 2, (T.y + s.y) / 2 + 6, s.x + 8, s.y);
    ctx.stroke();
    // the load: a little wooden sled stacked with pebbles
    ctx.save(); ctx.translate(s.x, s.y + (s.moving ? Math.sin(t * 40) * 0.4 : 0));
    ctx.fillStyle = "#8a6038"; ctx.strokeStyle = "#4a2e14"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(-9, -7, 18, 14, 3); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#9a9284"; for (const [px, py, pr] of [[-4, -2, 4], [3, 1, 4.5], [-1, 3, 3]]) { ctx.beginPath(); ctx.arc(px, py, pr, 0, TAU); ctx.fill(); ctx.stroke(); }
    ctx.restore();
  }
  for (const b of f.all) {
    if (b.dead) continue;
    if (b.poisonT > 0 && Math.random() < 0.15) f.parts.push({ x: b.x + rnd(-b.r, b.r) * 0.6, y: b.y + rnd(-b.r, b.r) * 0.6, vx: rnd(-10, 10), vy: -rnd(15, 35), life: 0.7, t: 0, r: rnd(1.5, 3), col: "rgba(170,225,60,0.8)" });
    b.draw(ctx, { tint: f.sides.length <= 6 ? TEAM_TINTS[b.team] : null, flash: b.flash, hurt: b.hurt, alpha: b.out ? 0.55 : 1 });
    if (b.webT > 0) {
      ctx.strokeStyle = `rgba(250,250,245,${Math.min(0.85, b.webT)})`; ctx.lineWidth = 1;
      for (let k = 0; k < 7; k++) { const a = k * 0.9; ctx.beginPath(); ctx.moveTo(b.x + Math.cos(a) * b.r * 1.3, b.y + Math.sin(a) * b.r * 1.3); ctx.lineTo(b.x + Math.cos(a + 2.6) * b.r * 1.3, b.y + Math.sin(a + 2.6) * b.r * 1.3); ctx.stroke(); }
    }
    if (b.stunT > 0) {
      const H = b.nodes[0];
      for (let k = 0; k < 3; k++) {
        const a = f.t * 6 + (k * TAU) / 3;
        ctx.fillStyle = "#fff6a8"; ctx.font = `${Math.max(8, b.r * 0.7)}px system-ui`; ctx.textAlign = "center";
        ctx.fillText("✦", H.x + Math.cos(a) * b.r * 0.6, H.y - b.r * 0.6 + Math.sin(a) * b.r * 0.25);
      }
    }
    if (b.flipped && !b.out) {
      const pinFrac = Math.min(1, b.flipT / (b.downT || 4));
      const w = b.r * 2.2, y = b.y - b.r * 1.8 - 4;
      ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.fillRect(b.x - w / 2 - 1, y - 1, w + 2, 6);
      ctx.fillStyle = pinFrac > 0.7 ? "#ff6b4a" : "#ffd66b"; ctx.fillRect(b.x - w / 2, y, w * pinFrac, 4);
    }
  }
  if (f.shoe) {
    const s = f.shoe, u = Math.min(1, s.t / s.tele);
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.a);
    if (!s.down) {
      // the shadow grows and darkens as the shoe comes down
      ctx.fillStyle = `rgba(20,14,8,${0.12 + 0.45 * u})`; ctx.beginPath(); ctx.ellipse(0, 0, s.rx * (1.5 - 0.5 * u), s.ry * (1.5 - 0.5 * u), 0, 0, TAU); ctx.fill();
    } else {
      // the sole, with its tread
      ctx.fillStyle = "#3a2e26"; ctx.strokeStyle = "#1a120c"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, 0, s.rx, s.ry, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "rgba(0,0,0,0.5)"; ctx.lineWidth = 2.5;
      for (let k = -3; k <= 3; k++) { ctx.beginPath(); ctx.moveTo(k * s.rx * 0.25, -s.ry * 0.8); ctx.lineTo(k * s.rx * 0.25 + 4, s.ry * 0.8); ctx.stroke(); }
    }
    ctx.restore();
  }
  for (const gl of f.globs) {
    if (gl.kind === "bomb") {
      // a shadow on the ground and the bomb up in the air above it
      ctx.fillStyle = "rgba(40,25,10,0.3)"; ctx.beginPath(); ctx.ellipse(gl.x, gl.y, gl.r * 1.1, gl.r * 0.7, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = "#ff9a3c"; ctx.strokeStyle = "#7a2a08"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(gl.x, gl.y - gl.z, gl.r * (1 + gl.z / 120), 0, TAU); ctx.fill(); ctx.stroke();
      continue;
    }
    ctx.fillStyle = gl.kind === "web" ? "rgba(245,245,238,0.9)" : "rgba(160,215,45,0.9)"; ctx.strokeStyle = gl.kind === "web" ? "rgba(180,180,170,0.9)" : "rgba(70,100,20,0.8)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(gl.x, gl.y, gl.r, 0, TAU); ctx.fill(); ctx.stroke();
  }
  if (SHOW_HITBOXES) for (const b of f.all) if (!b.dead) for (const p of b.parts()) {
    ctx.strokeStyle = p.kind === "weapon" ? "#ff3b3b" : p.kind === "head" ? "#ffd400" : p.kind === "abdomen" ? "#3bd1ff" : p.kind === "leg" ? "#ffffff" : "#9cff6b";
    ctx.lineWidth = 0.7; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.stroke();
  }
  for (const p of f.parts) {
    ctx.globalAlpha = 1 - p.t / p.life;
    if (p.ring) {
      const u = p.t / p.life;
      ctx.strokeStyle = p.col; ctx.lineWidth = 3 * (1 - u) + 0.5; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.3 + u * 1.4), 0, TAU); ctx.stroke();
      continue;
    }
    if (p.streak) {
      ctx.strokeStyle = p.col; ctx.lineWidth = p.r; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); ctx.stroke();
      continue;
    }
    if (p.leg) {
      const a = p.a + p.t * 9 * Math.max(0, 1 - p.t * 1.5);
      ctx.strokeStyle = p.col; ctx.lineWidth = Math.max(1.5, p.r * 0.15); ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(p.x - Math.cos(a) * p.r, p.y - Math.sin(a) * p.r); ctx.lineTo(p.x, p.y); ctx.lineTo(p.x + Math.cos(a + 0.8) * p.r * 0.8, p.y + Math.sin(a + 0.8) * p.r * 0.8); ctx.stroke();
      continue;
    }
    ctx.fillStyle = p.col; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.font = "bold 12px system-ui, sans-serif"; ctx.textAlign = "center";
  for (const tx of f.texts) {
    ctx.globalAlpha = 1 - tx.t / 1.1;
    ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,0.65)"; ctx.strokeText(tx.s, tx.x, tx.y);
    ctx.fillStyle = tx.col; ctx.fillText(tx.s, tx.x, tx.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  ctx.restore();
}
