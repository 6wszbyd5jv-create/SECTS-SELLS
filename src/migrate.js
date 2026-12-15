// Brings older saves up to date.
import { D, ITEMS, T } from "./data.js";
import { rollCatcher } from "./days.js";
import { evenLegs, fromPreset, presetById } from "./morph.js";
import { fitSegs, plainParts } from "./parts.js";
import { save } from "./save.js";

// The old weapon and defense traits, as body parts.
export function partsFromOld(g) {
  const n = 1 + g.morph.abdN,
    p = plainParts(n);
  const w = g.weapon,
    d = g.defense;
  if (w === "horn") p.head = { kind: "horns", size: 1.1, count: 1 };
  else if (w === "stag") p.head = { kind: "stag", size: 1, count: 1 };
  else if (w === "spray") p.head = { kind: "sprayer", size: 1, count: 1 };
  else if (w === "mantis") p.arms = "mantis";
  else if (w === "spikes")
    p.segs.forEach((s, i) => {
      if (i > 0) {
        s.feat = "spikes";
        s.len = 0.35;
      }
    });
  if (d === "shell")
    p.segs.forEach((s) => {
      if (s.feat === "none") s.feat = "armor";
    });
  else if (d === "wings") p.segs[0].feat = "wings";
  else if (d === "stink" && n > 1) p.segs[n - 1].feat = "bombardier";
  delete g.weapon;
  delete g.defense;
  return fitSegs(p, n);
}

// Older saves: the wedge became stag pincers, bugs grew real legs and body shapes,
// and the windowsill became the shop.
export function migrate() {
  const presetFor = { beetle: "beetle", long: "long", centipede: "centipede", stilts: "stilts", round: "roly" };
  const fix = (g) => {
    if (!g) return;
    if (g.weapon === "wedge") g.weapon = "stag";
    if (!g.morph) g.morph = fromPreset(presetById(presetFor[g.body] || "beetle"), 0.08);
    if (!g.parts) g.parts = partsFromOld(g);
    if (!g.morph) g.morph = fromPreset(presetById(presetFor[g.body] || "beetle"), 0.08);
    delete g.body;
    if (!g.aggression) g.aggression = g.move === "chaser" ? 3 : 1;
    if (!g.hind) g.hind = 1;
    for (const s of D.config.slots) if (!T[g[s]]) g[s] = D.config.baseTraits[s];
  };
  const fixLegs = (b) => {
    if (!b) return;
    if (
      b.genes.morph.legs.some(
        (l) =>
          Math.abs(l.upper - b.genes.morph.legs[0].upper) > 1e-6 ||
          Math.abs(l.lower - b.genes.morph.legs[0].lower) > 1e-6,
      )
    )
      evenLegs(b.genes.morph);
    if (!b.legs || b.legs.length !== b.genes.morph.legs.length) b.legs = b.genes.morph.legs.map(() => true);
    b.genes.parts = fitSegs(b.genes.parts, 1 + b.genes.morph.abdN);
    if (!b.armor || b.armor.length !== b.genes.parts.segs.length)
      b.armor = b.genes.parts.segs.map((x) => x.feat === "armor");
  };
  for (const b of save.bugs) {
    fix(b.genes);
    fixLegs(b);
  }
  delete save.challenger;
  save.mode ||= "duel";
  for (const e of save.eggs) fix(e.genes);
  if (save.catcher)
    for (const b of save.catcher.bugs) {
      fix(b.genes);
      fixLegs(b);
    }
  delete save.sill;
  save.items = (save.items || []).filter((id) => ITEMS[id]);
  // the old king-of-the-hill arena is gone: pro brackets took its place
  delete save.pool;
  delete save.champ;
  delete save.contenders;
  delete save.odds;
  delete save.opp;
  delete save.streak;
  // pros and catcher bugs from before the species roster are replaced with species-based ones
  if (save.brackets && Object.values(save.brackets).some((br) => (br.bugs || []).some((b) => !b.genes.anc))) {
    delete save.brackets;
    delete save.cards;
  }
  if (save.catcher && save.catcher.bugs.some((b) => !b.genes.anc)) delete save.catcher;
  if (save.brackets)
    for (const br of Object.values(save.brackets))
      for (const b of br.bugs || []) {
        fix(b.genes);
        fixLegs(b);
      }
  if (!save.catcher || save.catcher.day !== save.day) {
    if (save.started) rollCatcher();
  } else for (const b of save.catcher.bugs) fix(b.genes);
}
