// The arena screen: pro brackets, odds, evolving the pros, selling bugs.
import { sfx } from "./audio.js";
import { baseGenes, randomHybrid } from "./bug.js";
import { S, btn, bugById, el, log, pageShell, toast } from "./core.js";
import { D } from "./data.js";
import { Fight } from "./fight.js";
import { genArena } from "./arenamap.js";
import { describe } from "./morph.js";
import { describeParts } from "./parts.js";
import { crickets, racePage } from "./races.js";
import { rint, rnd } from "./rng.js";
import { save, writeSave } from "./save.js";
import { seasonPage } from "./seasons.js";
import { stompPage } from "./stomp.js";
import { sumoPage } from "./sumo.js";
import { renderTank, syncTank } from "./tank.js";

// ---------------------------------------------------------------- the arena: pro brackets
// Pros live in three brackets (Local, Regional, Nationals). Their bugs are bred in the background
// by running arena generations, so they're far more refined than the bugs in your tank.
// You can bet on pro matches, buy a pro winner, or enter one of your own bugs blind (no betting on it).
export const quality = (b) => {
  const c = D.config,
    g = b.genes,
    base = baseGenes();
  let n = 0;
  for (const k of c.numericGenes) n += (g[k] || 1) - (base[k] || 1);
  for (const s of c.slots) if (g[s] !== base[s]) n++;
  return n + describeParts(g.parts).length + describe(g.morph).length * 0.5;
};

// what a bug fetches: its traits, plus 2 food for every win on its record (proven winners sell high)
export const sellPrice = (b) =>
  (Math.max(1, Math.round(D.config.sellBase + quality(b) * D.config.sellPerQuality * 0.6 + (b.wins || 0) * 2)) *
    (b.juvenile ? 0.5 : 1)) |
    0 || 1;

export const isFFA = () => save.mode === "ffa";

export const arenaSize = (n) =>
  n <= 2
    ? [D.config.arenaW, D.config.arenaH]
    : n <= 4
      ? [D.config.ffaArena, D.config.ffaArena]
      : [Math.round(125 * Math.sqrt(n)), Math.round(125 * Math.sqrt(n))];

export const bracketCfg = (id) => D.config.brackets.find((b) => b.id === id) || D.config.brackets[0];

export const proPrice = (bug, bid) => Math.round(bracketCfg(bid).buy + quality(bug) * 2);

// A winning bet pays its odds rounded up, and always at least one more than the bet: no bet can only break even.
export const payout = (bet, odds) => Math.max(bet + 1, Math.ceil(bet * odds));

export const PLACE_PAYS = [2, 4, 8, 16, 24, 32];

export const PLACE_NAMES = ["1st", "2nd", "3rd", "4th", "5th", "6th"];

// Long shots need a bigger stake: 8x needs at least 2 food, 16x and 24x at least 3, 32x at least 4.
export const minBet = (odds) => (odds > 5 ? 1 + Math.floor(Math.log2(odds / 4)) : 1);

export const oddsHTML = (o) =>
  `<div class="muted">picked ${PLACE_NAMES[Math.max(0, PLACE_PAYS.indexOf(o))]}</div><div class="odds">pays <b>${o}×</b>${minBet(o) > 1 ? ` <span class="muted">· bet ${minBet(o)}+</span>` : ""}</div>`;

// Is the current bet allowed on this pick?
export const betOk = (bet, odds, side) => !bet || (side != null && bet >= minBet(odds[side]));

// Each bug's chance to win, from a quick batch of unseen fights; payouts follow.
// A sumo ring: open sand, no stones.
export function sumoMap() {
  const m = genArena(Math.floor(Math.random() * 1e9), 230, 230);
  m.obs = [];
  return m;
}

// A race track: long and low, a few stones; in lanes, a stone or two in each lane.
export function raceMap(n, lanes, pull = false) {
  const W = pull ? 460 : 640,
    H = Math.max(200, n * 96),
    m = genArena(Math.floor(Math.random() * 1e9), W, H);
  m.obs = [];
  const stone = (x, y, r) =>
    m.obs.push({
      x,
      y,
      r,
      pts: Array.from({ length: 10 }, () => rnd(0.82, 1.08)),
      rot: rnd(0, 6.28),
      kind: Math.random() < 0.3 ? "twig" : "pebble",
    });
  if (pull) return m;
  // stones to get around: a few in every lane (never quite blocking it), or a scatter across the open track
  if (lanes)
    for (let i = 0; i < n; i++) {
      const lh = H / n;
      for (let k = rint(2, 4); k > 0; k--) stone(rnd(130, W - 150), (i + 0.5) * lh + rnd(-0.25, 0.25) * lh, rnd(7, 12));
    }
  else for (let k = rint(8, 12); k > 0; k--) stone(rnd(120, W - 150), rnd(20, H - 20), rnd(8, 14));
  return m;
}

// The ground for any event: o = { sumo } or { race: "open" | "lanes" }, else a fight arena.
export function eventMap(o, n) {
  if (o.sumo) return sumoMap();
  if (o.hunt) return genArena(Math.floor(Math.random() * 1e9), 270, 270);
  if (o.stomp) return genArena(Math.floor(Math.random() * 1e9), 250, 250);
  if (o.race) return raceMap(n, o.race !== "open", o.race === "pull");
  const [W, H] = arenaSize(n);
  return genArena(Math.floor(Math.random() * 1e9), W, H);
}

export function estimateOdds(bugs, ev = {}) {
  // The bookie runs ONE practice match and calls the finishing order: its pick for 1st pays 2x, 2nd 4x, 3rd 8x,
  // 4th 16x (then 24x, 32x for big fields). One run gives a real hint but often gets it wrong, which is the point.
  const n = bugs.length;
  const f = new Fight(eventMap(ev, n), bugs, {
    quiet: true,
    sumo: !!ev.sumo,
    race: ev.race || null,
    hunt: !!ev.hunt,
    prey: ev.hunt ? crickets() : null,
  });
  while (!f.over) f.step(1 / 120); // the same step the physics uses, or bugs would move in slow motion against the clock
  let order;
  if (f.race) {
    // races and pulls: whoever crossed first, then whoever got furthest
    const far = (i) => (f.pull ? f.sides[i].bodies[0].sled.x : f.sides[i].bodies[0].nodes[0].x);
    order = bugs
      .map((b, i) => i)
      .sort((x, y) => {
        const fx = f.finishOrder.indexOf(x),
          fy = f.finishOrder.indexOf(y);
        if (fx >= 0 || fy >= 0) return (fx < 0 ? 99 : fx) - (fy < 0 ? 99 : fy);
        return far(y) - far(x);
      });
  } else order = f.ranking();
  const out = [];
  order.forEach((bi, rank) => (out[bi] = PLACE_PAYS[Math.min(rank, PLACE_PAYS.length - 1)]));
  return out;
}

// ---- breeding the pros in a background worker
export function ensureBrackets() {
  save.brackets ||= {};
  for (const bc of D.config.brackets) {
    let br = save.brackets[bc.id];
    if (!br || !br.bugs || br.bugs.length < 4) {
      br = save.brackets[bc.id] = {
        bugs: Array.from({ length: 16 }, () => randomHybrid({ wild: true })),
        day: -999,
        evolved: false,
      };
    }
    if ((save.day - br.day >= D.config.bracketRefreshDays || !br.evolved) && !S.evoBusy?.[bc.id]) queueEvolve(bc.id);
  }
  writeSave();
}

export function queueEvolve(bid) {
  (S.evoBusy ||= {})[bid] = true;
  (S.evoQueue ||= []).push(bid);
  pumpEvolve();
}

export function pumpEvolve() {
  if (S.evoRunning || !S.evoQueue?.length) return;
  if (!S.worker) {
    try {
      S.worker = new Worker(new URL("./evolver.js", import.meta.url), { type: "module" });
      S.worker.onmessage = (e) => {
        const m = e.data;
        if (m.progress) {
          S.evoProgress = m.progress;
          if (S.screen === "arena") updateEvoNote();
        }
        if (m.done) {
          const br = save.brackets[m.done.bracket];
          br.bugs = m.done.bugs;
          br.day = save.day;
          br.evolved = true;
          delete (save.cards || {})[m.done.bracket];
          S.evoBusy[m.done.bracket] = false;
          S.evoRunning = false;
          S.evoProgress = null;
          writeSave();
          log("bracket bred", m.done.bracket);
          if (S.screen === "arena" && S.arenaTab === m.done.bracket && !S.fight) showArena();
          pumpEvolve();
        }
        if (m.error) {
          console.warn("evolver:", m.error);
          S.evoRunning = false;
          S.evoQueue = [];
        }
      };
    } catch (err) {
      console.warn("no worker", err);
      S.evoQueue = [];
      return;
    }
  }
  const bid = S.evoQueue.shift();
  S.evoRunning = true;
  const br = save.brackets[bid];
  S.worker.postMessage({ bracket: bid, gens: bracketCfg(bid).gens, seed: br.evolved ? br.bugs : [] });
}

export function updateEvoNote() {
  const n = document.getElementById("evonote");
  if (n)
    n.textContent = S.evoProgress
      ? `Breeding new ${bracketCfg(S.evoProgress.bracket).name} pros: generation ${S.evoProgress.gen} of ${S.evoProgress.gens}...`
      : "";
}

// Today's pro match in a bracket: two or four of its bugs, with odds.
export function proCard(bid) {
  save.cards ||= {};
  const n = isFFA() ? 4 : 2;
  let card = save.cards[bid];
  const pool = save.brackets[bid].bugs;
  if (!card || card.v !== 2 || card.ids.length !== n || card.ids.some((id) => !pool.find((b) => b.id === id))) {
    const picks = pool
      .slice()
      .sort(() => Math.random() - 0.5)
      .slice(0, n);
    card = save.cards[bid] = { v: 2, ids: picks.map((b) => b.id), odds: estimateOdds(picks) };
    writeSave();
  }
  return { bugs: card.ids.map((id) => pool.find((b) => b.id === id)), odds: card.odds };
}

export function sellBug() {
  const b = bugById(S.focus);
  if (!b || save.bugs.length <= 1) return;
  if (S.sellArm !== b.id) {
    S.sellArm = b.id;
    renderTank();
    return;
  }
  S.sellArm = null;
  const price = sellPrice(b);
  save.food += price;
  save.bugs = save.bugs.filter((x) => x.id !== b.id);
  S.sel = [];
  S.focus = null;
  writeSave();
  syncTank();
  sfx("coin");
  toast(`<b>${b.name}</b> was turned into ${price} food.`, 3);
  log("sold", b.name, "for", price);
  renderTank();
}

export function showArena() {
  const c = D.config;
  ensureBrackets();
  S.screen = "arena";
  S.arenaTab ||= "local";
  const bid = S.arenaTab,
    bc = bracketCfg(bid);
  const main = pageShell("arena");
  // which event: fights (with the pro brackets) or sumo
  S.event ||= "fight";
  const ev = el("div", "row");
  ev.appendChild(
    btn("Fights", "" + (S.event === "fight" ? "" : " alt"), () => {
      S.event = "fight";
      showArena();
    }),
  );
  ev.appendChild(
    btn("Sumo", "" + (S.event === "sumo" ? "" : " alt"), () => {
      S.event = "sumo";
      showArena();
    }),
  );
  ev.appendChild(
    btn("Races", "" + (S.event === "race" ? "" : " alt"), () => {
      S.event = "race";
      showArena();
    }),
  );
  ev.appendChild(
    btn("Pulling", "" + (S.event === "pull" ? "" : " alt"), () => {
      S.event = "pull";
      showArena();
    }),
  );
  ev.appendChild(
    btn("Hunting", "" + (S.event === "hunt" ? "" : " alt"), () => {
      S.event = "hunt";
      showArena();
    }),
  );
  ev.appendChild(
    btn("Stompathon", "" + (S.event === "stomp" ? "" : " alt"), () => {
      S.event = "stomp";
      showArena();
    }),
  );
  main.appendChild(ev);
  if (S.event === "sumo") {
    sumoPage(main);
    return;
  }
  if (S.event === "race") {
    racePage(main, "race");
    return;
  }
  if (S.event === "pull") {
    racePage(main, "pull");
    return;
  }
  if (S.event === "hunt") {
    racePage(main, "hunt");
    return;
  }
  if (S.event === "stomp") {
    stompPage(main);
    return;
  }
  seasonPage(main);
}
