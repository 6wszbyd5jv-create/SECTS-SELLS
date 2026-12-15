// Loads the design sheets in data/ and checks every cell and reference before anything uses them.
export const D = {};
export const T = {}; // traits by id
export const BY_SLOT = {}; // slot -> [trait]
export const ITEMS = {}; // tank items by id

import { HEADS, ARMS, FEATS, HINDS } from "./parts.js";
const SHEETS = ["config", "traits", "starters", "tankitems", "morphs", "species"];
export const SPECIES = {}; // species by id

export async function loadData() {
  for (const s of SHEETS) {
    // resolved from this file, so it works from the page and from a background worker
    const res = await fetch(new URL(`../data/${s}.json`, import.meta.url));
    if (!res.ok) throw new Error(`Sheet ${s} failed to load (${res.status})`);
    D[s] = await res.json();
  }
  const problems = validate();
  if (problems.length) throw new Error("Design sheets have problems:\n" + problems.join("\n"));
  for (const t of D.traits) T[t.id] = t;
  for (const s of D.config.slots) BY_SLOT[s] = D.traits.filter((t) => t.slot === s);
  for (const it of D.tankitems) ITEMS[it.id] = it;
  for (const sp of D.species) SPECIES[sp.id] = sp;
}

const filled = (v) => v !== null && v !== undefined && v !== "" && !(typeof v === "number" && Number.isNaN(v));

function checkTable(name, rows, out) {
  if (!Array.isArray(rows)) {
    out.push(`${name}: not a list of rows`);
    return;
  }
  const cols = new Set();
  rows.forEach((r) => Object.keys(r).forEach((k) => cols.add(k)));
  const ids = new Set();
  rows.forEach((r, i) => {
    for (const c of cols) if (!filled(r[c])) out.push(`${name} row ${r.id ?? i}: empty cell "${c}"`);
    if (ids.has(r.id)) out.push(`${name}: duplicate id ${r.id}`);
    ids.add(r.id);
  });
}

function validate() {
  const out = [];
  const c = D.config;
  for (const s of SHEETS.slice(1)) checkTable(s, D[s], out);
  for (const [k, v] of Object.entries(c)) if (!filled(v)) out.push(`config: empty "${k}"`);
  const byId = Object.fromEntries(D.traits.map((t) => [t.id, t]));
  for (const t of D.traits) {
    if (!c.slots.includes(t.slot)) out.push(`traits ${t.id}: unknown slot ${t.slot}`);
    if (!["none", "atk", "def", "flip", "dodge"].includes(t.arch)) out.push(`traits ${t.id}: unknown arch ${t.arch}`);
  }
  for (const s of c.slots) {
    const base = byId[c.baseTraits[s]];
    if (!base || base.slot !== s) out.push(`config baseTraits.${s} must be a ${s} trait`);
    if (!c.slotNames[s]) out.push(`config slotNames missing ${s}`);
  }
  for (const g of c.numericGenes)
    if (!c.geneNames[g] || !c.levelNames[g] || c.levelNames[g].length !== 4)
      out.push(`config gene ${g} needs a name and 4 level names`);
  if (c.speeds.length !== 4) out.push("config speeds needs 4 entries");
  const spIds = new Set(D.species.map((s) => s.id));
  for (const s of D.starters) if (!spIds.has(s.species)) out.push(`starters ${s.id}: unknown species ${s.species}`);
  for (const s of D.species) {
    for (const g of c.numericGenes) if (![1, 2, 3].includes(s[g])) out.push(`species ${s.id}: ${g} must be 1-3`);
    for (const slot of c.slots) {
      if (!byId[s[slot]]) out.push(`species ${s.id}: unknown trait ${s[slot]}`);
      else if (byId[s[slot]].slot !== slot) out.push(`species ${s.id}: ${s[slot]} is not a ${slot} trait`);
    }
    if (!HEADS[s.head]) out.push(`species ${s.id}: unknown head ${s.head}`);
    if (!ARMS[s.arms]) out.push(`species ${s.id}: unknown arms ${s.arms}`);
    if (!HINDS[s.hindLegs]) out.push(`species ${s.id}: unknown hind legs ${s.hindLegs}`);
    if (!["none", "stripes", "bands", "spots", "chevrons"].includes(s.pattern))
      out.push(`species ${s.id}: unknown pattern ${s.pattern}`);
    if (!/^#[0-9a-f]{6}$/i.test(s.pcolor)) out.push(`species ${s.id}: pcolor must be like #1a2b3c`);
    for (const k of ["thorax", "body", "tail"])
      if (!FEATS[s[k]]) out.push(`species ${s.id}: unknown ${k} feature ${s[k]}`);
  }
  for (const it of D.tankitems) if (it.cost < 0) out.push(`tankitems ${it.id}: negative cost`);
  return out;
}
