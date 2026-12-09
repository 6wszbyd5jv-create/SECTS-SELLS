// Loads the design sheets in data/ and checks them before anything uses them.
export const D = {};
export const T = {};          // traits by id
export const I = {};          // items by id
export const BY_SLOT = {};    // slot -> [trait]

const SHEETS = ["config", "traits", "items", "obstacles", "events", "starters"];
const EFFECTS = ["wild", "mutate", "raremutate", "grow", "cells", "gold", "food"];

export async function loadData() {
  for (const s of SHEETS) {
    const res = await fetch(`data/${s}.json`);
    if (!res.ok) throw new Error(`Sheet ${s} failed to load (${res.status})`);
    D[s] = await res.json();
  }
  const problems = validate();
  if (problems.length) throw new Error("Design sheets have problems:\n" + problems.join("\n"));
  for (const t of D.traits) T[t.id] = t;
  for (const it of D.items) I[it.id] = it;
  for (const s of D.config.slots) BY_SLOT[s] = D.traits.filter((t) => t.slot === s);
}

function filled(v) {
  return v !== null && v !== undefined && v !== "" && !(typeof v === "number" && Number.isNaN(v));
}

function checkTable(name, rows, out) {
  if (!Array.isArray(rows)) { out.push(`${name}: not a list of rows`); return; }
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
  const traitIds = new Set(D.traits.map((t) => t.id));
  for (const t of D.traits) {
    if (!c.slots.includes(t.slot)) out.push(`traits ${t.id}: unknown slot ${t.slot}`);
    if (![1, 2, 3].includes(t.rarity)) out.push(`traits ${t.id}: rarity must be 1-3`);
  }
  for (const s of c.slots) {
    if (!D.traits.some((t) => t.slot === s)) out.push(`config slot ${s} has no traits`);
    if (!c.slotNames[s]) out.push(`config slotNames missing ${s}`);
  }
  for (const it of D.items) {
    const sh = it.shape;
    if (!Array.isArray(sh) || !sh.length) { out.push(`items ${it.id}: bad shape`); continue; }
    if (sh.some((row) => row.length !== sh[0].length || /[^X.]/.test(row))) out.push(`items ${it.id}: shape rows must be equal X/. strings`);
    if (!sh.join("").includes("X")) out.push(`items ${it.id}: empty shape`);
    if (![1, 2, 3].includes(it.rarity)) out.push(`items ${it.id}: rarity must be 1-3`);
  }
  for (const o of D.obstacles) if (!["circle", "capsule"].includes(o.kind)) out.push(`obstacles ${o.id}: unknown kind ${o.kind}`);
  for (const e of D.events) {
    if (!EFFECTS.includes(e.effect)) out.push(`events ${e.id}: unknown effect ${e.effect}`);
    if (e.slot !== "any" && !c.slots.includes(e.slot)) out.push(`events ${e.id}: unknown slot ${e.slot}`);
    if (!["pick", "none"].includes(e.target)) out.push(`events ${e.id}: target must be pick or none`);
  }
  for (const s of D.starters) {
    for (const slot of c.slots) {
      if (!traitIds.has(s[slot])) out.push(`starters ${s.id}: unknown trait ${s[slot]}`);
      else if (D.traits.find((t) => t.id === s[slot]).slot !== slot) out.push(`starters ${s.id}: ${s[slot]} is not a ${slot} trait`);
    }
  }
  if (c.rarityWeights.length !== 4) out.push("config rarityWeights needs 4 entries");
  return out;
}
