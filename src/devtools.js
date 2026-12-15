// Test and debug tools: the ?auto autopilot and the ?sim, ?traitsim, ?stompsim, ?speciessim and ?roster checks.
import { arenaSize, eventMap, sellBug, showArena } from "./arena.js";
import { archetype, baseGenes, bugWith, makeBug, randomHybrid, randomSpeciesBug, speciesBug } from "./bug.js";
import { S, el, params, ui } from "./core.js";
import { D } from "./data.js";
import { newDay } from "./days.js";
import { portrait } from "./drawbug.js";
import { Fight } from "./fight.js";
import { genArena } from "./arenamap.js";
import { fromPreset, presetById } from "./morph.js";
import { physCheck } from "./physcheck.js";
import { crickets } from "./races.js";
import { chance, pick } from "./rng.js";
import { traitTags } from "./sandbox.js";
import { save } from "./save.js";
import { showShop } from "./shop.js";
import { showTank } from "./tank.js";

// ---------------------------------------------------------------- test autopilot (?auto)
export function autopilot(dt) {
  S.autoT += dt;
  if (S.autoT < 0.5) return;
  S.autoT = 0;
  const click = (sel) => {
    const b = [...document.querySelectorAll(sel)].find((x) => !x.disabled);
    if (b) b.click();
    return !!b;
  };
  if (S.screen === "title") {
    click(".modal button");
    return;
  }
  if (S.autoN++ > 60) return;
  if (S.screen === "tank") {
    if (S.autoN % 4 === 1) {
      showShop();
      return;
    }
    if (save.bugs.length > 3 && chance(0.3)) {
      S.focus = pick(save.bugs).id;
      S.sellArm = S.focus;
      sellBug();
      return;
    }
    showArena();
    return;
  }
  if (S.screen === "shop") {
    const buys = [...document.querySelectorAll(".pagemain button.small")].filter((b) => !b.disabled);
    if (buys.length && chance(0.6)) {
      pick(buys).click();
      return;
    }
    showArena();
    return;
  }
  if (S.screen === "arena") {
    const watch = [...document.querySelectorAll(".pagemain button")].find(
      (b) => !b.disabled && b.textContent.startsWith("Watch"),
    );
    if (watch) {
      watch.click();
      return;
    }
    newDay();
    showArena();
    return;
  }
  if (S.screen === "fight" && S.fight?.ended) {
    const buy = [...document.querySelectorAll(".modal button")].find(
      (b) => !b.disabled && b.textContent.startsWith("Buy"),
    );
    if (buy && chance(0.3)) {
      buy.click();
      return;
    }
    if (chance(0.7)) showArena();
    else showTank();
  }
}

// Trait check (?traitsim): many random 6-bug free-for-alls; how often each trait ends up the winner.
export function traitSim() {
  const rounds = Number(params.get("traitsim")) || 150,
    n = 6,
    seen = {},
    won = {};
  const [W, H] = arenaSize(n);
  for (let r = 0; r < rounds; r++) {
    const bugs = Array.from({ length: n }, () => (Math.random() < 0.5 ? randomSpeciesBug() : randomHybrid()));
    const f = new Fight(genArena(Math.floor(Math.random() * 1e9), W, H), bugs, { quiet: true });
    while (!f.over) f.step(1 / 120);
    bugs.forEach((b, i) => {
      for (const t of new Set(traitTags(b))) {
        seen[t] = (seen[t] || 0) + 1;
        if (i === f.result.winner) won[t] = (won[t] || 0) + 1;
      }
    });
  }
  const rows = Object.keys(seen)
    .map((t) => [t, seen[t], (((won[t] || 0) / seen[t]) * n).toFixed(2)])
    .sort((a, b) => b[2] - a[2]);
  console.log(
    "[traitsim] (1.00 = average; above wins more) " + rows.map((r) => `${r[0]}=${r[2]}(${r[1]})`).join(" | "),
  );
  console.log("[traitsim] done");
}

// Balance check (?sim): many headless fights, results to the console.
export function runSim() {
  const N = 40;
  const tally = (label, mk, foeMk) => {
    const out = { win: 0, loss: 0, draw: 0, ko: 0, pin: 0, time: 0, died: 0 };
    const zs = { me: {}, foe: {} };
    for (let i = 0; i < N; i++) {
      const f = new Fight(genArena(Math.floor(Math.random() * 1e9)), mk(), foeMk());
      while (!f.over) f.step(1 / 120);
      const r = f.result;
      for (const side of ["me", "foe"])
        for (const [k, v] of Object.entries(f.stats?.[side] || {})) zs[side][k] = (zs[side][k] || 0) + v;
      if (r.winner === "me") out.win++;
      else if (r.winner === "foe") {
        out.loss++;
        if (r.how === "ko") out.died++;
      } else out.draw++;
      out[r.how]++;
    }
    console.log(
      `[sim] ${label}: win ${out.win} loss ${out.loss} draw ${out.draw} | ko ${out.ko} pin ${out.pin} time ${out.time} | died ${out.died} || me ${JSON.stringify(zs.me)} foe ${JSON.stringify(zs.foe)}`,
    );
  };
  const starter = (s) => () => {
    const { id, name, hue, ...genes } = s;
    return makeBug(genes, { name });
  };
  for (const n of [1, 2, 3, 5])
    for (const s of D.starters) tally(`${s.name} vs ${n}-upgrade challenger`, starter(s), () => bugWith(n));
  const mk = (o) => () => makeBug({ ...baseGenes(), hearts: 2, strength: 2, speed: 2, size: 2, ...o });
  const atk = { move: "chaser", weapon: "horn" },
    def = { move: "hugger", weapon: "spikes", defense: "shell" },
    flp = { move: "chaser", weapon: "stag" },
    man = { move: "chaser", weapon: "mantis" },
    spr = { move: "chaser", weapon: "spray" };
  tally("attacker vs flipper", mk(atk), mk(flp));
  tally("defender vs attacker", mk(def), mk(atk));
  tally("flipper vs defender", mk(flp), mk(def));
  tally("sprayer vs attacker", mk(spr), mk(atk));
  for (const id of ["long", "centipede", "stilts", "roly", "major", "honeypot"])
    tally(`${id} attacker vs beetle attacker`, mk({ ...atk, morph: fromPreset(presetById(id)) }), mk(atk));
  console.log("[sim] done");
}

// ---------------------------------------------------------------- dev tools run from boot
export function runDevTool() {
  if (params.has("physcheck")) {
    physCheck(Number(params.get("physcheck")) || 2);
    return true;
  }
  if (params.has("replaytest")) {
    // The same map, bugs and seed must give the same fight, every time (?replaytest=N fights).
    const N = Number(params.get("replaytest")) || 5;
    let same = 0;
    for (let i = 0; i < N; i++) {
      const bugs = [randomSpeciesBug(), randomSpeciesBug(), randomSpeciesBug()];
      const map = genArena(1000 + i);
      const seed = 5000 + i;
      const run = () => {
        const f = new Fight(map, JSON.parse(JSON.stringify(bugs)), { quiet: true, seed });
        while (!f.over) f.step(1 / 120);
        return JSON.stringify([f.t.toFixed(4), f.result]);
      };
      if (run() === run()) same++;
    }
    console.log(`[replaytest] ${same}/${N} fights replayed exactly`);
    return true;
  }
  if (params.has("sim")) {
    runSim();
    return true;
  }
  if (params.has("traitsim")) {
    traitSim();
    return true;
  }
  if (params.has("stompsim")) {
    // average stomps survived by each species (?stompsim=N runs per species)
    const N = Number(params.get("stompsim")) || 20,
      out = [];
    for (const sp of D.species) {
      let tot = 0;
      for (let i = 0; i < N; i++) {
        const f = new Fight(eventMap({ stomp: true }, 1), [speciesBug(sp.id)], { quiet: true, stomp: true });
        f.trace = params.has("trace") && sp.id === "cockroach" && i < 3;
        let last = null;
        while (!f.over) {
          f.step(1 / 120);
          if (
            params.has("trace") &&
            sp.id === "cockroach" &&
            i === 0 &&
            f.shoe &&
            f.shoe !== last &&
            (f.shoe.down || f.shoe.t > f.shoe.tele - 0.04)
          ) {
            const b = f.sides[0].bodies[0];
            console.log(
              "[trace] stomp",
              f.stompN,
              "tele",
              f.shoe.tele.toFixed(2),
              "notice",
              f.shoe.notice.toFixed(2),
              "dist",
              Math.hypot(b.x - f.shoe.x, b.y - f.shoe.y).toFixed(0),
              "speed",
              Math.hypot(b.vel().x, b.vel().y).toFixed(0),
              "aim",
              JSON.stringify(b.intent),
            );
            last = f.shoe;
          }
        }
        tot += f.survived;
      }
      out.push([sp.name, (tot / N).toFixed(1)]);
    }
    console.log(
      "[stompsim] " +
        out
          .sort((a, b) => b[1] - a[1])
          .map((r) => `${r[0]}=${r[1]}`)
          .join(" | "),
    );
    return true;
  }
  if (params.has("speciessim")) {
    // how often each purebred wins a 6-bug brawl (1.00 = average)
    // add &sumo for 1-on-1 sumo bouts instead (1.00 = average there too)
    const sumo = params.has("sumo"),
      race = params.get("race"),
      n = sumo ? 2 : race ? 4 : 6;
    const rounds = Number(params.get("speciessim")) || 120,
      seen = {},
      won = {},
      [W, H] = arenaSize(n);
    for (let r = 0; r < rounds; r++) {
      const bugs = Array.from({ length: n }, () => randomSpeciesBug());
      const hunt = race === "hunt";
      const f = new Fight(eventMap(hunt ? { hunt } : { sumo, race }, n), bugs, {
        quiet: true,
        sumo,
        race: hunt ? null : race,
        hunt,
        prey: hunt ? crickets() : null,
      });
      while (!f.over) f.step(1 / 120);
      (S.simT ||= []).push(f.t);
      bugs.forEach((b, i) => {
        const k = archetype(b.genes);
        seen[k] = (seen[k] || 0) + 1;
        if (i === f.result.winner) won[k] = (won[k] || 0) + 1;
      });
    }
    console.log("[speciessim] average length " + (S.simT.reduce((a, b) => a + b, 0) / S.simT.length).toFixed(1) + "s");
    console.log(
      "[speciessim] " +
        Object.keys(seen)
          .map((k) => [k, (((won[k] || 0) / seen[k]) * n).toFixed(2), seen[k]])
          .sort((a, b) => b[1] - a[1])
          .map((r) => `${r[0]}=${r[1]}(${r[2]})`)
          .join(" | "),
    );
    return true;
  }
  if (params.has("roster")) {
    // a lineup of every species, for checking the art (?roster)
    const o = el("div", "overlay"),
      m = el("div", "modal wide"),
      row = el("div", "choices");
    for (const sp of D.species) {
      const c = el("div", "icard");
      c.appendChild(portrait(speciesBug(sp.id), 110));
      c.appendChild(el("b", "", sp.name));
      row.appendChild(c);
    }
    m.appendChild(row);
    o.appendChild(m);
    ui.appendChild(o);
    return true;
  }
  return false;
}
