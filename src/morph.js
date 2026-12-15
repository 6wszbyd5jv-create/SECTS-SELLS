// Body plans as genes: segment proportions, abdomen segments, and every leg on its own.
// All lengths are in units of the bug's radius (which its Size gene sets).
import { D } from "./data.js";
import { rnd, pick, chance, weighted, clamp } from "./rng.js";

export const LIMITS = {
  headL: [0.22, 1.2],
  headW: [0.28, 1.35],
  thoraxL: [0.28, 1.0],
  thoraxW: [0.35, 1.25],
  abdN: [1, 8],
  abdL: [0.4, 2.8],
  abdW: [0.25, 1.7],
  upper: [0.25, 1.8],
  lower: [0.25, 2.2],
  thick: [0.04, 0.2],
  splay: [-0.2, 0.8],
  pairs: [1, 8],
};
const lim = (k, v) => clamp(v, LIMITS[k][0], LIMITS[k][1]);
const jit = (v, amt) => v * (1 + rnd(-amt, amt));

// Spread leg pairs along the body: thorax first, then down the abdomen segments.
function placeLegs(m, pairs, proto) {
  const legs = [];
  for (let p = 0; p < pairs; p++) {
    // node 1 is the thorax, nodes 2.. are abdomen segments
    let node, at;
    if (pairs <= 3 || p < 3) {
      node = 1;
      at = pairs === 1 ? 0 : p / Math.max(1, Math.min(pairs, 3) - 1) - 0.5;
    } else {
      const extra = p - 3,
        nAb = m.abdN;
      node = 2 + Math.min(nAb - 1, Math.floor((extra * nAb) / Math.max(1, pairs - 3)));
      at = 0;
    }
    for (const side of [-1, 1]) {
      const src = proto ? proto[legs.length] : null;
      legs.push({
        node,
        at: at * 0.8,
        side,
        upper: src ? src.upper : m.legUpper,
        lower: src ? src.lower : m.legLower,
        thick: src ? src.thick : m.legThick,
        splay: (src ? src.splay : m.legSplay) + (p - (pairs - 1) / 2) * 0.12,
      });
    }
  }
  return legs;
}

export function fromPreset(p, noise = 0) {
  const m = {
    headL: lim("headL", jit(p.headL, noise)),
    headW: lim("headW", jit(p.headW, noise)),
    thoraxL: lim("thoraxL", jit(p.thoraxL, noise)),
    thoraxW: lim("thoraxW", jit(p.thoraxW, noise)),
    abdN: p.abdN,
    abdL: lim("abdL", jit(p.abdL, noise)),
    abdW: lim("abdW", jit(p.abdW, noise)),
    legUpper: p.legUpper,
    legLower: p.legLower,
    legThick: p.legThick,
    legSplay: p.legSplay,
  };
  // every leg on a bug shares one length and thickness (a little natural variation for the whole set)
  m.legUpper = lim("upper", jit(p.legUpper, noise * 0.6));
  m.legLower = lim("lower", jit(p.legLower, noise * 0.6));
  m.legs = placeLegs(m, p.legPairs);
  return m;
}
export const presetById = (id) => D.morphs.find((p) => p.id === id) || D.morphs[0];
export const baseMorph = () => fromPreset(presetById("beetle"));
export const randomMorph = (noise = 0.15) =>
  fromPreset(
    weighted(D.morphs, (p) => p.weight),
    noise,
  );

// Children take each feature from one parent or a blend, then maybe mutate.
export function breedMorph(a, b, mut) {
  const pickv = (x, y) => (chance(0.35) ? (x + y) / 2 : chance(0.5) ? x : y);
  const m = {};
  const mutated = [];
  for (const k of ["headL", "headW", "thoraxL", "thoraxW", "abdL", "abdW"]) {
    m[k] = pickv(a[k], b[k]);
    if (chance(mut)) {
      m[k] = lim(k, m[k] * rnd(0.6, 1.55));
      mutated.push(k);
    }
    m[k] = lim(k, m[k]);
  }
  m.abdN = chance(0.5) ? a.abdN : b.abdN;
  if (chance(mut * 0.6)) {
    m.abdN = lim("abdN", m.abdN + pick([-1, 1, 2]));
    mutated.push("abdN");
  }
  // legs: the count (always pairs) comes from one parent; the leg shape is one gene for the whole set, so a bug's
  // legs all match. Long x short gives long, short or something in between, never a mix.
  const base = chance(0.5) ? a : b;
  let pairs = base.legs.length / 2;
  if (chance(mut * 0.5)) {
    pairs = lim("pairs", pairs + pick([-1, 1]));
    mutated.push("legs");
  }
  const avgOf = (par, k) => par.legs.reduce((s, l) => s + l[k], 0) / Math.max(1, par.legs.length);
  for (const [k, lk] of [
    ["legUpper", "upper"],
    ["legLower", "lower"],
    ["legThick", "thick"],
  ]) {
    const va = a[k] ?? avgOf(a, lk),
      vb = b[k] ?? avgOf(b, lk);
    m[k] = lim(lk, pickv(va, vb));
  }
  m.legSplay = base.legSplay;
  if (chance(mut)) {
    m.legUpper = lim("upper", m.legUpper * rnd(0.65, 1.5));
    m.legLower = lim("lower", m.legLower * rnd(0.65, 1.5));
    m.legThick = lim("thick", m.legThick * rnd(0.75, 1.35));
    mutated.push("leg");
  }
  m.legs = placeLegs(m, pairs);
  return { morph: m, mutated };
}

// One more pair of legs, copied from the back pair.
export function addLegPair(m) {
  const pairs = m.legs.length / 2;
  if (pairs >= LIMITS.pairs[1]) return;
  const proto = m.legs.map((l) => ({ ...l }));
  proto.push({ ...m.legs[m.legs.length - 2] }, { ...m.legs[m.legs.length - 1] });
  m.legs = placeLegs(m, pairs + 1, proto);
}

// Even out a body's legs: every leg gets the average length and thickness (for bugs bred before legs matched).
export function evenLegs(m) {
  const n = Math.max(1, m.legs.length),
    avg = (k) => m.legs.reduce((s, l) => s + l[k], 0) / n;
  m.legUpper = avg("upper");
  m.legLower = avg("lower");
  m.legThick = avg("thick");
  m.legs = placeLegs(m, m.legs.length / 2);
}

// Plain-language notes about a body plan, for cards.
export function describe(m) {
  const out = [];
  const len = m.headL + m.thoraxL + m.abdL;
  const avgLeg = m.legs.reduce((s, l) => s + l.upper + l.lower, 0) / Math.max(1, m.legs.length);
  if (m.headW > 0.95) out.push("huge head");
  if (m.abdW > 1.3) out.push("swollen abdomen");
  if (m.thoraxW > 1.0 && m.abdW > 1.0) out.push("round and broad");
  if (len > 2.6) out.push("long body");
  if (m.abdN >= 4) out.push(`${m.abdN} segments`);
  if (avgLeg > 2.2) out.push("stilt legs");
  else if (avgLeg < 0.95) out.push("stubby legs");
  let lopsided = false;
  for (let i = 0; i + 1 < m.legs.length; i += 2) {
    const L = m.legs[i],
      Rr = m.legs[i + 1];
    if (Math.abs(L.upper + L.lower - Rr.upper - Rr.lower) > 0.45) lopsided = true;
  }
  if (lopsided) out.push("mismatched legs");
  return out;
}
export const legCount = (m) => m.legs.length;
