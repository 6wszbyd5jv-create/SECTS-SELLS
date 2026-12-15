// The sandbox: watch bugs fight for fun and see which traits win.
import { arenaSize } from "./arena.js";
import { breed, makeBug, maxHp, randomSpeciesBug, speciesBug } from "./bug.js";
import { S, btn, el, pageShell } from "./core.js";
import { D, T } from "./data.js";
import { portrait } from "./drawbug.js";
import { Fight } from "./fight.js";
import { genArena } from "./arenamap.js";
import { renderHud } from "./fightui.js";
import { describe } from "./morph.js";
import { ARMS, FEATS, HEADS } from "./parts.js";
import { pick } from "./rng.js";
import { save } from "./save.js";

// ---------------------------------------------------------------- sandbox
// Throw a pile of bugs in and watch. Nothing is lost; a scoreboard tracks which traits win.
// Evolve mode: the top 4 of each brawl breed the next generation of 16.
export function showSandbox() {
  S.screen = "sandboxSetup";
  S.sbCfg ||= { n: 8, mine: false, evolve: false };
  S.sbStats ||= { rounds: 0, seen: {}, won: {} };
  S.fight = null;
  S.sandbox = null;
  const m = pageShell("sandbox");
  m.appendChild(el("h2", "", "Sandbox"));
  m.appendChild(
    el(
      "div",
      "muted",
      "Throw bugs in and watch them brawl, every bug for itself. Nothing here costs food or hurts your bugs.",
    ),
  );
  const modeRow = el("div", "row betrow");
  modeRow.appendChild(
    btn("Free brawls", "small" + (S.sbCfg.evolve ? " alt" : ""), () => {
      S.sbCfg.evolve = false;
      showSandbox();
    }),
  );
  modeRow.appendChild(
    btn("Evolve", "small" + (S.sbCfg.evolve ? "" : " alt"), () => {
      S.sbCfg.evolve = true;
      S.sbCfg.n = 16;
      showSandbox();
    }),
  );
  m.appendChild(modeRow);
  if (S.sbCfg.evolve)
    m.appendChild(
      el(
        "div",
        "muted",
        "Generation 1 is 16 bugs. After each brawl, the last 4 standing become the parents of the next 16. Watch which traits take over.",
      ),
    );
  else {
    const nRow = el("div", "row betrow");
    nRow.appendChild(el("span", "", "<b>Bugs:</b>"));
    for (const n of [4, 8, 12, 16])
      nRow.appendChild(
        btn(String(n), "small" + (S.sbCfg.n === n ? "" : " alt"), () => {
          S.sbCfg.n = n;
          showSandbox();
        }),
      );
    m.appendChild(nRow);
  }
  const srcRow = el("div", "row betrow");
  srcRow.appendChild(
    btn("Random bugs", "small" + (S.sbCfg.mine ? " alt" : ""), () => {
      S.sbCfg.mine = false;
      showSandbox();
    }),
  );
  srcRow.appendChild(
    btn("Mix in copies of my bugs", "small" + (S.sbCfg.mine ? "" : " alt"), () => {
      S.sbCfg.mine = true;
      showSandbox();
    }),
  );
  m.appendChild(srcRow);
  if (S.sbStats.rounds && !S.sbCfg.evolve) m.appendChild(sandboxBoard(true));
  if (S.evo && S.sbCfg.evolve) m.appendChild(evoBoard(true));
  const go = el("div", "row");
  if (S.sbStats.rounds && !S.sbCfg.evolve)
    go.appendChild(
      btn("Clear the board", "red small", () => {
        S.sbStats = { rounds: 0, seen: {}, won: {} };
        showSandbox();
      }),
    );
  go.appendChild(el("span", "spacer"));
  if (S.sbCfg.evolve && S.evo)
    go.appendChild(
      btn("Keep evolving", "", () => {
        S.sandbox = { round: S.evo.gen - 1 };
        sandboxRound();
      }),
    );
  go.appendChild(
    btn(S.sbCfg.evolve ? "Start from generation 1" : "Start brawling", "big", () => {
      if (S.sbCfg.evolve) S.evo = { gen: 0, parents: [], history: [] };
      S.sandbox = { round: 0 };
      sandboxRound();
    }),
  );
  m.appendChild(go);
}

export const freshCopy = (b) => {
  const copy = JSON.parse(JSON.stringify(b));
  copy.hp = maxHp(copy.genes);
  copy.legs = copy.genes.morph.legs.map(() => true);
  copy.armor = copy.genes.parts.segs.map((x) => x.feat === "armor");
  return copy;
};

export function sandboxRound() {
  const n = S.sbCfg.evolve ? 16 : S.sbCfg.n;
  let bugs = [];
  if (S.sbCfg.evolve && S.evo.parents.length >= 2) {
    // the next generation: each child from two different parents among the top four
    const P = S.evo.parents;
    for (let i = 0; i < n; i++) {
      const a = P[i % P.length],
        b = pick(P.filter((x) => x !== a));
      const egg = breed(a, b, 0.04);
      bugs.push(makeBug(egg.genes, { hue: egg.hue, parents: egg.parents, gen: S.evo.gen + 1 }));
    }
  } else if (S.watchList) {
    // test shortcut (?watch=centipede,spider): a brawl of just these species
    bugs = S.watchList.map((id) => {
      const [sp, armTip, tailTip] = id.split(":");
      const b = speciesBug(sp);
      if (armTip) b.genes.parts.armTip = armTip;
      if (tailTip) b.genes.parts.segs[b.genes.parts.segs.length - 1].tip = tailTip;
      return b;
    }); // ?watch=scorpion:spike:sprayer sets tips
  } else {
    if (S.sbCfg.mine) for (const b of save.bugs.slice(0, Math.ceil(n / 2))) bugs.push(freshCopy(b));
    while (bugs.length < n) bugs.push(randomSpeciesBug({ wild: true }));
  }
  if (S.sbCfg.evolve) {
    S.evo.gen++;
    S.evo.history.push({ gen: S.evo.gen, shares: traitShares(bugs) });
  }
  const [W, H] = arenaSize(n);
  S.sandbox.round++;
  S.fight = new Fight(genArena(Math.floor(Math.random() * 1e9), W, H), bugs);
  S.screen = "fight";
  S.paused = false;
  renderHud();
}

// Labels a bug's traits for the scoreboards.
export function traitTags(b) {
  const g = b.genes,
    c = D.config,
    tags = [
      T[g.move].name,
      T[g.approach || "noapproach"].name,
      T[g.escape || "noescape"].name,
      HEADS[g.parts.head.kind].name,
      ARMS[g.parts.arms].name,
      ...g.parts.segs.filter((x) => x.feat !== "none").map((x) => FEATS[x.feat].name),
      T[g.reflex || "calm"].name,
      `${c.levelNames.aggression[g.aggression || 1]} temper`,
      `${g.morph.legs.length} legs`,
    ];
  for (const k of ["hearts", "strength", "speed", "size"])
    tags.push(
      k === "hearts"
        ? `${g.hearts} heart${g.hearts > 1 ? "s" : ""}`
        : `${c.levelNames[k][g[k]]} ${c.geneNames[k].toLowerCase()}`,
    );
  return tags.concat(describe(g.morph));
}

export function traitShares(bugs) {
  const out = {};
  for (const b of bugs) for (const t of new Set(traitTags(b))) out[t] = (out[t] || 0) + 1 / bugs.length;
  return out;
}

export function sandboxRecord() {
  const f = S.fight,
    st = S.sbStats;
  st.rounds++;
  f.sides.forEach((s, i) => {
    for (const t of traitTags(s.bug)) {
      st.seen[t] = (st.seen[t] || 0) + 1;
      if (i === f.result.winner) st.won[t] = (st.won[t] || 0) + 1;
    }
  });
  if (S.sbCfg.evolve) {
    // on a timeout every survivor passes on its genes (at least the top 4)
    const alive = f.sides.map((s, i) => i).filter((i) => f.sides[i].bodies.some((b) => !b.dead && !b.out));
    const n = f.result.winner == null ? Math.max(4, alive.length) : 4;
    S.evo.parents = f
      .ranking()
      .slice(0, n)
      .map((i) => freshCopy(f.sides[i].bug));
  }
}

export function sandboxBoard(inModal = false) {
  if (S.sbCfg.evolve && S.evo) return evoBoard(inModal);
  const st = S.sbStats,
    d = el("div", inModal ? "board inmodal" : "board");
  const rows = Object.keys(st.seen)
    .filter((t) => st.seen[t] >= 3)
    .map((t) => ({ t, rate: (st.won[t] || 0) / st.seen[t], n: st.seen[t] }))
    .sort((a, b) => b.rate - a.rate)
    .slice(0, 12);
  d.innerHTML =
    `<b>Winning traits</b> <span class="muted">${st.rounds} round${st.rounds === 1 ? "" : "s"}</span>` +
    (rows.length
      ? rows
          .map(
            (r) =>
              `<div class="brow"><span>${r.t}</span><span class="bar"><i style="width:${Math.round(r.rate * 100)}%"></i></span><span class="muted">${Math.round(r.rate * 100)}%</span></div>`,
          )
          .join("")
      : `<div class="muted">Scores show after a few rounds.</div>`);
  return d;
}

// What share of each generation carries each trait, and how that's changed since generation 1.
export function evoBoard(inModal = false) {
  const E = S.evo,
    d = el("div", inModal ? "board inmodal" : "board");
  const now = E.history[E.history.length - 1]?.shares || {},
    first = E.history[0]?.shares || {};
  const rows = Object.keys(now)
    .map((t) => ({ t, now: now[t], was: first[t] || 0 }))
    .sort((a, b) => b.now - a.now || b.now - b.was - (a.now - a.was))
    .slice(0, 14);
  d.innerHTML =
    `<b>Generation ${E.gen}</b> <span class="muted">share of the population · since gen 1</span>` +
    rows
      .map((r) => {
        const ch = Math.round((r.now - r.was) * 100);
        return `<div class="brow"><span>${r.t}</span><span class="bar"><i style="width:${Math.round(r.now * 100)}%"></i></span><span class="${ch > 0 ? "up" : ch < 0 ? "down" : "muted"}">${ch > 0 ? "+" : ""}${ch}</span></div>`;
      })
      .join("");
  if (E.parents.length) {
    const p = el("div", "parents");
    p.appendChild(el("div", "muted", "Parents of the next generation:"));
    const r = el("div", "row");
    for (const b of E.parents) r.appendChild(portrait(b, 44));
    p.appendChild(r);
    d.appendChild(p);
  }
  return d;
}
