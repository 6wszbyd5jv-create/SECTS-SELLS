// Bug genes: four numbers (hearts, strength, speed, size, each 1-3) and four traits
// (body, movement, weapon, defense). Everything a bug does in a fight comes from these.
import { D, T, BY_SLOT, SPECIES } from "./data.js";
import { pick, chance, weighted, rint, rnd, clamp } from "./rng.js";
import { save } from "./save.js";
import { baseMorph, randomMorph, breedMorph, fromPreset } from "./morph.js";
import { plainParts, fitSegs, upgradeParts, breedParts, kitSummary } from "./parts.js";
export const segCount = (m) => 1 + m.abdN;
// How a bug looks beyond its parts: a narrow waist, hard glossy wing-cases, and a pattern in a second color. All inherited.
export const PATTERNS = ["none", "stripes", "bands", "spots", "chevrons"];
export const plainLook = () => ({ waist: 0, shell: 0, pattern: "none", pcolor: "#222222", eyes: 1 });
// eye size by species (big on hunters and flyers); not a sheet column since it's only for looks
const EYES = {
  tiger: 1.8,
  mantis: 1.9,
  wasp: 1.5,
  bee: 1.4,
  grasshopper: 1.4,
  assassin: 1.2,
  flea: 1.1,
  firefly: 1.3,
  spider: 0.8,
  centipede: 0.5,
  spinycat: 0.6,
  acidcat: 0.6,
  scorpion: 0.6,
  weta: 0.9,
};
const hexMix = (a, b, t) =>
  "#" +
  [1, 3, 5]
    .map((i) =>
      Math.round(parseInt(a.substr(i, 2), 16) * (1 - t) + parseInt(b.substr(i, 2), 16) * t)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
function breedLook(a = plainLook(), b = plainLook(), mut) {
  const P = chance(0.5) ? a : b,
    Q = P === a ? b : a;
  const look = {
    eyes: (((a.eyes ?? 1) + (b.eyes ?? 1)) / 2) * (chance(mut) ? rnd(0.7, 1.4) : 1),
    waist: chance(0.4) ? (a.waist + b.waist) / 2 : P.waist,
    shell: chance(0.4) ? (a.shell + b.shell) / 2 : P.shell,
    pattern: P.pattern,
    pcolor: P.pattern === Q.pattern ? hexMix(P.pcolor, Q.pcolor, Math.random()) : P.pcolor,
  };
  if (chance(mut * 0.6)) look.pattern = pick(PATTERNS.filter((x) => x !== look.pattern));
  if (chance(mut * 0.6))
    look.pcolor = hexMix(look.pcolor, pick(["#1a1410", "#f3ecc8", "#f2e05a", "#c8402a", "#3a6ad0", "#ffffff"]), 0.5);
  if (chance(mut * 0.4)) look.waist = clamp(look.waist + pick([-0.4, 0.4]), 0, 1);
  if (chance(mut * 0.4)) look.shell = clamp(look.shell + pick([-0.4, 0.4]), 0, 1);
  return look;
}
// How far off a bug notices other bugs: longer antennae, further.
export const awarenessOf = (g, R) => R * (3.5 + 9 * (g.parts?.antennae ?? 1));

export function baseGenes() {
  const c = D.config;
  return { hearts: 1, strength: 1, speed: 1, size: 1, aggression: 1, hind: 1, ...c.baseTraits };
}

export function newId() {
  save.nextId = (save.nextId || 1) + 1;
  return "g" + save.nextId + "_" + Math.floor(Math.random() * 1e6).toString(36);
}

export function bugName() {
  const n = pick(D.config.names);
  return chance(0.35) ? n + pick(["kin", "let", "y", "o", "bit", "ette"]) : n;
}

export function makeBug(genes, o = {}) {
  const b = {
    id: newId(),
    name: o.name ?? bugName(),
    gen: o.gen ?? 1,
    hue: o.hue ?? rint(0, 359),
    genes: { ...baseGenes(), ...genes, morph: genes.morph || baseMorph(), look: genes.look || plainLook() },
    parents: o.parents ?? [],
    wild: !!o.wild,
    wins: 0,
    fights: 0,
    seed: Math.random() * 100,
  };
  b.genes.parts = fitSegs(b.genes.parts || plainParts(segCount(b.genes.morph)), segCount(b.genes.morph));
  b.hp = maxHp(b.genes);
  b.legs = b.genes.morph.legs.map(() => true);
  b.armor = b.genes.parts.segs.map((s) => s.feat === "armor");
  return b;
}

// Sum one column over all of a bug's traits.
const sumT = (g, col) => D.config.slots.reduce((s, k) => s + (T[g[k]][col] || 0), 0);
const prodT = (g, col) => D.config.slots.reduce((s, k) => s * (T[g[k]][col] ?? 1), 1);

// Legs: indexed rear-to-front by pair, left then right (pair * 2 + side).
export const legsLost = (bug) => (bug.legs || []).filter((l) => !l).length;
// How much of the bug's legs are gone, scaled to a six-legged bug (a centipede shrugs off one).
export const legLoss = (g, legs) => ((legs || []).filter((l) => !l).length * 6) / Math.max(2, g.morph.legs.length);
// How fast its legs can carry it: longer legs stride further; missing ones slow it down.
export function legSpeed(g, legs) {
  const m = g.morph,
    alive = m.legs.filter((l, i) => !legs || legs[i]);
  if (!alive.length) return 0.15;
  const avg = alive.reduce((s, l) => s + l.upper + l.lower, 0) / alive.length;
  return (
    clamp((avg / 1.5) ** 0.35, 0.7, 1.22) *
    clamp((alive.length / 6) ** 0.35, 0.5, 1.25) *
    (alive.length / m.legs.length) ** 0.5
  );
}
const areaOf = (m) => m.headL * m.headW + m.thoraxL * m.thoraxW + m.abdL * m.abdW;
export function regrowLeg(bug) {
  if (!bug.legs) return false;
  const i = bug.legs.indexOf(false);
  if (i < 0) return false;
  bug.legs[i] = true;
  return true;
}

// Health is counted in half hearts. Size adds half a heart per step.
export const maxHp = (g) => g.hearts * 2 + (g.size - 1);
export const armorOf = (g) => (g.parts ? g.parts.segs.filter((s) => s.feat === "armor").length : 0);
// Half hearts dealt by a front hit, before the weapon's own bonus.
export const strengthOf = (g) => g.strength + (g.size === 3 ? 1 : 0);
export const massOf = (g) =>
  Math.max(
    0.4,
    (1 +
      (g.size - 1) * D.config.massPerSize +
      sumT(g, "mass") +
      (g.parts && g.parts.head.kind !== "jaws" ? g.parts.head.size * 0.15 : 0) +
      (g.parts ? g.parts.segs.filter((s) => s.feat === "armor").length * 0.15 : 0)) *
      clamp(areaOf(g.morph) / 1.62, 0.5, 2.2),
  );
export const radiusOf = (g) => D.config.radiusBase + g.size * D.config.radiusPerSize;
// Broad, many-legged bodies are hard to tip over; narrow ones on few legs go over easily.
export const flipVulnOf = (g) =>
  prodT(g, "flipVuln") *
  clamp(0.85 / Math.max(g.morph.thoraxW, g.morph.abdW), 0.6, 1.5) *
  clamp(Math.sqrt(6 / g.morph.legs.length), 0.6, 1.4);

export function recoverTime(g, lost = 0) {
  const c = D.config;
  const t =
    c.legRecover * lost +
    c.recoverBase +
    c.recoverPerHeart * (g.hearts - 1) +
    c.recoverPerStrength * (g.strength - 1) +
    c.recoverPerSize * (g.size - 1) +
    sumT(g, "recover");
  return Math.max(0.3, t);
}
export const canRecover = (g) => recoverTime(g) < D.config.pinSeconds;

// Hurt bugs slow down; a few (Frenzy) speed up instead. hurt is 0 (fresh) to 1 (nearly dead).
export function hurtSpeedMul(g, hurt, lost = 0) {
  const c = D.config;
  const k = -c.hurtSlow + sumT(g, "hurtSpeed");
  return Math.max(c.minHurtSpeed, (1 + sumT(g, "speedMul")) * (1 + k * hurt) * (1 - c.legSpeedLoss * lost));
}
export const hurtOf = (bug) => clamp(1 - bug.hp / maxHp(bug.genes), 0, 1);
export function condition(bug) {
  const h = hurtOf(bug),
    l = legsLost(bug);
  const word = h <= 0 ? "Healthy" : h < 0.34 ? "Scuffed" : h < 0.67 ? "Battered" : "Barely standing";
  return l ? `${word}, ${l} leg${l > 1 ? "s" : ""} missing` : word;
}

export function hitDamage(g) {
  return Math.max(0, strengthOf(g));
}

// What a bug is: its species if purebred, or the two biggest parts of its ancestry.
export function archetype(g) {
  const a = Object.entries(g.anc || {}).sort((x, y) => y[1] - x[1]);
  if (!a.length) return g.parts ? kitSummary(g.parts) : "mutt";
  const nm = (id) => SPECIES[id]?.name || id;
  // only a pure original form is named; anything bred is just a hybrid (judge it by its looks)
  if (a[0][1] >= 0.99) return nm(a[0][0]);
  return "Hybrid";
}
// Ancestry as shares by species, e.g. { spider: 0.75, flea: 0.25 }.
export function mixAncestry(x = {}, y = {}) {
  const out = {};
  for (const [k, v] of Object.entries(x)) out[k] = (out[k] || 0) + v / 2;
  for (const [k, v] of Object.entries(y)) out[k] = (out[k] || 0) + v / 2;
  return out;
}
export const isPure = (g) => Object.values(g.anc || {}).some((v) => v >= 0.99);
export function ancestryText(g) {
  const a = Object.entries(g.anc || {}).sort((x, y) => y[1] - x[1]);
  if (!a.length) return "unknown";
  if (a[0][1] >= 0.99) return `Purebred ${SPECIES[a[0][0]]?.name || a[0][0]}`;
  return "Hybrid";
}

// A purebred of a species, with a little natural variation in its body.
export function speciesBug(id, o = {}) {
  const sp = SPECIES[id] || D.species[0];
  const g = {
    ...baseGenes(),
    morph: fromPreset(sp, 0.06),
    anc: { [sp.id]: 1 },
    look: { waist: sp.waist, shell: sp.shell, pattern: sp.pattern, pcolor: sp.pcolor, eyes: EYES[sp.id] ?? 1 },
  };
  for (const k of D.config.numericGenes) g[k] = sp[k];
  for (const k of D.config.slots) g[k] = sp[k];
  const n = segCount(g.morph),
    p = plainParts(n);
  p.head = { kind: sp.head, size: sp.headSize, count: 1 };
  p.arms = sp.arms;
  p.armSize = sp.arms === "pincers" ? 1.3 : 1;
  p.hindLegs = sp.hindLegs;
  p.antennae = sp.antennae;
  // body spikes go on every other segment, leaving gaps an attacker can reach through
  p.segs.forEach((s, i) => {
    s.feat = i === 0 ? sp.thorax : sp.body === "spikes" && i % 2 === 0 ? "none" : sp.body;
    s.len = sp.tailLen;
  });
  if (sp.tail !== "none" && n > 1) p.segs[n - 1] = { feat: sp.tail, len: sp.tailLen };
  g.parts = fitSegs(p, n);
  return makeBug(g, { hue: o.hue ?? Math.round((sp.hue + rint(-10, 10) + 360) % 360), ...o });
}
export const randomSpeciesBug = (o = {}) => speciesBug(weighted(D.species, (s) => s.weight).id, o);
// A first-cross hybrid of two different random species.
export function randomHybrid(o = {}) {
  const a = randomSpeciesBug(),
    b = speciesBug(
      weighted(
        D.species.filter((s) => !a.genes.anc[s.id]),
        (s) => s.weight,
      ).id,
    );
  const egg = breed(a, b, 0.04);
  return makeBug(egg.genes, { hue: egg.hue, gen: 2, ...o });
}

// Every way a bug can get one step better: a gene up by one, or a non-basic trait.
function upgradeOptions(g) {
  const c = D.config,
    opts = [];
  for (const k of c.numericGenes) if (g[k] < 3) opts.push({ k, v: g[k] + 1 });
  for (const s of c.slots)
    for (const t of BY_SLOT[s])
      if (t.id !== c.baseTraits[s] && t.id !== g[s]) opts.push({ k: s, v: t.id, w: t.weight });
  return opts;
}

export function upgrade(g, avoidSlots = new Set()) {
  let opts = upgradeOptions(g).filter((o) => !avoidSlots.has(o.k));
  if (!opts.length) opts = upgradeOptions(g);
  if (!opts.length) return null;
  const o = weighted(opts, (x) => x.w ?? 2.5);
  g[o.k] = o.v;
  return o.k;
}

// A base bug with n notable things about it (trait slots don't get overwritten twice).
export function bugWith(n, o = {}) {
  const g = { ...baseGenes(), morph: randomMorph(0.18) };
  g.parts = plainParts(segCount(g.morph));
  const used = new Set();
  // about half of a bug's improvements are body parts, the rest stats and instincts
  for (let i = 0; i < n; i++) {
    if (Math.random() < 0.5) {
      g.parts = upgradeParts(g.parts);
      continue;
    }
    const k = upgrade(g, used);
    if (D.config.slots.includes(k)) used.add(k);
  }
  return makeBug(g, o);
}
export const wildBug = () => randomSpeciesBug({ wild: true });

export function breed(a, b, extraMutation = 0) {
  const c = D.config;
  const g = {};
  const mutated = [];
  const bm = breedMorph(a.genes.morph, b.genes.morph, c.mutationChance + extraMutation);
  g.morph = bm.morph;
  if (bm.mutated.length) mutated.push("body");
  const bp = breedParts(a.genes.parts, b.genes.parts, segCount(g.morph), c.mutationChance + extraMutation);
  g.parts = bp.parts;
  if (bp.mutated.length) mutated.push("parts");
  for (const k of [...c.numericGenes, ...c.slots]) {
    g[k] = (chance(0.5) ? a.genes[k] : b.genes[k]) ?? baseGenes()[k];
    if (chance(c.mutationChance + extraMutation)) {
      const before = g[k];
      if (c.numericGenes.includes(k)) g[k] = g[k] === 1 ? 2 : g[k] === 3 ? 2 : g[k] + pick([-1, 1]);
      else
        g[k] = weighted(
          BY_SLOT[k].filter((t) => t.id !== before),
          (t) => t.weight + 1,
        ).id;
      mutated.push(k);
    }
  }
  g.anc = mixAncestry(a.genes.anc, b.genes.anc);
  g.look = breedLook(a.genes.look, b.genes.look, c.mutationChance + extraMutation);
  let dh = ((b.hue - a.hue + 540) % 360) - 180;
  const hue = Math.round((a.hue + dh * Math.random() + rint(-15, 15) + 360) % 360);
  return { genes: g, hue, parents: [a.name, b.name], gen: Math.max(a.gen, b.gen) + 1, mutated };
}

export function geneLabel(k, v) {
  const c = D.config;
  if (c.numericGenes.includes(k)) return c.levelNames[k][v];
  return T[v].name;
}
