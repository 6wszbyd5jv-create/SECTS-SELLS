// Body-part genes. Every bug has a head, a pair of arms (or none), and a feature on each
// body segment (index 0 is the thorax, then the abdomen segments). One big hybrid gene pool.
import { rnd, pick, chance, clamp, weighted } from "./rng.js";

export const HEADS = {
  jaws: { name: "Jaws", desc: "A small bite right at the face." },
  none: { name: "Soft Mouth", desc: "A harmless mouth. This bug can only win by outlasting or by its other parts." },
  mandibles: { name: "Mandibles", desc: "Big crushing jaws. Bite straight through armor." },
  horns: { name: "Needle Nose", desc: "A long piercing beak: whoever reaches first wins." },
  rhino: { name: "Rhino Horn", desc: "A big curved horn that lifts bugs and tips them onto their backs." },
  trapjaw: { name: "Snap Jaws", desc: "Jaws that snap shut with huge force, then take a few seconds to reopen." },
  stag: { name: "Stag Pincers", desc: "Huge pincers that pry other bugs onto their backs." },
  plate: { name: "Head Plate", desc: "A wide armored head that shrugs off hits from the front." },
  sprayer: { name: "Poison Sprayer", desc: "Spits poison globs. A poisoned bug drops a few seconds later." },
};
export const ARMS = {
  none: { name: "No Arms", desc: "" },
  mantis: {
    name: "Mantis Arms",
    desc: "Long reach. Snatches a bug and hauls it to the mouth, or fumbles and gets only a leg.",
  },
  pincers: { name: "Pincer Arms", desc: "Short crab claws with a grip that is hard to wriggle out of." },
};
// What's on the end of a jointed limb: crab-arm tips, and scorpion-tail tips. Inherited on their own.
export const ARM_TIPS = { claw: "Claws", spike: "Spiked Claws", sprayer: "Sprayer Claws" };
export const TAIL_TIPS = { stinger: "Stinger", sprayer: "Sprayer" };
// The hindmost pair of legs can be a special part, like arms are for the front.
export const HINDS = {
  none: { name: "Plain Hind Legs", desc: "" },
  jumper: { name: "Jumping Legs", desc: "Folded hind legs that fire it forward in a darting jump every few seconds." },
  kicker: {
    name: "Kicking Legs",
    desc: "Big folded hind legs that kick out at a bug behind or beside it, each leg on its own.",
  },
};
export const FEATS = {
  none: { name: "Bare", where: "any", desc: "" },
  spikes: { name: "Spikes", where: "any", desc: "Sharp spikes: anything that bumps them dies." },
  armor: { name: "Armor", where: "any", desc: "A shell that takes one hit, then pops off. Grows back overnight." },
  hairs: { name: "Hairs", where: "any", desc: "Fuzz that stops poison and webs." },
  wings: { name: "Wings", where: "thorax", desc: "Flutters away now and then." },
  web: { name: "Web Spinner", where: "tail", desc: "Shoots sticky web from its rear that holds a bug in place." },
  stinger: { name: "Stinger", where: "tail", desc: "A long tail spike that guards its rear." },
  bombardier: {
    name: "Bombardier Butt",
    where: "tail",
    desc: "Lobs a chemical bomb over its back at a foe behind it. The blast knocks bugs flying.",
  },
  acid: { name: "Acid Butt", where: "tail", desc: "Sprays a fan of poison backward at anything chasing it." },
  forceps: { name: "Rear Pincers", where: "tail", desc: "Forceps on the tail that pinch and hold a bug behind it." },
  lantern: { name: "Glow Lantern", where: "tail", desc: "Flashes now and then, stunning bugs close by." },
  scorpion: { name: "Scorpion Tail", where: "tail", desc: "Arcs over its back and stabs at whatever is in front." },
};
const HEAD_W = { none: 1, jaws: 4, mandibles: 3, horns: 2, stag: 2, plate: 2, sprayer: 2, rhino: 2, trapjaw: 2 };
const ARM_W = { none: 6, mantis: 2, pincers: 2 };
const FEAT_W = {
  none: 10,
  spikes: 3,
  armor: 3,
  hairs: 2,
  wings: 2,
  web: 2,
  stinger: 2,
  bombardier: 2,
  scorpion: 2,
  acid: 2,
  forceps: 2,
  lantern: 2,
};
// features whose length gene matters: spike length, or the reach / range of a tail weapon
export const SIZED = new Set(["spikes", "stinger", "scorpion", "bombardier", "acid", "web", "forceps", "lantern"]);

export const plainParts = (nSegs) => ({
  head: { kind: "jaws", size: 1, count: 1 },
  arms: "none",
  armSize: 1,
  hindLegs: "none",
  antennae: 1,
  segs: Array.from({ length: nSegs }, () => ({ feat: "none", len: 0.5 })),
});

// Which features a segment may carry: wings on the thorax, glands on the abdomen, a stinger only at the tail.
export function allowed(feat, i, nSegs) {
  const w = FEATS[feat].where;
  if (w === "any") return true;
  if (w === "thorax") return i === 0;
  if (w === "abdomen") return i > 0;
  if (w === "tail") return i === nSegs - 1 && i > 0;
  return false;
}

// Fit a parts list to a body with nSegs segments (thorax + abdomen), dropping misplaced features.
export function fitSegs(parts, nSegs) {
  const segs = [];
  for (let i = 0; i < nSegs; i++) {
    const s = parts.segs[Math.min(i, parts.segs.length - 1)] || { feat: "none", len: 0.5 };
    segs.push(allowed(s.feat, i, nSegs) ? { ...s } : { feat: "none", len: s.len });
  }
  return { ...parts, head: { ...parts.head }, segs };
}

// One step better: a new head, bigger head parts, arms, or a feature on a segment.
export function upgradeParts(parts) {
  const p = fitSegs(parts, parts.segs.length);
  const opts = [];
  for (const k of Object.keys(HEADS))
    if (k !== p.head.kind && k !== "jaws" && k !== "none")
      opts.push(() => {
        p.head.kind = k;
        p.head.size = rnd(0.8, 1.3);
        p.head.count = 1;
      });
  if (p.head.kind === "horns" && p.head.count < 3) opts.push(() => p.head.count++);
  if (p.head.size < 2) opts.push(() => (p.head.size = clamp(p.head.size + rnd(0.25, 0.5), 0.5, 2.2)));
  for (const k of ["mantis", "pincers"]) if (p.arms !== k) opts.push(() => (p.arms = k));
  if (p.arms === "pincers")
    for (const t of Object.keys(ARM_TIPS)) if ((p.armTip || "claw") !== t) opts.push(() => (p.armTip = t));
  for (const k of ["jumper", "kicker"]) if (p.hindLegs !== k) opts.push(() => (p.hindLegs = k));
  p.segs.forEach((s, i) => {
    for (const f of Object.keys(FEATS))
      if (f !== "none" && f !== s.feat && allowed(f, i, p.segs.length))
        opts.push(() => {
          s.feat = f;
          s.len = rnd(0.35, 0.8);
        });
    if (SIZED.has(s.feat)) opts.push(() => (s.len = clamp(s.len + rnd(0.2, 0.4), 0.2, 1.6)));
  });
  pick(opts)();
  return p;
}

export function randomParts(nSegs, n = 1) {
  let p = plainParts(nSegs);
  for (let i = 0; i < n; i++) p = upgradeParts(p);
  return p;
}

// Children take the head from one parent, the arms from one, and each segment's feature from either.
export function breedParts(a, b, nSegs, mut) {
  const mutated = [];
  const H = chance(0.5) ? a.head : b.head,
    H2 = H === a.head ? b.head : a.head;
  const head = { ...H, size: H.kind === H2.kind && chance(0.4) ? (H.size + H2.size) / 2 : H.size };
  if (chance(mut)) {
    head.kind = weighted(Object.keys(HEADS), (k) => HEAD_W[k]);
    mutated.push("head");
  }
  if (chance(mut)) {
    head.size = clamp(head.size * rnd(0.65, 1.5), 0.5, 2.2);
    mutated.push("head size");
  }
  if (head.kind === "horns" && chance(mut)) {
    head.count = clamp(head.count + pick([-1, 1]), 1, 3);
    mutated.push("horns");
  }
  // arms and their size come together from one parent
  const AP = chance(0.5) ? a : b;
  let arms = AP.arms,
    armSize = AP.armSize || 1,
    armTip = AP.armTip || "claw";
  if (chance(mut * 0.5)) {
    armTip = pick(Object.keys(ARM_TIPS).filter((t) => t !== armTip));
    mutated.push("arm tip");
  }
  if (chance(mut * 0.7)) {
    arms = weighted(Object.keys(ARMS), (k) => ARM_W[k]);
    mutated.push("arms");
  }
  if (chance(mut)) {
    armSize = clamp(armSize * rnd(0.75, 1.35), 0.6, 1.8);
    mutated.push("arm size");
  }
  let hindLegs = (chance(0.5) ? a.hindLegs : b.hindLegs) || "none";
  if (chance(mut * 0.4)) {
    hindLegs = pick(Object.keys(HINDS).filter((k) => k !== hindLegs));
    mutated.push("hind legs");
  }
  // antennae: a blend of the parents, now and then longer or shorter (longer antennae notice foes from further off)
  let antennae = ((a.antennae ?? 1) + (b.antennae ?? 1)) / 2;
  if (chance(mut)) {
    antennae = clamp(antennae * rnd(0.65, 1.5), 0.25, 2);
    mutated.push("antennae");
  }
  const segs = [];
  for (let i = 0; i < nSegs; i++) {
    const sa = a.segs[Math.min(i, a.segs.length - 1)],
      sb = b.segs[Math.min(i, b.segs.length - 1)];
    const s = { ...(chance(0.5) ? sa : sb) };
    if (chance(mut)) {
      s.feat = weighted(Object.keys(FEATS), (k) => FEAT_W[k]);
      s.len = rnd(0.3, 0.9);
      mutated.push("segment");
    }
    if (SIZED.has(s.feat) && chance(mut)) s.len = clamp(s.len * rnd(0.7, 1.5), 0.2, 1.6);
    if (s.feat === "scorpion" && chance(mut * 0.5)) {
      s.tip = (s.tip || "stinger") === "stinger" ? "sprayer" : "stinger";
      mutated.push("tail tip");
    }
    segs.push(allowed(s.feat, i, nSegs) ? s : { feat: "none", len: s.len });
  }
  return { parts: { head, arms, armSize, armTip, hindLegs, antennae, segs }, mutated };
}

// Plain-language summary of a bug's kit, e.g. "2 long horns, mantis arms, spiky back".
export function describeParts(p) {
  const out = [];
  const big = p.head.size > 1.45 ? "huge " : p.head.size > 1.15 ? "long " : p.head.size < 0.75 ? "stubby " : "";
  if (p.head.kind === "horns") out.push(p.head.count > 1 ? `${p.head.count} ${big}needles` : `a ${big}needle nose`);
  else if (p.head.kind !== "jaws") out.push(`${big}${HEADS[p.head.kind].name.toLowerCase()}`);
  if (p.arms !== "none")
    out.push(
      ((p.armSize || 1) > 1.3 ? "big " : (p.armSize || 1) < 0.8 ? "little " : "") +
        (p.arms === "pincers" && p.armTip && p.armTip !== "claw"
          ? ARM_TIPS[p.armTip].toLowerCase()
          : ARMS[p.arms].name.toLowerCase()),
    );
  if (p.hindLegs !== "none" && HINDS[p.hindLegs]) out.push(HINDS[p.hindLegs].name.toLowerCase());
  const feats = {};
  p.segs.forEach((s) => {
    if (s.feat !== "none") feats[s.feat] = (feats[s.feat] || 0) + 1;
  });
  for (const [f, n] of Object.entries(feats)) {
    const len =
      f === "spikes" || f === "stinger" ? Math.max(...p.segs.filter((s) => s.feat === f).map((s) => s.len)) : 0;
    const pre = len > 1 ? "long " : "";
    out.push(
      f === "spikes"
        ? `${pre}spikes${n > 1 ? ` on ${n} segments` : ""}`
        : f === "armor"
          ? `armor${n > 1 ? ` ×${n}` : ""}`
          : `${pre}${FEATS[f].name.toLowerCase()}`,
    );
  }
  return out;
}
export const kitSummary = (p) => {
  const d = describeParts(p);
  return d.length ? d.slice(0, 2).join(", ") : "plain jaws";
};
