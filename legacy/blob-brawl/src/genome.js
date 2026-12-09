// Blob genomes: traits per slot, size, colour and the shape of the body's item grid.
import { D, T, I, BY_SLOT } from "./data.js";
import { rnd, rint, pick, chance, weighted, clamp } from "./rng.js";
import { save } from "./save.js";

const SYL_A = ["Bl", "Gl", "M", "Sq", "P", "Gr", "Fl", "Z", "Wub", "Sn", "Br", "Kr", "Tw", "Pl", "Dr", "Sl"];
const SYL_B = ["oo", "u", "i", "ee", "o", "a", "ub", "ib", "ol", "ip", "um", "ix"];
const SYL_C = ["p", "b", "gle", "rk", "sh", "mo", "ble", "t", "nk", "zz", "ly", "x", "", ""];

export function makeName() {
  let n = pick(SYL_A) + pick(SYL_B) + pick(SYL_C);
  if (chance(0.25)) n += pick(["a", "o", "y", "ette", "kin", "us"]);
  return n;
}

export const cellTarget = (size) => D.config.cellsBase + size * D.config.cellsPerSize;

const key = (x, y) => x + "," + y;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function connected(set) {
  if (!set.size) return true;
  const start = set.values().next().value;
  const seen = new Set([start]);
  const q = [start];
  while (q.length) {
    const [x, y] = q.pop().split(",").map(Number);
    for (const [dx, dy] of DIRS) {
      const k = key(x + dx, y + dy);
      if (set.has(k) && !seen.has(k)) { seen.add(k); q.push(k); }
    }
  }
  return seen.size === set.size;
}

// Grow or shrink a set of grid cells to `target`, keeping it one connected body.
export function resizeCells(cells, target) {
  const max = D.config.gridMax;
  const set = new Set(cells.map(([x, y]) => key(x, y)));
  if (!set.size) set.add(key(3, 3));
  let guard = 0;
  while (set.size < target && guard++ < 2000) {
    const [x, y] = pick([...set]).split(",").map(Number);
    const [dx, dy] = pick(DIRS);
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= max || ny >= max) continue;
    set.add(key(nx, ny));
  }
  guard = 0;
  while (set.size > target && guard++ < 2000) {
    const k = pick([...set]);
    set.delete(k);
    if (!connected(set)) set.add(k);
  }
  return normalize([...set].map((k) => k.split(",").map(Number)));
}

function normalize(cells) {
  const mx = Math.min(...cells.map((c) => c[0]));
  const my = Math.min(...cells.map((c) => c[1]));
  return cells.map(([x, y]) => [x - mx, y - my]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

export function newId() {
  save.nextId = (save.nextId || 1) + 1;
  return "b" + save.nextId + "_" + Math.floor(Math.random() * 1e6).toString(36);
}

export function newGenome(o) {
  const size = clamp(o.size ?? 2, 1, 5);
  return {
    id: newId(),
    name: o.name ?? makeName(),
    gen: o.gen ?? 1,
    size,
    weapon: o.weapon, armor: o.armor, loco: o.loco, organ: o.organ,
    hue: ((o.hue ?? rint(0, 359)) + 360) % 360,
    cells: o.cells ?? resizeCells([[3, 3]], cellTarget(size)),
    parents: o.parents ?? [],
    wild: !!o.wild,
    seed: Math.random() * 100,
  };
}

export function randomTrait(slot, rareBoost = 0) {
  const w = D.config.rarityWeights;
  return weighted(BY_SLOT[slot], (t) => w[t.rarity] * (t.rarity === 3 ? 1 + rareBoost * 3 : t.rarity === 2 ? 1 + rareBoost : 1)).id;
}

export function wildGenome(level = 1, guaranteeRare = true) {
  const o = { size: clamp(rint(1, 2) + Math.floor(level / 3), 1, 5), wild: true, gen: 1 };
  for (const s of D.config.slots) o[s] = randomTrait(s, level * 0.1);
  if (guaranteeRare) {
    const s = pick(D.config.slots);
    o[s] = pick(BY_SLOT[s].filter((t) => t.rarity === 3)).id;
  }
  return newGenome(o);
}

export function breed(a, b) {
  const c = D.config;
  let size = Math.round((a.size + b.size) / 2 + rnd(-0.5, 0.5));
  if (chance(c.sizeMutationChance)) size += pick([-1, 1]);
  size = clamp(size, 1, 5);
  const o = { size, gen: Math.max(a.gen, b.gen) + 1, parents: [a.name, b.name] };
  const mutated = [];
  for (const s of c.slots) {
    if (chance(c.mutationChance)) { o[s] = randomTrait(s); mutated.push(s); }
    else o[s] = chance(0.5) ? a[s] : b[s];
  }
  let dh = ((b.hue - a.hue + 540) % 360) - 180;
  o.hue = a.hue + dh * rnd(0.3, 0.7) + rnd(-18, 18);
  const base = Math.abs(a.size - size) <= Math.abs(b.size - size) ? a : b;
  let cells = resizeCells(base.cells, cellTarget(size) + (base.cells.length - cellTarget(base.size)));
  if (chance(0.3)) cells = resizeCells(resizeCells(cells, cells.length - 1), cells.length);
  o.cells = cells;
  const g = newGenome(o);
  g.mutated = mutated;
  return g;
}

export function mutateSlot(g, slot, rareBoost = 0) {
  const old = g[slot];
  let tries = 0;
  do { g[slot] = randomTrait(slot, rareBoost); } while (g[slot] === old && tries++ < 20);
  return T[g[slot]];
}

// Item shapes, rotated 0-3 quarter turns. Returns list of [x, y] cells.
export function shapeCells(itemId, rot = 0) {
  const sh = I[itemId].shape;
  let cells = [];
  sh.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === "X") cells.push([x, y]); }));
  for (let i = 0; i < (rot & 3); i++) cells = cells.map(([x, y]) => [-y, x]);
  return normalize(cells);
}

// Derived combat numbers from the genome plus the items placed in it.
export function stats(g, items = []) {
  const c = D.config;
  const tr = c.slots.map((s) => T[g[s]]);
  const its = items.map((p) => I[p.id]);
  const sum = (f, rows) => rows.reduce((s, r) => s + (r[f] || 0), 0);
  const w = T[g.weapon], lo = T[g.loco];
  const sizeMul = 1 + (g.size - 1) * c.dmgPerSize;
  const r = c.radiusBase + g.size * c.radiusPerSize;
  const st = {
    radius: r,
    mass: (r * r) / 100,
    maxHp: Math.round(c.hpBase + g.size * c.hpPerSize + sum("hp", tr) + sum("hp", its)),
    dmg: (w.dmg + sum("dmg", its)) * sizeMul,
    cooldown: w.cooldown * (1 - Math.min(0.5, sum("cdr", its))),
    reach: w.reach,
    ranged: !!w.ranged,
    knock: w.knock + sum("knock", its),
    armor: sum("armor", tr) + sum("armor", its),
    speed: Math.max(20, sum("speed", tr) + sum("speed", its) - g.size * c.speedPenaltyPerSize),
    friction: lo.friction,
    hop: lo.hop,
    thorns: sum("thorns", tr) + sum("thorns", its),
    poison: sum("poison", tr) + sum("poison", its),
    regen: sum("regen", tr) + sum("regen", its),
    heal: sum("heal", tr) + sum("heal", its),
    aura: Math.max(...tr.map((t) => t.aura), sum("heal", its) > 0 ? 90 : 0),
    buff: Math.max(...tr.map((t) => t.buff)),
  };
  return st;
}

export function role(g, st = stats(g)) {
  if (st.heal > 0 || st.buff > 0) return "Support";
  if (st.armor >= 4 || st.maxHp >= 120) return "Tank";
  if (st.ranged) return "Ranged";
  return "Fighter";
}

export function rarityOf(g) {
  return Math.max(...D.config.slots.map((s) => T[g[s]].rarity));
}
