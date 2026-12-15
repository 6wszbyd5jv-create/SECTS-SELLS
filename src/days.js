// Days passing: eggs hatching, bugs growing, the bug catcher's stock.
import { sfx } from "./audio.js";
import { makeBug, maxHp, randomHybrid, randomSpeciesBug, regrowLeg, speciesBug } from "./bug.js";
import { log, toast } from "./core.js";
import { D, ITEMS } from "./data.js";
import { LIMITS, addLegPair } from "./morph.js";
import { chance, clamp, pick, rint, rnd } from "./rng.js";
import { resetSave, save, writeSave } from "./save.js";

// ---------------------------------------------------------------- days
// What the tank's decorations add up to.
export function tankBonus(col) {
  return (save.items || []).reduce((s, id) => s + (ITEMS[id]?.[col] || 0), 0);
}

export const eggCap = () => D.config.eggSlots + tankBonus("eggs");

// Tank upgrades bought in the shop: a bigger tank, a heat lamp for the eggs, an auto-feeder.
export const upg = () => (save.upgrades ||= { tank: 0, lamp: false, feeder: false });

export const capacity = () => D.config.tankCapacity + 2 * upg().tank;

export const hatchTime = () => 1;
// eggs hatch the next day
// fed days a hatchling needs to grow up (the heat lamp makes it one fewer)
export const growNeed = () => Math.max(1, D.config.growDays - (upg().lamp ? 1 : 0));

// What the tank's decorations do to an egg: longer legs, an extra pair, bigger head weapons, spikes.
export function nurture(egg) {
  const g = egg.genes,
    m = g.morph,
    p = g.parts;
  let changed = false;
  const legLen = tankBonus("legLen");
  if (legLen) {
    for (const l of m.legs) {
      l.upper = clamp(l.upper * (1 + legLen), LIMITS.upper[0], LIMITS.upper[1]);
      l.lower = clamp(l.lower * (1 + legLen), LIMITS.lower[0], LIMITS.lower[1]);
    }
    m.legUpper = m.legs[0].upper;
    m.legLower = m.legs[0].lower;
    changed = true;
  }
  if (chance(tankBonus("legPairs")) && m.legs.length < LIMITS.pairs[1] * 2) {
    addLegPair(m);
    changed = true;
  }
  const grow = tankBonus("headGrow");
  if (grow && p.head.kind !== "jaws") {
    p.head.size = clamp(p.head.size * (1 + grow), 0.5, 2.2);
    changed = true;
  }
  const sp = tankBonus("spikes");
  if (sp) {
    const pointy = p.segs.filter((s) => s.feat === "spikes" || s.feat === "stinger" || s.feat === "scorpion");
    if (pointy.length) pointy.forEach((s) => (s.len = clamp(s.len * (1 + sp), 0.2, 1.6)));
    if (chance(sp)) {
      const n = p.segs.length,
        i = rint(0, n - 1),
        s = p.segs[i];
      if (s.feat === "none") {
        s.feat = i === n - 1 && n > 1 && chance(0.4) ? pick(["stinger", "scorpion"]) : "spikes";
        s.len = rnd(0.4, 0.8);
      }
    }
    changed = true;
  }
  return changed;
}

export function newDay() {
  const c = D.config;
  save.day++;
  let regrew = 0;
  const heal = c.healPerDay;
  for (const b of save.bugs) {
    b.hp = Math.min(maxHp(b.genes), b.hp + heal);
    if (regrowLeg(b)) regrew++;
    b.armor = b.genes.parts.segs.map((x) => x.feat === "armor");
  }
  // the auto-feeder feeds whoever is hungry before bedtime, while there's food to spare
  let autoFed = 0;
  if (upg().feeder)
    for (const b of save.bugs)
      if (b.hunger > 0 && save.food >= 1) {
        save.food--;
        b.hunger = 0;
        autoFed++;
      }
  // hatchlings grow up on full bellies: each day it went to bed fed counts toward growing up
  const grown = [];
  for (const b of save.bugs)
    if (b.juvenile && !(b.hunger > 0)) {
      b.growth = (b.growth || 0) + 1;
      if (b.growth >= growNeed()) {
        b.juvenile = false;
        grown.push(b);
      }
    }
  // hunger: every bug gets hungry each day; unfed for too long, it dies
  const starved = [];
  for (const b of save.bugs) {
    b.hunger = (b.hunger || 0) + 1;
    if (b.hunger > 3) starved.push(b);
  }
  save.bugs = save.bugs.filter((b) => !starved.includes(b));
  const hatched = [];
  for (const e of save.eggs) {
    if (save.day >= e.hatchDay && save.bugs.length < capacity()) {
      const b = makeBug(e.genes, { hue: e.hue, parents: e.parents, gen: e.gen });
      b.juvenile = true;
      b.growth = 0;
      b.hunger = 1; // a hungry little hatchling
      save.bugs.push(b);
      hatched.push(b);
      e.done = true;
    }
  }
  save.eggs = save.eggs.filter((e) => !e.done);
  const couple = null; // breeding happens in the love tank now, never on its own
  rollCatcher();
  writeSave();
  const msgs = [`<b>Day ${save.day}.</b> Your bugs rest and heal.${regrew ? " Lost legs are growing back." : ""}`];
  if (autoFed) msgs.push(`The auto-feeder fed ${autoFed} bug${autoFed > 1 ? "s" : ""} last night.`);
  if (grown.length) msgs.push(`<b>${grown.map((b) => b.name).join(", ")}</b> grew up and can compete now!`);
  if (starved.length) msgs.push(`<span class="bad">${starved.map((b) => b.name).join(", ")} starved.</span>`);
  if (save.bugs.some((b) => b.hunger > 0)) msgs.push("Your bugs are hungry: click the bubbles to feed them.");
  if (hatched.length)
    msgs.push(
      `An egg hatched: <b>${hatched.map((b) => b.name).join(", ")}</b>! Feed hatchlings for ${growNeed()} day${growNeed() > 1 ? "s" : ""} to grow them up.`,
    );
  if (couple)
    msgs.push(
      `<b>${couple[0].name}</b> and <b>${couple[1].name}</b> paired up overnight and laid an egg!${couple[2].mutated.length ? " It looks a little different..." : ""}`,
    );
  toast(msgs.join("<br>"), 4);
  if (hatched.length || couple) sfx("bubble");
  log(
    "day",
    save.day,
    "food",
    save.food,
    "bugs",
    save.bugs.length,
    "eggs",
    save.eggs.length,
    hatched.length ? "hatched " + hatched.map((b) => b.name) : "",
    couple ? `paired ${couple[0].name}+${couple[1].name}` : "",
  );
}

export function shuffle2(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, 2);
}

// The bug catcher brings three bugs to sell each day: plainer ones cheap, better ones dear.
export function rollCatcher() {
  const c = D.config;
  // purebreds caught in the wild; now and then a stray hybrid, which costs more
  save.catcher = {
    day: save.day,
    bugs: Array.from({ length: c.catcherBugs }, () => {
      const hy = Math.random() < 0.2;
      const b = hy ? randomHybrid({ wild: true }) : randomSpeciesBug({ wild: true });
      b.price = hy ? 6 : rint(2, 4);
      return b;
    }),
  };
}

export function ensureStart() {
  const c = D.config;
  if (!save.started) {
    resetSave();
    save.started = true;
    save.food = c.startFood;
    save.upgrades = { tank: 0, lamp: false, feeder: false };
    // three purebreds: breed them into hybrids before any of them can compete
    save.bugs = D.starters.map((s) => speciesBug(s.species, { name: s.name, hue: s.hue }));
    rollCatcher();
    writeSave();
  }
}
