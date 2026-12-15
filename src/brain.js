// How a bug decides what to do each moment (its movement and attack choices).
import { sfx } from "./audio.js";
import { D } from "./data.js";
import { clamp, random, rnd } from "./rng.js";
import { TAU, angDiff, now } from "./shared.js";

// ---------------------------------------------------------------- brains
// A brain picks where the bug wants to go. Bugs try, but they're clumsy: they aim late,
// drift off line and overshoot.
export function brain(c, dt, enemy, bounds, calm = 1) {
  const g = c.g;
  const ai =
    c.ai ||
    (c.ai = {
      heading: c.heading(),
      t: 0,
      hopT: rnd(0.4, 1.2),
      dir: random() < 0.5 ? 1 : -1,
      wingT: rnd(2, 4),
      err: 0,
      aim: c.heading(),
    });
  ai.t -= dt;
  // clumsiness: a wandering aiming error
  ai.err += rnd(-1, 1) * dt * 3;
  ai.err *= 1 - dt * 0.6;
  ai.err = clamp(ai.err, -0.9, 0.9);
  const x = c.x,
    y = c.y;
  const toE = enemy ? Math.atan2(enemy.y - y, enemy.x - x) : null;
  const dE = enemy ? Math.hypot(enemy.x - x, enemy.y - y) : 1e9;
  // a shadow overhead: run! (zigzaggers zigzag, leapers leap, everyone else just bolts)
  if (enemy?.isShadow) {
    let away = Math.atan2(y - enemy.y, x - enemy.x) + ai.err * 0.6;
    // don't flee into a wall: near an edge, veer along it toward open ground
    const m = c.R * 3,
      edge = x < bounds.x0 + m || x > bounds.x1 - m || y < bounds.y0 + m || y > bounds.y1 - m;
    if (edge)
      away += angDiff(Math.atan2((bounds.y0 + bounds.y1) / 2 - y, (bounds.x0 + bounds.x1) / 2 - x), away) * 0.65;
    if (g.escape === "zigzag") {
      ai.zz = (ai.zz || 0) - dt;
      if (ai.zz <= 0) {
        ai.zz = rnd(0.15, 0.3);
        ai.zig = -(ai.zig || 1);
      }
      away += ai.zig * 0.6;
    }
    if (g.escape === "leapaway" || g.parts?.hindLegs === "jumper") {
      ai.pieceCd = (ai.pieceCd || 0) - dt;
      if (ai.pieceCd <= 0) {
        ai.pieceCd = rnd(1.3, 2.2);
        const sp =
          Math.max(70, D.config.speeds[g.speed]) * (g.parts?.hindLegs === "jumper" ? 1.3 + 0.5 * (g.hind || 1) : 0.9);
        c.impulse(Math.cos(away) * sp, Math.sin(away) * sp);
        c.leapT = 0.3;
        c.hop = 1;
      }
    }
    c.dashing = true;
    ai.aim = away;
    c.intent = { ang: away, thr: calm };
    return;
  }
  // reflexes: what it does when a foe gets close
  ai.rxCd = (ai.rxCd || 0) - dt;
  const rx = g.reflex || "calm";
  if (
    rx !== "calm" &&
    rx !== "kick" &&
    enemy &&
    !enemy.isGoal &&
    !ai.rxT &&
    ai.rxCd <= 0 &&
    dE < c.R * 3.2 + (enemy.r || 0) * 2.2
  ) {
    ai.rxT = { thrash: 1.2, curl: 1.6, bolt: 0.9, rear: 1.3, turn: 1.8 }[rx];
    ai.rxCd = ai.rxT + 2.5;
    c.curlUsed = false;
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
      if (ai.flail <= 0) {
        ai.flail = rnd(0.12, 0.25);
        ai.flailDir = random() < 0.5 ? -1 : 1;
      }
      c.wOm += rnd(-40, 40);
      c.intent = { ang: h + ai.flailDir * 1.6, thr: 0.5 };
    } else if (rx === "curl") {
      c.curled = true;
      c.intent = { ang: h, thr: 0 };
    } else if (rx === "turn") {
      // swing the rear toward the foe, so stingers and sprays face it
      c.intent = { ang: toE + Math.PI, thr: 0.12 };
    } else if (rx === "bolt") {
      c.bolting = true;
      c.intent = { ang: toE + Math.PI + ai.err * 0.5, thr: 1 };
    } else {
      c.braced = true;
      c.wOm *= 0.7;
      c.wTh *= 0.9;
      c.intent = { ang: toE, thr: 0 };
    }
    ai.aim = c.intent.ang;
    c.hop = Math.max(0, (c.hop || 0) - dt * 3);
    return;
  }
  let ang = c.heading(),
    thr = 1;
  // aggression: how hard it pulls toward the enemy (mild drifts that way, savage beelines)
  let aggro = enemy ? (enemy.isGoal ? 0.7 : D.config.aggressionPull[g.aggression || 1]) : 0;
  if (enemy?.isPrey && !c.isPrey) aggro = Math.max(aggro, 0.6); // a cricket in sight: even a mild bug goes for it
  // a foe that is down (flipped, webbed, stunned or held) draws a bug in, if it has any fight in it at all
  if (enemy && (enemy.flipped || enemy.webT > 0 || enemy.stunT > 0 || enemy.heldBy) && aggro > 0.1)
    aggro = Math.min(1, aggro + 0.35);
  const lean = (a, k = aggro) => (enemy ? a + angDiff(toE, a) * k : a);
  // Behavior pieces: when a foe is sensed, a mild bug uses its Escape and a pushier one its Approach (if it has one);
  // otherwise it just wanders its own way (its movement style). Each piece is inherited on its own.
  const foe = enemy && !enemy.isGoal ? enemy : null;
  let piece = null;
  ai.escT = (ai.escT || 0) - dt;
  ai.pieceCd = (ai.pieceCd || 0) - dt;
  if (foe) {
    const close = dE < c.R * 4.5 + (foe.r || 0);
    if (g.escape && g.escape !== "noescape" && aggro < 0.3 && (close || ai.escT > 0)) piece = "escape";
    else if (g.approach && g.approach !== "noapproach" && aggro >= 0.3) piece = "approach";
  }
  if (piece === "escape") {
    if (ai.escT <= 0) ai.escT = rnd(0.8, 1.5); // once it starts running, it keeps going a moment
    const away = toE + Math.PI;
    switch (g.escape) {
      case "runaway":
        ang = away + ai.err * 0.4;
        thr = 1;
        c.dashing = true;
        break;
      case "zigzag":
        ai.zz = (ai.zz || 0) - dt;
        if (ai.zz <= 0) {
          ai.zz = rnd(0.18, 0.32);
          ai.zig = -(ai.zig || 1);
        }
        ang = away + ai.zig * 0.8;
        thr = 1;
        c.dashing = true;
        break;
      case "freeze":
        ang = c.heading();
        thr = 0;
        c.dashing = false;
        ai.escT = Math.min(ai.escT, 0.3);
        break;
      case "leapaway":
        ang = away;
        thr = 0.4;
        if (ai.pieceCd <= 0 && !c.flipped) {
          ai.pieceCd = rnd(1.2, 2);
          const sp =
            Math.max(70, D.config.speeds[g.speed]) *
            (g.parts?.hindLegs === "jumper" ? 1.3 + 0.5 * (g.hind || 1) : 0.9) *
            calm;
          const a = away + rnd(-0.6, 0.6);
          c.impulse(Math.cos(a) * sp, Math.sin(a) * sp);
          c.leapT = 0.3;
          c.hop = 1;
          if (c.inFight) sfx("hop", 0.12);
        }
        break;
    }
  } else if (piece === "approach") {
    const gap = dE - (foe.r || 0) - c.R;
    c.dashing = false;
    switch (g.approach) {
      case "beeline":
        ang = toE;
        thr = 1;
        break;
      case "sprint":
        ai.runT = (ai.runT ?? 0.4) - dt;
        if (ai.runT <= 0) {
          ai.running = !ai.running;
          ai.runT = ai.running ? rnd(0.4, 0.8) : rnd(0.12, 0.3);
          if (ai.running) ai.heading = toE + rnd(-0.3, 0.3);
        }
        ang = ai.heading;
        thr = ai.running ? 1 : 0.05;
        c.dashing = ai.running;
        break;
      case "stalk": {
        // creep, freezing while watched or while the prey moves; pounce when close and lined up
        if (ai.rearArmed === undefined) {
          const P = g.parts,
            tf = P?.segs[P.segs.length - 1]?.feat;
          ai.rearArmed =
            ["jaws", "none", "plate", "sprayer"].includes(P?.head.kind) &&
            P?.arms === "none" &&
            ["stinger", "forceps", "bombardier", "acid", "spikes"].includes(tf);
        }
        const face = ai.rearArmed ? toE + Math.PI : toE;
        const watched = foe.heading && Math.abs(angDiff(foe.heading(), toE + Math.PI)) < 0.7;
        const ev = foe.vel ? foe.vel() : { x: 0, y: 0 },
          moving = Math.hypot(ev.x, ev.y) > 25;
        if (gap < c.R * 2.4 && ai.pieceCd <= 0 && Math.abs(angDiff(face, c.heading())) < 0.5) {
          ai.pieceCd = rnd(1.4, 2.2);
          const sp = Math.max(90, D.config.speeds[g.speed]) * 3 * calm;
          c.impulse(Math.cos(toE) * sp, Math.sin(toE) * sp);
          c.lungeT = 0.35;
          if (c.inFight) sfx("hop", 0.15);
        }
        ang = face + (watched || moving ? Math.sin(now() / 260 + c.R) * 0.25 : 0);
        thr = ai.pieceCd > 1 ? 0.05 : watched || moving ? 0.02 : 0.32;
        break;
      }
      case "rush":
        ai.rushT = (ai.rushT || 0) - dt;
        ai.backT = (ai.backT || 0) - dt;
        if (gap < c.R * 5 && ai.rushT <= -1.2 && ai.backT <= 0) ai.rushT = rnd(0.45, 0.7);
        if (ai.rushT > 0) {
          ang = toE;
          thr = 1;
          c.dashing = true;
          if (ai.rushT < dt * 2) ai.backT = rnd(0.8, 1.4);
        } else if (ai.backT > 0) {
          ang = toE + Math.PI;
          thr = 0.35;
        } else {
          ang = toE;
          thr = 0.02;
        }
        break;
      case "circle":
        // orbit at a distance, then dive straight in
        ai.diveT = (ai.diveT || 0) - dt;
        if (ai.diveT <= -rnd(1.5, 2.5) && gap < c.R * 7) ai.diveT = rnd(0.4, 0.6);
        if (ai.diveT > 0) {
          ang = toE;
          thr = 1;
          c.dashing = true;
        } else {
          ang = toE + (ai.dir || 1) * (gap > c.R * 4 ? 1.1 : 1.6);
          thr = 0.8;
        }
        break;
    }
  }
  if (!piece && ai.lastPiece && g.move !== "darter") c.dashing = false; // done chasing or fleeing: back to its normal pace
  ai.lastPiece = piece;
  if (!piece)
    switch (g.move) {
      case "scuttle":
        if (ai.t <= 0) {
          ai.t = rnd(0.4, 1.1);
          ai.heading = lean(ai.heading + rnd(-2, 2));
          ai.s = random() < 0.15 * (1 - aggro) ? 0.1 : rnd(0.5, 1);
        }
        ang = ai.heading;
        thr = ai.s ?? 1;
        break;
      case "bouncer": {
        if (ai.t <= 0) {
          ai.t = rnd(1.5, 3);
          ai.heading += rnd(-0.15, 0.15);
          if (random() < 0.35) ai.sniffT = rnd(0.25, 0.6);
        }
        // now and then an ant stops to sweep its antennae, then carries on
        if (ai.sniffT > 0) {
          ai.sniffT -= dt;
          thr = 0.03;
        }
        // its straight line bends toward the enemy as fast as its temper allows
        if (enemy) ai.heading += angDiff(toE, ai.heading) * Math.max(0.25, aggro) * dt * 2;
        const H = c.nodes[0],
          m = c.R * 1.2;
        if ((H.x < bounds.x0 + m && Math.cos(ai.heading) < 0) || (H.x > bounds.x1 - m && Math.cos(ai.heading) > 0))
          ai.heading = Math.PI - ai.heading;
        if ((H.y < bounds.y0 + m && Math.sin(ai.heading) < 0) || (H.y > bounds.y1 - m && Math.sin(ai.heading) > 0))
          ai.heading = -ai.heading;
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
          ai.heading = a;
          c.hop = 1;
          c.leapT = 0.3;
          if (c.inFight) sfx("hop", 0.12);
        }
        break;
      case "chaser": {
        // a hunter runs in sprints and stops to re-aim, like a tiger beetle (they go nearly blind at full speed)
        ai.runT = (ai.runT ?? rnd(0.3, 0.7)) - dt;
        if (ai.runT <= 0) {
          ai.running = !ai.running;
          ai.runT = ai.running ? rnd(0.4, 0.8) : rnd(0.12, 0.3);
          if (ai.running) ai.heading = lean(ai.heading + rnd(-0.8, 0.8), Math.min(1, aggro + 0.35));
        }
        ang = ai.heading;
        thr = ai.running ? 1 : 0.05;
        c.dashing = ai.running && !!enemy && !enemy.isGoal;
        break;
      }
      case "stalker": {
        // creeps toward prey, freezing whenever it turns this way; sways while frozen; pounces when close.
        // A bug whose only weapon is on its rear stalks the same way, then turns and backs into its prey.
        ai.pounceCd = (ai.pounceCd || 0) - dt;
        if (ai.rearArmed === undefined) {
          const P = g.parts,
            tf = P?.segs[P.segs.length - 1]?.feat;
          ai.rearArmed =
            ["jaws", "none", "plate", "sprayer"].includes(P?.head.kind) &&
            P?.arms === "none" &&
            ["stinger", "forceps", "bombardier", "acid", "spikes"].includes(tf);
        }
        if (enemy && !enemy.isGoal) {
          const face = ai.rearArmed ? toE + Math.PI : toE;
          const eh = enemy.heading ? enemy.heading() : 0,
            watched = Math.abs(angDiff(eh, toE + Math.PI)) < 0.7;
          const ev = enemy.vel ? enemy.vel() : { x: 0, y: 0 },
            moving = Math.hypot(ev.x, ev.y) > 25;
          const gap = dE - (enemy.r || 0) - c.R;
          if (gap < c.R * 2.4 && ai.pounceCd <= 0 && Math.abs(angDiff(face, c.heading())) < 0.5) {
            // pounce: a burst straight at the prey (and the arms shoot out, if it has grabbing arms)
            ai.pounceCd = rnd(1.4, 2.2);
            const sp = Math.max(90, D.config.speeds[g.speed]) * 3 * calm;
            c.impulse(Math.cos(toE) * sp, Math.sin(toE) * sp);
            c.lungeT = 0.35;
            if (c.inFight) sfx("hop", 0.15);
          }
          ang = face + (watched || moving ? Math.sin(now() / 260 + c.R) * 0.25 : 0);
          thr = ai.pounceCd > 1 ? 0.05 : watched || moving ? 0.02 : 0.32;
        } else {
          if (ai.t <= 0) {
            ai.t = rnd(1.2, 2.5);
            ai.heading += rnd(-1, 1);
            ai.creep = random() < 0.5;
          }
          ang = ai.heading;
          thr = ai.creep ? 0.3 : 0.02;
        }
        break;
      }
      case "scurrier": {
        // bursts and stops, preferring the walls; zigzags away when something comes close
        ai.runT = (ai.runT ?? rnd(0.2, 0.6)) - dt;
        ai.zig ||= 1;
        const threat = enemy && !enemy.isGoal && dE < 95;
        if (ai.runT <= 0) {
          ai.running = threat || !ai.running;
          ai.runT = ai.running ? rnd(0.35, 1.1) : rnd(0.25, 0.9);
          ai.zig = (ai.zig || 1) * -1;
        }
        if (threat) {
          ang = toE + Math.PI + ai.zig * 0.7;
          ai.running = true;
        } else {
          const dl = x - bounds.x0,
            dr = bounds.x1 - x,
            dtp = y - bounds.y0,
            db = bounds.y1 - y,
            m = Math.min(dl, dr, dtp, db);
          let nx = 0,
            ny = 0;
          if (m === dl) nx = -1;
          else if (m === dr) nx = 1;
          else if (m === dtp) ny = -1;
          else ny = 1;
          if (ai.t <= 0) {
            ai.t = rnd(2, 5);
            if (random() < 0.5) ai.dir *= -1;
          }
          ang = m > c.R * 3 ? lean(Math.atan2(ny, nx) + rnd(-0.3, 0.3), aggro) : Math.atan2(nx * ai.dir, -ny * ai.dir);
          ai.hugging = m < c.R * 3;
        }
        thr = ai.running ? 1 : 0.02;
        c.dashing = ai.running;
        break;
      }
      case "ambusher": {
        // sits and waits; rushes prey that wanders close; then backs off and waits again
        ai.rushT = (ai.rushT || 0) - dt;
        ai.backT = (ai.backT || 0) - dt;
        if (enemy && !enemy.isGoal && dE < c.R * 6 + (enemy.r || 0) && ai.rushT <= -1.2 && ai.backT <= 0) {
          ai.rushT = rnd(0.45, 0.7);
        }
        if (ai.rushT > 0) {
          ang = toE;
          thr = 1;
          c.dashing = true;
          if (ai.rushT < dt * 2) ai.backT = rnd(0.8, 1.4);
        } else if (ai.backT > 0 && enemy) {
          ang = toE + Math.PI;
          thr = 0.35;
          c.dashing = false;
        } else {
          c.dashing = false;
          if (ai.t <= 0) {
            ai.t = rnd(2.5, 5);
            ai.heading += rnd(-1.4, 1.4);
            ai.creep = random() < 0.3;
          }
          ang = enemy && !enemy.isGoal ? toE : ai.heading;
          thr = enemy?.isGoal ? 0.6 : ai.creep ? 0.4 : 0.02;
        }
        break;
      }
      case "hider":
        // runs in short bursts when a foe gets close, then goes back to wandering for a while
        ai.fleeCd = (ai.fleeCd || 0) - dt;
        if (enemy && !enemy.isGoal && dE < 130 && ai.fleeCd <= 0 && !(ai.fleeT > 0)) {
          ai.fleeT = rnd(1, 1.6);
          ai.fleeCd = ai.fleeT + rnd(2.5, 4);
        }
        if (ai.fleeT > 0 && enemy) {
          ai.fleeT -= dt;
          ang = lean(toE + Math.PI + ai.dir * 0.3, aggro * 0.5);
        } else {
          ai.fleeT = 0;
          if (ai.t <= 0) {
            ai.t = rnd(0.8, 1.6);
            ai.heading += rnd(-1.5, 1.5);
          }
          ang = lean(ai.heading, aggro * 0.6);
          thr = 0.5;
        }
        break;
      case "darter":
        // sits, then dashes; an aggressive darter dashes at its foe
        ai.dartT = (ai.dartT ?? rnd(0.3, 1)) - dt;
        if (ai.dartT <= 0) {
          if (c.dashing) {
            c.dashing = false;
            ai.dartT = rnd(0.6, 1.5);
          } else {
            c.dashing = true;
            ai.dartT = rnd(0.3, 0.5);
            ai.heading = lean(rnd(0, TAU)) + rnd(-0.25, 0.25);
          }
        }
        ang = c.dashing ? ai.heading : enemy ? lean(c.heading(), aggro * 0.5) : c.heading();
        thr = c.dashing ? 1 : 0.04;
        break;
      case "lurker":
        // holds still and watches; turns to face anything close, and creeps now and then
        if (ai.t <= 0) {
          ai.t = rnd(1, 2.5);
          ai.creep = random() < 0.3;
          ai.heading += rnd(-1, 1);
        }
        // a foe in sight gets stalked: it creeps toward it, then the arms do the rest
        ang = enemy && dE < 170 ? toE : ai.heading;
        thr = enemy && dE < 170 ? 0.3 + aggro * 0.3 : ai.creep ? 0.35 : 0.03;
        break;
      case "flyer":
        // short wavering flights, then a rest on the ground; a fierce flyer flies at its foe
        ai.flyT = (ai.flyT ?? rnd(0.3, 1)) - dt;
        if (ai.flyT <= 0) {
          c.flying = !c.flying;
          ai.flyT = c.flying ? rnd(0.7, 1.5) : rnd(0.5, 1.3);
          if (c.flying) ai.heading = lean(ai.heading + rnd(-1.5, 1.5));
        }
        ang = (c.flying ? lean(ai.heading, aggro * 0.8) : ai.heading) + Math.sin(now() / 180 + c.R) * 0.6;
        thr = c.flying ? 1 : 0.1;
        if (c.flying) c.hop = 1;
        break;
      case "crawler":
        // drags itself along in long, lazy curves
        if (ai.t <= 0) {
          ai.t = rnd(2, 4);
          ai.turnRate = rnd(-0.4, 0.4);
        }
        ai.heading += (ai.turnRate || 0) * dt;
        ang = lean(ai.heading, aggro * 0.3);
        thr = 0.45 + 0.4 * Math.max(0, Math.sin(now() / 420 + c.R)); // crawls in surges
        break;
      case "hugger": {
        const dl = x - bounds.x0,
          dr = bounds.x1 - x,
          dt_ = y - bounds.y0,
          db = bounds.y1 - y;
        const m = Math.min(dl, dr, dt_, db);
        if (ai.t <= 0) {
          ai.t = rnd(4, 8);
          if (random() < 0.5) ai.dir *= -1;
        }
        let nx = 0,
          ny = 0;
        if (m === dl) nx = -1;
        else if (m === dr) nx = 1;
        else if (m === dt_) ny = -1;
        else ny = 1;
        const along = Math.atan2(nx * ai.dir, -ny * ai.dir);
        ang = m > c.R * 2 ? Math.atan2(ny, nx) : along;
        ai.hugging = true;
        // an aggressive wall crawler leaves the wall to go after a foe that comes near
        if (enemy && dE < 70 + aggro * 90 && aggro > 0.3) {
          ang = lean(ang, Math.min(1, aggro + 0.2));
          ai.hugging = false;
        }
        break;
      }
    }
  // pauses: now and then a bug just stops for a moment, unless it's hunting a foe up close or the style already stops
  ai.pauseCd = (ai.pauseCd ?? rnd(1, 5)) - dt;
  if (ai.pauseT > 0) {
    ai.pauseT -= dt;
    thr = 0.02;
  } else if (ai.pauseCd <= 0) {
    ai.pauseCd = rnd(3, 7);
    const hunting = !!piece || (enemy && !enemy.isGoal && dE < 120 && aggro > 0.4);
    if (
      !hunting &&
      !["hopper", "darter", "flyer", "lurker", "stalker", "scurrier", "ambusher", "chaser"].includes(g.move)
    )
      ai.pauseT = enemy?.isGoal ? rnd(0.3, 0.8) : rnd(0.6, 2);
  }
  // a long body with no foe in sense winds about in slow curves and coils
  if (c.serpent && !enemy) {
    if (ai.t <= 0) {
      ai.t = rnd(1.5, 3.5);
      ai.coil = rnd(-1.3, 1.3);
    }
    ai.heading += (ai.coil || 0) * dt;
    ang = ai.heading;
    thr = Math.max(thr, 0.6);
  }
  // look ahead: steer off walls and stones instead of ploughing into them
  if (!ai.hugging && g.move !== "bouncer") {
    const H = c.nodes[0],
      look = c.R * 2.6,
      m = c.R * 1.4;
    const px = H.x + Math.cos(ang) * look,
      py = H.y + Math.sin(ang) * look;
    let block = px < bounds.x0 + m || px > bounds.x1 - m || py < bounds.y0 + m || py > bounds.y1 - m;
    if (!block && c.ring && Math.hypot(px - c.ring.x, py - c.ring.y) > c.ring.r - m * 0.6) block = true;
    if (!block && c.obs)
      for (const o of c.obs)
        if (Math.hypot(px - o.x, py - o.y) < o.r + c.R * 0.8) {
          block = true;
          break;
        }
    if (block) {
      const cx = c.ring ? c.ring.x : (bounds.x0 + bounds.x1) / 2,
        cy = c.ring ? c.ring.y : (bounds.y0 + bounds.y1) / 2;
      ang += angDiff(Math.atan2(cy - y, cx - x), ang) * 0.7;
      thr *= 0.45;
      if (g.move === "scuttle" || g.move === "hider") ai.heading = ang;
    }
  }
  ai.hugging = false;
  // stuck: pushing hard but going nowhere for a while, so pick a new way out
  const v = c.vel();
  if (thr > 0.5 && Math.hypot(v.x, v.y) < 12) ai.stuck = (ai.stuck || 0) + dt;
  else ai.stuck = 0;
  if (ai.stuck > 0.8) {
    ai.stuck = 0;
    ai.heading = enemy?.isGoal
      ? toE + (random() < 0.5 ? -1 : 1) * rnd(0.9, 1.5)
      : c.heading() + Math.PI + rnd(-0.8, 0.8);
    ai.aim = ai.heading;
    ai.err = 0;
  }
  if (ai.stuck > 0.4) {
    ang = c.heading() + Math.PI * 0.6 * ai.dir;
    thr = 0.6;
  }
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
      const a = c.intent.ang + rnd(-0.2, 0.2),
        sp = Math.max(60, D.config.speeds[g.speed]) * (1.3 + 0.5 * (g.hind || 1));
      c.impulse(Math.cos(a) * sp, Math.sin(a) * sp);
      c.leapT = 0.36;
      c.hop = 1;
      if (c.inFight) sfx("hop", 0.12);
    }
  }
  // wings: a flutter now and then on top of everything else
  if (g.parts && g.parts.segs[0]?.feat === "wings") {
    ai.wingT -= dt;
    if (ai.wingT <= 0 && !c.flipped) {
      ai.wingT = rnd(2.5, 4.5);
      // flutter away from a nearby foe, or at it if the bug is spoiling for a fight
      const a = enemy && dE < 140 ? (aggro > 0.4 ? toE : toE + Math.PI) + rnd(-0.5, 0.5) : rnd(0, TAU),
        sp = Math.max(D.config.speeds[g.speed], 60) * 2.4;
      c.impulse(Math.cos(a) * sp, Math.sin(a) * sp);
      c.hop = 1;
    }
  }
  c.hop = Math.max(0, (c.hop || 0) - dt * 3);
}
