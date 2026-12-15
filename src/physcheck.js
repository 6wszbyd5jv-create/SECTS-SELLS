// Physics check (?physcheck=N): runs N fights for every species and counts glitches, per species.
//   feet snap   a foot moved more than half a leg in one step (a leg "jumping across the screen")
//   overstretch a foot ended up more than 15% past the leg's reach
//   body snap   a body segment moved more than 3 body-radii in one step
//   bad number  a position that is not a number
// "at leap" and "at flip" say how many of the foot snaps happened on the step a leap or a flip started or ended.
import { Fight } from "./fight.js";
import { genArena } from "./arenamap.js";
import { speciesBug } from "./bug.js";
import { D } from "./data.js";
import { pick } from "./rng.js";

export function physCheck(n) {
  const rows = [];
  for (const sp of D.species) {
    const m = {
      id: sp.id,
      name: sp.name,
      steps: 0,
      snap: 0,
      snapLeap: 0,
      snapFlip: 0,
      over: 0,
      overMax: 0,
      body: 0,
      bad: 0,
      worst: 0,
    };
    for (let r = 0; r < n; r++) {
      const others = [pick(D.species).id, pick(D.species).id, pick(D.species).id];
      const bugs = [speciesBug(sp.id), speciesBug(sp.id), ...others.map((id) => speciesBug(id))];
      const f = new Fight(genArena(7000 + r), bugs, { quiet: true, seed: 900 + r });
      const mine = [f.sides[0].bodies[0], f.sides[1].bodies[0]];
      for (const c of mine) {
        c._pf = c.legs.map((l) => {
          const a = c.legAttach(l);
          return [l.fx - a.x, l.fy - a.y];
        });
        c._pn = c.nodes.map((nd) => [nd.x, nd.y]);
        c._leap = c.leapT > 0;
        c._flip = c.flipped;
      }
      let guard = 0;
      while (!f.over && guard++ < 120 * 60) {
        f.step(1 / 120);
        for (const c of mine) {
          m.steps++;
          const leapChange = c._leap !== c.leapT > 0,
            flipChange = c._flip !== !!c.flipped;
          c._leap = c.leapT > 0;
          c._flip = !!c.flipped;
          c.legs.forEach((l, i) => {
            if (!l.alive) return;
            const reach = c.legReach(l) || 1;
            if (!Number.isFinite(l.fx) || !Number.isFinite(l.fy)) {
              m.bad++;
              return;
            }
            // measured against the hip, so the whole body being carried or knocked is not counted as a leg glitch
            const a = c.legAttach(l);
            const [px, py] = c._pf[i];
            const jump = Math.hypot(l.fx - a.x - px, l.fy - a.y - py) / reach;
            if (jump > 0.5) {
              m.snap++;
              if (leapChange) m.snapLeap++;
              if (flipChange) m.snapFlip++;
              m.worst = Math.max(m.worst, jump);
            }
            c._pf[i] = [l.fx - a.x, l.fy - a.y];
            const st = Math.hypot(l.fx - a.x, l.fy - a.y) / reach;
            if (st > 1.15) {
              m.over++;
              m.overMax = Math.max(m.overMax, st);
            }
          });
          c.nodes.forEach((nd, i) => {
            if (!Number.isFinite(nd.x) || !Number.isFinite(nd.y)) {
              m.bad++;
              return;
            }
            const [px, py] = c._pn[i];
            if (Math.hypot(nd.x - px, nd.y - py) > 3 * c.R) m.body++;
            c._pn[i] = [nd.x, nd.y];
          });
        }
      }
    }
    rows.push(m);
  }
  const per = (v, m) => (v / (m.steps / 120)).toFixed(2); // events per second of fighting
  rows.sort((a, b) => b.snap + b.over + b.body * 10 - (a.snap + a.over + a.body * 10));
  for (const m of rows) {
    console.log(
      `[physcheck] ${m.name.padEnd(18)} feet snap ${String(m.snap).padStart(5)} (${per(m.snap, m)}/s, at leap ${m.snapLeap}, at flip ${m.snapFlip}, worst ${m.worst.toFixed(2)} legs)` +
        ` | overstretch ${String(m.over).padStart(5)} (max ${m.overMax.toFixed(2)}) | body snap ${m.body} | bad number ${m.bad}`,
    );
  }
  console.log("[physcheck] done");
}
