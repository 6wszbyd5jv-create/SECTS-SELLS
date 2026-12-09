import { D, T, ITEMS, loadData } from "./data.js";
import { save, loadSave, writeSave, resetSave } from "./save.js";
import { makeBug, baseGenes, wildBug, bugWith, awarenessOf, speciesBug, randomSpeciesBug, randomHybrid, isPure, ancestryText, breed, maxHp, armorOf, strengthOf, recoverTime, canRecover, hitDamage, archetype, geneLabel, radiusOf, hurtOf, condition, legsLost, regrowLeg, hurtSpeedMul, legSpeed } from "./bug.js";
import { Creature, DT } from "./creature.js";
import { describe, fromPreset, presetById, addLegPair, LIMITS, evenLegs } from "./morph.js";
import { HEADS, ARMS, FEATS, describeParts, fitSegs, plainParts } from "./parts.js";
import { portrait, heartsHTML } from "./drawbug.js";
import { genArena, sandCanvas, drawStone, brain, Fight, drawFight, fitView, fmtHalves, TEAM_COLORS } from "./fight.js";
import { initAudio, sfx, setMuted, isMuted, suspend } from "./audio.js";
import { rnd, rint, pick, chance, clamp } from "./rng.js";

const cv = document.getElementById("world");
const ctx = cv.getContext("2d");
const ui = document.getElementById("ui");
const toastEl = document.getElementById("toast");
const params = new URLSearchParams(location.search);
const AUTO = params.has("auto");
const log = (...a) => AUTO && console.log("[auto]", ...a);

const S = { screen: "boot", t: 0, sel: [], focus: null, tank: new Map(), scene: null, fight: null, foes: null, foesDay: 0, speed: 1, paused: false, hover: null, bubbles: [], autoT: 0, autoN: 0 };
let W = 0, H = 0, DPR = 1;

// ---------------------------------------------------------------- helpers
function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; }
function btn(label, cls, fn, disabled = false) {
  const b = el("button", cls, label);
  b.disabled = disabled;
  b.addEventListener("click", (e) => { e.stopPropagation(); sfx("click"); fn(); });
  return b;
}
let toastT = 0;
function toast(msg, secs = 2.8) { toastEl.innerHTML = msg; toastEl.classList.add("on"); toastT = secs; }
const bugById = (id) => save.bugs.find((b) => b.id === id);

function statsHTML(bug, opts = {}) {
  const g = bug.genes, c = D.config;
  const rec = recoverTime(g);
  const recTxt = canRecover(g) ? `${rec.toFixed(1)}s` : `<span class="bad">can't</span>`;
  return `<div class="stats">
    ${opts.full ? "" : `<div class="srow"><span class="k">Condition</span><b class="${bug.hp < maxHp(g) ? "bad" : ""}">${condition(bug)}</b></div>`}
    <div class="srow"><span class="k">Head</span><b class="${g.parts.head.kind === "jaws" ? "plain" : "cool"}">${headLabel(g.parts.head)}</b></div>
    <div class="srow"><span class="k">Arms</span><b class="${g.parts.arms === "none" ? "plain" : "cool"}">${ARMS[g.parts.arms].name}</b></div>
    <div class="srow"><span class="k">Segments</span><b class="${g.parts.segs.some((x) => x.feat !== "none") ? "cool" : "plain"}">${segLabel(g.parts)}</b></div>
    <div class="srow"><span class="k">Size</span><b>${c.levelNames.size[g.size]}</b></div>
    <div class="srow"><span class="k">Body</span><b class="${describe(g.morph).length ? "cool" : "plain"}">${g.morph.legs.length} legs${describe(g.morph).length ? ", " + describe(g.morph).join(", ") : ""}</b></div>
    <div class="muted">Strength, speed, temper and habits are hidden: watch it to find out.</div>
  </div>`;
}

const headLabel = (h) => h.kind === "horns" ? `${h.count} horn${h.count > 1 ? "s" : ""}, ${h.size > 1.45 ? "huge" : h.size > 1.15 ? "long" : h.size < 0.75 ? "stubby" : "medium"}` : HEADS[h.kind].name + (h.kind !== "jaws" && h.size > 1.3 ? " (big)" : "");
const segLabel = (p) => p.segs.map((x, i) => (x.feat === "none" ? null : `${FEATS[x.feat].name.toLowerCase()}${x.feat === "spikes" || x.feat === "stinger" ? (x.len > 1 ? " (long)" : x.len < 0.45 ? " (short)" : "") : ""}`)).filter(Boolean).join(", ") || "bare";

// A bug's record across events, e.g. "3 wins in 5".
const recordOf = (b) => (b.fights ? `${b.wins || 0} win${b.wins === 1 ? "" : "s"} in ${b.fights}` : "");
function cardHTML(bug) {
  const hurt = bug.hp < maxHp(bug.genes);
  const status = bug.juvenile ? `hatchling, grows in ${growNeed() - (bug.growth || 0)} fed day${growNeed() - (bug.growth || 0) > 1 ? "s" : ""}` : bug.hunger > 0 ? "hungry" : condition(bug);
  return `<div class="nm">${bug.name}</div><div class="muted">${archetype(bug.genes)}</div><div class="${bug.hunger > 0 || hurt ? "bad" : "muted"}" style="font-size:11px">${status}</div>${recordOf(bug) ? `<div class="muted" style="font-size:11px">${recordOf(bug)}</div>` : ""}`;
}

// The bar across the top of every screen.
function navBar(cur) {
  const n = el("div", "nav");
  n.appendChild(el("span", "logo", "Brood Brawl"));
  for (const [id, label, fn] of [["tank", "Terrarium", showTank], ["shop", "Shop", showShop], ["arena", "Arena", showArena], ["sandbox", "Sandbox", showSandbox]])
    n.appendChild(btn(label, "small" + (cur === id ? " on" : " alt"), fn));
  n.appendChild(el("span", "spacer"));
  n.appendChild(el("span", "day", `Day ${save.day}`));
  n.appendChild(el("span", "food", `Food: ${save.food}`));
  n.appendChild(btn("End day", "small", () => { newDay(); (cur === "tank" ? renderTank : cur === "shop" ? showShop : cur === "arena" ? showArena : showSandbox)(); }));
  return n;
}

// Your bugs, docked at the side of the shop and arena screens.
function dock() {
  const d = el("div", "dock");
  d.appendChild(el("div", "muted", `Your bugs ${save.bugs.length}/${capacity()}`));
  for (const b of save.bugs) {
    const card = el("div", "dcard" + (S.focus === b.id ? " sel" : ""));
    card.appendChild(portrait(b, 40, hurtOf(b)));
    card.insertAdjacentHTML("beforeend", `<div><div class="nm">${b.name}</div><div class="muted">${archetype(b.genes)}</div></div>`);
    card.addEventListener("click", () => { S.focus = b.id; S.sel = [b.id]; showTank(); });
    d.appendChild(card);
  }
  for (const e of save.eggs) d.appendChild(el("div", "dcard egg", `<div class="eggicon"></div><div class="muted">Egg, hatches in ${Math.max(1, e.hatchDay - save.day)}d</div>`));
  return d;
}
function pageShell(cur) {
  ui.innerHTML = "";
  const page = el("div", "page");
  page.appendChild(navBar(cur));
  const body = el("div", "pagebody");
  body.appendChild(dock());
  const main = el("div", "pagemain");
  body.appendChild(main);
  page.appendChild(body);
  ui.appendChild(page);
  return main;
}

// ---------------------------------------------------------------- days
// What the tank's decorations add up to.
function tankBonus(col) { return (save.items || []).reduce((s, id) => s + (ITEMS[id]?.[col] || 0), 0); }
const eggCap = () => D.config.eggSlots + tankBonus("eggs");
// Tank upgrades bought in the shop: a bigger tank, a heat lamp for the eggs, an auto-feeder.
const upg = () => (save.upgrades ||= { tank: 0, lamp: false, feeder: false });
const capacity = () => D.config.tankCapacity + 2 * upg().tank;
const hatchTime = () => 1;  // eggs hatch the next day
// fed days a hatchling needs to grow up (the heat lamp makes it one fewer)
const growNeed = () => Math.max(1, D.config.growDays - (upg().lamp ? 1 : 0));

// What the tank's decorations do to an egg: longer legs, an extra pair, bigger head weapons, spikes.
function nurture(egg) {
  const g = egg.genes, m = g.morph, p = g.parts;
  let changed = false;
  const legLen = tankBonus("legLen");
  if (legLen) { for (const l of m.legs) { l.upper = clamp(l.upper * (1 + legLen), LIMITS.upper[0], LIMITS.upper[1]); l.lower = clamp(l.lower * (1 + legLen), LIMITS.lower[0], LIMITS.lower[1]); } m.legUpper = m.legs[0].upper; m.legLower = m.legs[0].lower; changed = true; }
  if (chance(tankBonus("legPairs")) && m.legs.length < LIMITS.pairs[1] * 2) { addLegPair(m); changed = true; }
  const grow = tankBonus("headGrow");
  if (grow && p.head.kind !== "jaws") { p.head.size = clamp(p.head.size * (1 + grow), 0.5, 2.2); changed = true; }
  const sp = tankBonus("spikes");
  if (sp) {
    const pointy = p.segs.filter((s) => s.feat === "spikes" || s.feat === "stinger" || s.feat === "scorpion");
    if (pointy.length) pointy.forEach((s) => (s.len = clamp(s.len * (1 + sp), 0.2, 1.6)));
    if (chance(sp)) {
      const n = p.segs.length, i = rint(0, n - 1), s = p.segs[i];
      if (s.feat === "none") { s.feat = i === n - 1 && n > 1 && chance(0.4) ? pick(["stinger", "scorpion"]) : "spikes"; s.len = rnd(0.4, 0.8); }
    }
    changed = true;
  }
  return changed;
}

function newDay() {
  const c = D.config;
  save.day++;
  let regrew = 0;
  const heal = c.healPerDay;
  for (const b of save.bugs) { b.hp = Math.min(maxHp(b.genes), b.hp + heal); if (regrowLeg(b)) regrew++; b.armor = b.genes.parts.segs.map((x) => x.feat === "armor"); }
  // the auto-feeder feeds whoever is hungry before bedtime, while there's food to spare
  let autoFed = 0;
  if (upg().feeder) for (const b of save.bugs) if (b.hunger > 0 && save.food >= 1) { save.food--; b.hunger = 0; autoFed++; }
  // hatchlings grow up on full bellies: each day it went to bed fed counts toward growing up
  const grown = [];
  for (const b of save.bugs) if (b.juvenile && !(b.hunger > 0)) { b.growth = (b.growth || 0) + 1; if (b.growth >= growNeed()) { b.juvenile = false; grown.push(b); } }
  // hunger: every bug gets hungry each day; unfed for too long, it dies
  const starved = [];
  for (const b of save.bugs) { b.hunger = (b.hunger || 0) + 1; if (b.hunger > 3) starved.push(b); }
  save.bugs = save.bugs.filter((b) => !starved.includes(b));
  const hatched = [];
  for (const e of save.eggs) {
    if (save.day >= e.hatchDay && save.bugs.length < capacity()) {
      const b = makeBug(e.genes, { hue: e.hue, parents: e.parents, gen: e.gen });
      b.juvenile = true; b.growth = 0; b.hunger = 1;  // a hungry little hatchling
      save.bugs.push(b); hatched.push(b); e.done = true;
    }
  }
  save.eggs = save.eggs.filter((e) => !e.done);
  const couple = null;  // breeding happens in the love tank now, never on its own
  rollCatcher();
  writeSave();
  const msgs = [`<b>Day ${save.day}.</b> Your bugs rest and heal.${regrew ? " Lost legs are growing back." : ""}`];
  if (autoFed) msgs.push(`The auto-feeder fed ${autoFed} bug${autoFed > 1 ? "s" : ""} last night.`);
  if (grown.length) msgs.push(`<b>${grown.map((b) => b.name).join(", ")}</b> grew up and can compete now!`);
  if (starved.length) msgs.push(`<span class="bad">${starved.map((b) => b.name).join(", ")} starved.</span>`);
  if (save.bugs.some((b) => b.hunger > 0)) msgs.push("Your bugs are hungry: click the bubbles to feed them.");
  if (hatched.length) msgs.push(`An egg hatched: <b>${hatched.map((b) => b.name).join(", ")}</b>! Feed hatchlings for ${growNeed()} day${growNeed() > 1 ? "s" : ""} to grow them up.`);
  if (couple) msgs.push(`<b>${couple[0].name}</b> and <b>${couple[1].name}</b> paired up overnight and laid an egg!${couple[2].mutated.length ? " It looks a little different..." : ""}`);
  toast(msgs.join("<br>"), 4);
  if (hatched.length || couple) sfx("bubble");
  log("day", save.day, "food", save.food, "bugs", save.bugs.length, "eggs", save.eggs.length, hatched.length ? "hatched " + hatched.map((b) => b.name) : "", couple ? `paired ${couple[0].name}+${couple[1].name}` : "");
}
function shuffle2(arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, 2); }

// The bug catcher brings three bugs to sell each day: plainer ones cheap, better ones dear.
function rollCatcher() {
  const c = D.config;
  // purebreds caught in the wild; now and then a stray hybrid, which costs more
  save.catcher = { day: save.day, bugs: Array.from({ length: c.catcherBugs }, () => { const hy = Math.random() < 0.2; const b = hy ? randomHybrid({ wild: true }) : randomSpeciesBug({ wild: true }); b.price = hy ? 6 : rint(2, 4); return b; }) };
}

function ensureStart() {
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

// ---------------------------------------------------------------- tank
// The terrarium fills the screen. On its right end, behind glass, is a slim love tank. Beside the tank is a table with
// a meat grinder and the food bowl: one pellet in the bowl for every food you have. The cursor is always a pair of
// tweezers: move bugs and decorations, take pellets from the bowl to feed bugs, or drop a bug in the grinder.
const TANK_ZOOM = 1.6, LOVE_W = 105, TABLE_W = 230;
function tankArea() { const z = TANK_ZOOM; return { x: 12, y: 66, w: Math.max(200, W - 36 - TABLE_W) / z, h: Math.max(160, H - 66 - 72) / z }; }
const loveBox = () => ({ x0: S.scene.W - LOVE_W, y0: 0, x1: S.scene.W, y1: S.scene.H });
const mainBox = () => ({ x0: 0, y0: 0, x1: S.scene.W - LOVE_W - 6, y1: S.scene.H });
const inLove = (id) => (save.love || []).includes(id);
const busyToday = (b) => b.busyDay === save.day;
// the table beside the tank, in screen pixels: the grinder's hopper on top, the bowl below
function tableLayout() {
  const sc = S.scene, x0 = sc.ox + sc.W * TANK_ZOOM + 12, x1 = W - 12, cx = (x0 + x1) / 2, top = 66, bot = H - 72;
  return { x0, x1, cx, top, bot, hopper: { x: cx - 52, y: top + 24, w: 104, h: 70 }, spout: { x: cx + 40, y: top + 190 }, bowl: { x: cx, y: top + 300, rx: 88, ry: 34 } };
}

function buildScene() {
  const a = tankArea();
  const sc = { W: a.w, H: a.h, deco: [], leaves: [], obs: [] };
  const mw = sc.W - LOVE_W - 6;
  for (let i = 0; i < 160; i++) sc.deco.push({ x: Math.random() * sc.W, y: Math.random() * sc.H, r: 1.5 + Math.random() * 4, k: Math.floor(Math.random() * 4), a: Math.random() * 6 });
  for (let i = 0; i < 14; i++) sc.leaves.push({ x: Math.random() * sc.W, y: Math.random() * sc.H, a: Math.random() * 6, s: 16 + Math.random() * 16 });
  for (const [fx, fy, r] of [[0.12, 0.22, 28], [0.7, 0.78, 34], [0.5, 0.2, 18], [0.3, 0.75, 22]]) sc.obs.push({ x: fx * mw, y: fy * sc.H, r, pts: Array.from({ length: 10 }, () => 0.85 + Math.random() * 0.2), rot: Math.random() * 6, kind: "pebble" });
  sc.bg = sandCanvas(sc, DPR);
  sc.ox = a.x; sc.oy = a.y;
  S.scene = sc;
  S.pellets = S.pellets || [];
  S.flying = S.flying || [];
}

// Where each shop item sits (saved as a fraction of the tank so it survives a resize). Items are obstacles bugs bump into.
function itemSpots() {
  const sc = S.scene, mw = sc.W - LOVE_W - 6, defs = [[0.5, 0.86], [0.13, 0.55], [0.86, 0.36], [0.42, 0.13], [0.7, 0.55], [0.28, 0.4]];
  save.itemPos ||= {};
  return (save.items || []).map((id, i) => { const p = (save.itemPos[id] ||= { fx: defs[i % defs.length][0], fy: defs[i % defs.length][1] }); return { id, x: p.fx * mw, y: p.fy * sc.H, r: 14 }; });
}

function syncTank() {
  const sc = S.scene; if (!sc) return;
  const ids = new Set(save.bugs.map((b) => b.id));
  save.love = (save.love || []).filter((id) => ids.has(id));
  for (const id of [...S.tank.keys()]) if (!ids.has(id)) S.tank.delete(id);
  for (const b of save.bugs) if (!S.tank.has(b.id) || S.tank.get(b.id).bug !== b) {
    const R = radiusOf(b.genes) * 1.35 * (b.juvenile ? 0.6 : 1);  // hatchlings are little
    const box = inLove(b.id) ? loveBox() : mainBox();
    const c = new Creature(b, rnd(box.x0 + 40, box.x1 - 40), rnd(box.y0 + 50, box.y1 - 50), rnd(0, 6.28), R);
    c.r = R;
    S.tank.set(b.id, c);
  }
}

// Tank bugs walk on their own legs too, just calmer. Hungry ones go for food pellets they notice.
let tankAcc = 0;
function updateTank(dt) {
  const sc = S.scene; if (!sc) return;
  const bodies = [...S.tank.values()].filter((c) => S.hopper?.id !== c.bug.id);
  const obs = sc.obs.concat(itemSpots());
  tankAcc += dt;
  let n = 0;
  while (tankAcc >= DT && n++ < 8) {
    tankAcc -= DT;
    for (const c of bodies) {
      const bug = c.bug;
      if (S.drag?.c === c) continue;   // held in the tweezers
      const box = inLove(bug.id) ? loveBox() : mainBox();
      c.hurt = hurtOf(bug);
      c.legs.forEach((l, i) => (l.alive = !bug.legs || bug.legs[i] !== false));
      let target = null;
      // a hungry bug heads for the nearest pellet it notices, and eats it when it gets there
      if (bug.hunger > 0 && S.pellets.length) {
        let pd = 1e9, pp = null;
        for (const p of S.pellets) { if (!(p.x > box.x0 && p.x < box.x1)) continue; const d = Math.hypot(p.x - c.x, p.y - c.y); if (d < pd) { pd = d; pp = p; } }
        if (pp && pd < awarenessOf(bug.genes, c.R) * 1.3) {
          target = { isGoal: true, x: pp.x, y: pp.y, r: 0 };
          const H0 = c.nodes[0];
          if (Math.hypot(H0.x - pp.x, H0.y - pp.y) < c.R * 0.8 + 3) eatPellet(c, pp);
        }
      }
      if (!target) {
        let near = null, nd = 1e9;
        for (const o of bodies) if (o !== c && inLove(o.bug.id) === inLove(bug.id)) { const d = Math.hypot(o.x - c.x, o.y - c.y); if (d < nd) { nd = d; near = o; } }
        // tank bugs react to each other the way they would in a fight (if they notice), they just can't hurt anyone here
        if (near && nd < awarenessOf(bug.genes, c.R)) target = near;
      }
      c.obs = obs;
      brain(c, DT, target, box, 0.5);
      const g = bug.genes, alive = c.legs.map((l) => l.alive);
      c.step({ W: box.x1, H: box.y1, x0: box.x0, y0: box.y0, obs, maxSpeed: D.config.speeds[g.speed] * 0.6 * hurtSpeedMul(g, c.hurt, 0) * legSpeed(g, alive), turn: 2.4 }, c.intent);
    }
    // tankmates nudge each other aside
    for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i], b = bodies[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, min = (a.r + b.r) * 1.1;
      if (isFinite(d) && d < min) { const p = (min - d) / 2 * 0.2, nx = dx / d, ny = dy / d; a.moveBy(-nx * p, -ny * p); b.moveBy(nx * p, ny * p); }
    }
    // safety net: a bug whose position went bad is put back down somewhere in the tank, rather than vanishing
    for (const c of bodies) if (!isFinite(c.x) || !isFinite(c.y)) { S.tank.delete(c.bug.id); syncTank(); console.warn("tank bug reset", c.bug.name); }
  }
  // pellets flying out of the grinder into the bowl
  for (const p of S.flying) { p.t += dt; }
  S.flying = S.flying.filter((p) => p.t < p.life);
  // the grinder
  if (S.grind) { S.grind.t += dt; if (S.grind.t >= 1.6) finishGrind(); }
}

function eatPellet(c, p) {
  S.pellets = S.pellets.filter((x) => x !== p);
  c.bug.hunger = 0;
  for (let i = 0; i < 5; i++) S.bubbles.push({ x: p.x + rnd(-4, 4), y: p.y + rnd(-4, 4), vy: -rnd(10, 25), r: rnd(1, 2.5), t: 0, life: 0.6 });
  writeSave(); sfx("bubble");
  if (S.screen === "tank") renderTank();
}

// pellets heaped in a bowl: positions are fixed per pellet so the heap doesn't shimmer
function drawPelletHeap(cx, cy, rx, ry, n) {
  const shown = Math.min(n, 120);
  for (let i = 0; i < shown; i++) {
    const layer = Math.floor(i / 24), k = i % 24, a = k * 2.399 + layer, rr = Math.sqrt((k + 0.5) / 24) * (1 - layer * 0.18);
    const x = cx + Math.cos(a) * rx * 0.8 * rr, y = cy - 4 - layer * 4 + Math.sin(a) * ry * 0.6 * rr;
    ctx.fillStyle = i % 3 ? "#8a5a2a" : "#9a6a36"; ctx.strokeStyle = "#4a2e12"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(x, y, 5, 3.8, a, 0, 6.283); ctx.fill(); ctx.stroke();
  }
}

function drawTable() {
  const T = tableLayout();
  ctx.save();
  // the table top
  const gr = ctx.createLinearGradient(T.x0, 0, T.x1, 0); gr.addColorStop(0, "#6b4a2c"); gr.addColorStop(1, "#5a3c22");
  ctx.fillStyle = gr; ctx.beginPath(); ctx.roundRect(T.x0, T.top - 4, T.x1 - T.x0, T.bot - T.top + 8, 12); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.18)"; ctx.lineWidth = 1; for (let y = T.top + 20; y < T.bot; y += 26) { ctx.beginPath(); ctx.moveTo(T.x0 + 8, y); ctx.bezierCurveTo(T.x0 + 60, y + 4, T.x1 - 60, y - 4, T.x1 - 8, y); ctx.stroke(); }
  // the grinder: a hopper on top, a body with a crank, a spout over the bowl
  const H = T.hopper, spin = S.grind ? S.grind.t * 14 : 0, shake = S.grind ? Math.sin(S.grind.t * 60) * 1.2 : 0;
  ctx.save(); ctx.translate(shake, 0);
  ctx.fillStyle = "#9aa3ab"; ctx.strokeStyle = "#4a5056"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(H.x, H.y); ctx.lineTo(H.x + H.w, H.y); ctx.lineTo(H.x + H.w * 0.68, H.y + H.h); ctx.lineTo(H.x + H.w * 0.32, H.y + H.h); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#2a2e32"; ctx.beginPath(); ctx.ellipse(H.x + H.w / 2, H.y + 6, H.w / 2 - 6, 6, 0, 0, 6.283); ctx.fill();
  const by = H.y + H.h;
  ctx.fillStyle = "#b8c0c8"; ctx.beginPath(); ctx.roundRect(T.cx - 42, by, 84, 64, 10); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.35)"; ctx.fillRect(T.cx - 36, by + 6, 10, 50);
  // the spout
  ctx.fillStyle = "#9aa3ab"; ctx.beginPath(); ctx.roundRect(T.cx + 30, by + 30, 30, 22, 6); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#2a2e32"; ctx.beginPath(); ctx.ellipse(T.cx + 58, by + 41, 4, 8, 0, 0, 6.283); ctx.fill();
  // the crank
  ctx.save(); ctx.translate(T.cx - 42, by + 32); ctx.rotate(spin);
  ctx.strokeStyle = "#4a5056"; ctx.lineWidth = 5; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-26, 0); ctx.stroke();
  ctx.fillStyle = "#c8402a"; ctx.beginPath(); ctx.arc(-26, 0, 6, 0, 6.283); ctx.fill();
  ctx.restore();
  ctx.fillStyle = "#4a5056"; ctx.beginPath(); ctx.arc(T.cx - 42, by + 32, 6, 0, 6.283); ctx.fill();
  ctx.restore();
  // a bug waiting in the hopper
  if (S.hopper) {
    const c = S.tank.get(S.hopper.id);
    if (c) {
      ctx.save(); ctx.beginPath(); ctx.rect(H.x, H.y - 40, H.w, H.h + 40); ctx.clip();
      const sink = S.grind ? Math.min(1, S.grind.t / 1.2) * 60 : 0;
      ctx.translate(H.x + H.w / 2, H.y + 26 + sink); ctx.scale(0.8, 0.8); ctx.translate(-c.x, -c.y);
      c.draw(ctx, {});
      ctx.restore();
    }
  }
  // the bowl, heaped with one pellet per food
  const B = T.bowl;
  ctx.fillStyle = "#c9d6e0"; ctx.strokeStyle = "#7d8a94"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(B.x, B.y, B.rx, B.ry, 0, 0, Math.PI); ctx.lineTo(B.x - B.rx, B.y); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#e4edf3"; ctx.beginPath(); ctx.ellipse(B.x, B.y, B.rx, B.ry * 0.55, 0, 0, 6.283); ctx.fill(); ctx.stroke();
  const inBowl = save.food - (S.drag?.kind === "pellet" ? 1 : 0);
  drawPelletHeap(B.x, B.y, B.rx, B.ry, Math.max(0, inBowl));
  ctx.fillStyle = "#ffd66b"; ctx.font = "bold 16px system-ui"; ctx.textAlign = "center";
  ctx.fillText(`${Math.max(0, inBowl)} food`, B.x, B.y + B.ry + 26);
  // pellets on their way from the spout to the bowl
  for (const p of S.flying) {
    const u = Math.min(1, p.t / p.life), x = T.cx + 58 + (p.tx - T.cx - 58) * u, y = T.hopper.y + T.hopper.h + 41 + (p.ty - T.hopper.y - T.hopper.h - 41) * u - Math.sin(u * Math.PI) * 30;
    ctx.fillStyle = "#8a5a2a"; ctx.beginPath(); ctx.ellipse(x, y, 5, 3.8, p.t * 8, 0, 6.283); ctx.fill();
  }
  ctx.restore();
}

function drawTank() {
  const sc = S.scene; if (!sc) return;
  ctx.save();
  ctx.fillStyle = "rgba(200,235,255,0.22)";
  const z = TANK_ZOOM;
  ctx.beginPath(); ctx.roundRect(sc.ox - 8, sc.oy - 8, sc.W * z + 16, sc.H * z + 16, 18); ctx.fill();
  ctx.beginPath(); ctx.roundRect(sc.ox, sc.oy, sc.W * z, sc.H * z, 12); ctx.clip();
  ctx.translate(sc.ox, sc.oy); ctx.scale(z, z);
  ctx.drawImage(sc.bg, 0, 0, sc.W, sc.H);
  for (const o of sc.obs) drawStone(ctx, o);
  // the love tank: a pink-tinted chamber behind a glass wall, with the nest of eggs
  const L = loveBox();
  ctx.fillStyle = "rgba(255,170,200,0.16)"; ctx.fillRect(L.x0, 0, LOVE_W, sc.H);
  ctx.fillStyle = "rgba(220,240,255,0.55)"; ctx.fillRect(L.x0 - 6, 0, 6, sc.H);
  ctx.fillStyle = "rgba(255,255,255,0.7)"; ctx.fillRect(L.x0 - 5, 0, 1.5, sc.H);
  ctx.fillStyle = "#e88aa8"; ctx.font = "bold 11px system-ui"; ctx.textAlign = "center"; ctx.fillText("♥ love tank ♥", L.x0 + LOVE_W / 2, 14);
  // shop items, where you placed them
  for (const it of itemSpots()) { const d = ITEMS[it.id]; if (d) drawItem(ctx, d.draw, it.x, it.y, 22, S.t); }
  // eggs in the love tank's nest
  save.eggs.forEach((e, i) => {
    const x = L.x0 + 20 + (i % 3) * 26, y = sc.H - 24 - Math.floor(i / 3) * 28;
    ctx.fillStyle = `hsl(${e.hue},35%,85%)`; ctx.strokeStyle = `hsl(${e.hue},30%,45%)`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(x, y + Math.sin(S.t * 3 + i) * 1.2, 9, 12, 0, 0, 6.283); ctx.fill(); ctx.stroke();
    ctx.fillStyle = `hsl(${e.hue},45%,60%)`; ctx.beginPath(); ctx.arc(x - 3, y - 3, 2.5, 0, 6.283); ctx.arc(x + 3, y + 4, 2, 0, 6.283); ctx.fill();
  });
  // food pellets dropped in the tank
  for (const p of S.pellets) {
    ctx.fillStyle = "#8a5a2a"; ctx.strokeStyle = "#4a2e12"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 4.5, 3.5, p.a || 0, 0, 6.283); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "rgba(255,230,180,0.5)"; ctx.beginPath(); ctx.arc(p.x - 1.2, p.y - 1, 1.2, 0, 6.283); ctx.fill();
  }
  const list = [...S.tank.values()].filter((c) => S.hopper?.id !== c.bug.id && S.drag?.c !== c).sort((a, b) => a.y - b.y);
  for (const b of list) {
    b.draw(ctx, { team: S.focus === b.bug.id ? "me" : null, hurt: b.hurt });
    if (b.bug.hunger > 0) {
      // a hunger thought bubble with a little cricket in it; redder the longer it's gone unfed
      const bx = b.x + b.r * 1.2, by = b.y - b.r * 2.2 + Math.sin(S.t * 2 + b.x) * 2;
      ctx.fillStyle = b.bug.hunger >= 3 ? "#ffd0c4" : "#fff";
      ctx.strokeStyle = "rgba(0,0,0,.4)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(bx, by, 11, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(bx - 9, by + 11, 3, 0, 6.283); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#6b4a1c"; ctx.beginPath(); ctx.ellipse(bx, by, 6, 3, -0.3, 0, 6.283); ctx.fill();
      ctx.strokeStyle = "#6b4a1c"; ctx.beginPath(); ctx.moveTo(bx + 2, by); ctx.lineTo(bx + 7, by - 5); ctx.moveTo(bx - 2, by + 1); ctx.lineTo(bx - 6, by + 6); ctx.stroke();
    }
  }
  for (const p of S.bubbles) { ctx.strokeStyle = `rgba(255,255,255,${1 - p.t / p.life})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.stroke(); }
  ctx.restore();
  drawTable();
  // a held bug is drawn on top of everything, a little lifted, in tank scale
  if (S.drag?.kind === "bug") {
    const c = S.drag.c;
    ctx.save(); ctx.translate(sc.ox, sc.oy); ctx.scale(z, z);
    ctx.fillStyle = "rgba(0,0,0,0.18)"; ctx.beginPath(); ctx.ellipse(c.x + 8, c.y + 12, c.r * 1.4, c.r, 0, 0, 6.283); ctx.fill();
    c.draw(ctx, {});
    ctx.restore();
  }
  // a little card about the bug under the tweezers
  const hb = S.hover && !S.drag ? S.tank.get(S.hover) : null;
  if (hb && S.cursor) {
    const b = hb.bug, lines = [b.name, archetype(b.genes), b.juvenile ? `hatchling · grows in ${growNeed() - (b.growth || 0)} fed day(s)` : b.hunger > 0 ? "hungry" : busyToday(b) ? "resting today" : "fed", recordOf(b)].filter(Boolean);
    ctx.save(); ctx.font = "13px system-ui"; ctx.textAlign = "left";
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16, h = lines.length * 17 + 8, x = S.cursor.sx + 18, y = S.cursor.sy - h - 8;
    ctx.fillStyle = "rgba(20,28,18,0.92)"; ctx.strokeStyle = "rgba(255,214,107,0.6)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill(); ctx.stroke();
    lines.forEach((l, i) => { ctx.fillStyle = i === 0 ? "#ffd66b" : "#cfe3dc"; ctx.font = (i === 0 ? "bold " : "") + "13px system-ui"; ctx.fillText(l, x + 8, y + 18 + i * 17); });
    ctx.restore();
  }
  // the tweezers (holding a pellet, if you took one from the bowl)
  if (S.cursor && S.screen === "tank") {
    const { sx: x, sy: y } = S.cursor;
    ctx.save();
    if (S.drag?.kind === "pellet") { ctx.fillStyle = "#8a5a2a"; ctx.strokeStyle = "#4a2e12"; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(x, y, 7, 5.5, 0.3, 0, 6.283); ctx.fill(); ctx.stroke(); }
    const open = S.drag ? 2 : 6;
    ctx.strokeStyle = "#b8bec6"; ctx.lineWidth = 3; ctx.lineCap = "round";
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x + s * open, y); ctx.lineTo(x + 26 + s * (open + 5), y - 50); ctx.stroke(); }
    ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x - open + 1, y - 3); ctx.lineTo(x + 25 - open - 4, y - 48); ctx.stroke();
    ctx.restore();
  }
}

// Scatter food: a pellet from the bowl just in front of every hungry bug you can afford.
function feedAll() {
  const hungry = save.bugs.filter((b) => b.hunger > 0);
  let n = 0;
  for (const b of hungry) {
    if (save.food < 1) break;
    const c = S.tank.get(b.id); if (!c) continue;
    const h = c.heading(), H0 = c.nodes[0];
    save.food--; n++;
    S.pellets.push({ x: H0.x + Math.cos(h) * c.R * 2, y: H0.y + Math.sin(h) * c.R * 2, a: rnd(0, 3) });
  }
  writeSave(); sfx("click");
  toast(n < hungry.length ? `Dropped ${n} pellets. The bowl's empty.` : `Dropped a pellet in front of each hungry bug.`, 2);
  renderTank();
}

// The grinder: a bug dropped in the hopper waits there until you confirm (or take it back out).
function finishGrind() {
  const b = bugById(S.hopper?.id);
  S.grind = null; S.hopper = null;
  if (!b) return;
  const price = sellPrice(b);
  save.food += price;
  save.bugs = save.bugs.filter((x) => x.id !== b.id);
  save.love = (save.love || []).filter((id) => id !== b.id);
  if (S.focus === b.id) S.focus = null;
  writeSave(); syncTank(); sfx("coin");
  // the pellets tumble out of the spout into the bowl
  const T = tableLayout();
  for (let i = 0; i < Math.min(price, 30); i++) S.flying.push({ t: -i * 0.06, life: 0.55, tx: T.bowl.x + rnd(-40, 40), ty: T.bowl.y + rnd(-8, 6) });
  toast(`<b>${b.name}</b> came out as ${price} pellets.`, 2.5);
  log("ground", b.name, "for", price);
  renderTank();
}

// The love tank: two grown bugs that haven't bred today. Breeding lays an egg that hatches tomorrow, and uses both bugs up for the day.
function breedLove() {
  const pair = (save.love || []).map(bugById).filter(Boolean);
  if (pair.length < 2) return;
  const [a, b] = pair;
  if (a.juvenile || b.juvenile || busyToday(a) || busyToday(b) || save.eggs.length >= eggCap() || save.bugs.length + save.eggs.length >= capacity()) return;
  const egg = breed(a, b, tankBonus("mutate"));
  if (nurture(egg)) egg.mutated.push("nurture");
  egg.hatchDay = save.day + 1;
  save.eggs.push(egg);
  a.busyDay = b.busyDay = save.day;
  writeSave(); sfx("bubble");
  for (let i = 0; i < 8; i++) { const L = loveBox(); S.bubbles.push({ x: rnd(L.x0 + 20, L.x1 - 20), y: rnd(60, S.scene.H - 60), vy: -rnd(15, 35), r: rnd(2, 4), t: 0, life: 1 }); }
  toast(`<b>${a.name}</b> and <b>${b.name}</b> laid an egg${egg.mutated.length ? ". It looks a little different..." : "!"} It hatches tomorrow. They're worn out for today.`, 3.5);
  log("bred", a.name, b.name);
  renderTank();
}

function toggleSel(id) {
  S.focus = S.focus === id ? null : id;
  sfx("click");
  renderTank();
}

function showTank() {
  S.screen = "tank"; S.fight = null;
  ensureStart();
  if (!save.bugs.length && !save.eggs.length) {
    const w = wildBug();
    save.bugs.push(w); writeSave();
    toast(`Your tank was empty, but a stray named <b>${w.name}</b> crawled in through the window.`, 4);
  }
  if (!S.scene) buildScene();
  syncTank();
  renderTank();
}

// The terrarium's controls, along the bottom.
function renderTank() {
  ui.innerHTML = "";
  ui.appendChild(navBar("tank"));
  const bar = el("div", "tankbar");
  const pair = (save.love || []).map(bugById).filter(Boolean);
  const why = pair.length < 2 ? "Put two bugs in the love tank" : pair.some((b) => b.juvenile) ? "Hatchlings are too young" : pair.some(busyToday) ? "They've bred today" : save.eggs.length >= eggCap() ? "The nest is full" : save.bugs.length + save.eggs.length >= capacity() ? "The tank is full" : "";
  bar.appendChild(btn(why || `♥ Breed ${pair[0].name} and ${pair[1].name}`, "small", breedLove, !!why));
  const hungry = save.bugs.filter((b) => b.hunger > 0);
  bar.appendChild(btn(hungry.length ? `Scatter food (${hungry.length})` : "Everyone's fed", "small alt", feedAll, !hungry.length || save.food < 1));
  if (S.hopper && !S.grind) {
    const b = bugById(S.hopper.id);
    if (b) {
      bar.appendChild(btn(`Grind ${b.name} (+${sellPrice(b)} pellets)`, "small red", () => { S.grind = { t: 0 }; sfx("slam", 0.2); renderTank(); }));
      bar.appendChild(btn("Take it back out", "small alt", () => { const c = S.tank.get(S.hopper.id); S.hopper = null; if (c) { const box = inLove(c.bug.id) ? loveBox() : mainBox(); c.moveBy((box.x0 + box.x1) / 2 - c.x, box.y1 / 2 - c.y); } renderTank(); }));
    }
  }
  bar.appendChild(el("span", "muted", `${save.bugs.length}/${capacity()} bugs · ${save.eggs.length}/${eggCap()} eggs · tweezers: move bugs and decorations, take pellets from the bowl, drop a bug in the grinder`));
  bar.appendChild(el("span", "spacer"));
  bar.appendChild(btn(isMuted() ? "Sound off" : "Sound on", "alt small", () => { setMuted(!isMuted()); renderTank(); }));
  bar.appendChild(btn(S.resetArm ? "Really start over?" : "New game", "red small", () => {
    if (!S.resetArm) { S.resetArm = true; renderTank(); setTimeout(() => { if (S.resetArm) { S.resetArm = false; if (S.screen === "tank") renderTank(); } }, 4000); return; }
    S.resetArm = false;
    resetSave(); writeSave();
    S.sel = []; S.focus = null; S.foes = null; S.tank.clear(); S.pellets = []; S.hopper = null;
    showTitle();
    toast("A fresh tank: three new starter bugs and 10 food.");
  }));
  const cl = el("a", "muted link", "Credits"); cl.addEventListener("click", showCredits); bar.appendChild(cl);
  ui.appendChild(bar);
}
function notable(b) {
  const c = D.config, g = b.genes, base = baseGenes(), out = [];
  for (const k of c.numericGenes) if (g[k] !== base[k]) out.push(`${c.geneNames[k]}: ${c.levelNames[k][g[k]]}`);
  for (const s of c.slots) if (g[s] !== base[s]) out.push(T[g[s]].name);
  out.push(...describeParts(g.parts), ...describe(g.morph));
  return out.join(", ") || "nothing special";
}

function showDetail(bug, wild = false) {
  const det = document.getElementById("detail"); if (!det) return;
  const b = bug || bugById(S.focus) || bugById(S.sel[S.sel.length - 1]);
  if (!b) { det.innerHTML = `<div class="muted">Click a bug to see what it's made of.</div>`; return; }
  det.innerHTML = `<h2>${b.name} <span class="muted">${wild ? "wild bug" : `gen ${b.gen}`} · ${archetype(b.genes)}</span></h2>
    <div class="muted">${ancestryText(b.genes)}${isPure(b.genes) ? " · can't compete until bred" : ""}</div>
    ${b.parents?.length ? `<div class="muted">Child of ${b.parents.join(" & ")}</div>` : ""}
    ${!wild && b.fights ? `<div class="muted">${b.wins} wins in ${b.fights} fights</div>` : ""}
    ${statsHTML(b)}`;
}

// ---------------------------------------------------------------- shop
function showShop() {
  const c = D.config;
  if (!save.catcher || save.catcher.day !== save.day) rollCatcher();
  S.screen = "shop"; S.fight = null;
  const m = pageShell("shop");
  m.appendChild(el("h2", "", "Tank gear"));
  m.appendChild(el("div", "muted", "Gear stays in your tank for good and shapes every egg laid after you buy it."));
  const items = el("div", "choices");
  for (const it of D.tankitems) {
    const owned = (save.items || []).includes(it.id);
    const card = el("div", "icard" + (owned ? " owned" : ""));
    card.appendChild(itemIcon(it.draw, 54));
    card.insertAdjacentHTML("beforeend", `<b>${it.name}</b><span>${it.desc}</span>`);
    if (owned) card.appendChild(el("div", "muted", "In your tank"));
    else card.appendChild(btn(`Buy · ${it.cost} food`, "small", () => buyItem(it), save.food < it.cost));
    items.appendChild(card);
  }
  m.appendChild(items);
  // tank upgrades: bigger tank (three sizes), a heat lamp for the eggs, an auto-feeder
  m.appendChild(el("h2", "", "Tank upgrades"));
  const ups = el("div", "choices"), U = upg(), tc = c.tankUpgrades;
  const upCard = (name, desc, cost, owned, buy, icon) => {
    const card = el("div", "icard" + (owned ? " owned" : ""));
    card.appendChild(itemIcon(icon, 54));
    card.insertAdjacentHTML("beforeend", `<b>${name}</b><span>${desc}</span>`);
    if (owned) card.appendChild(el("div", "muted", "Installed"));
    else card.appendChild(btn(`Buy · ${cost} food`, "small", () => { if (save.food < cost) return; save.food -= cost; buy(); writeSave(); sfx("coin"); toast(`${name} installed.`); showShop(); }, save.food < cost));
    ups.appendChild(card);
  };
  upCard(U.tank < tc.length ? `Bigger Tank ${U.tank + 1}/${tc.length}` : "Biggest Tank", `Room for 2 more bugs (now ${capacity()}).`, tc[U.tank], U.tank >= tc.length, () => { U.tank++; }, "tank");
  upCard("Heat Lamp", "Keeps the hatchlings warm: they grow up a day sooner.", c.lampCost, U.lamp, () => { U.lamp = true; }, "lamp");
  upCard("Auto-Feeder", "Feeds every hungry bug at the end of the day, while your food lasts.", c.feederCost, U.feeder, () => { U.feeder = true; }, "feeder");
  m.appendChild(ups);
  m.appendChild(el("h2", "", "The Bug Catcher"));
  m.appendChild(el("div", "muted", "Three bugs caught today. A new lot tomorrow."));
  const bugs = el("div", "choices");
  const room = save.bugs.length < capacity();
  for (const b of save.catcher.bugs) {
    const card = el("div", "fcard");
    card.appendChild(portrait(b, 130));
    // just a picture, a name and the species (or mix): judge it by its looks
    card.insertAdjacentHTML("beforeend", `<b>${b.name}</b><div class="muted">${archetype(b.genes)}</div>`);
    if (b.sold) card.appendChild(el("div", "muted", "Sold"));
    else card.appendChild(btn(`Buy · ${b.price} food`, "small", () => buyBug(b), save.food < b.price || !room));
    bugs.appendChild(card);
  }
  m.appendChild(bugs);
  if (!room) m.appendChild(el("div", "muted", "Your tank is full. Turn a bug into food to make room."));
}

function buyItem(it) {
  if (save.food < it.cost || (save.items || []).includes(it.id)) return;
  save.food -= it.cost;
  (save.items ||= []).push(it.id);
  writeSave(); sfx("coin");
  toast(`The ${it.name} is in your tank.`);
  log("bought", it.id);
  showShop();
}

function buyBug(b) {
  if (save.food < b.price || b.sold || save.bugs.length >= capacity()) return;
  save.food -= b.price;
  b.sold = true;
  const bug = JSON.parse(JSON.stringify(b));
  delete bug.price; delete bug.sold;
  save.bugs.push(bug);
  writeSave(); sfx("win");
  toast(`<b>${bug.name}</b> joins your tank.`);
  log("bought bug", bug.name, notable(bug));
  syncTank();
  showShop();
}

// Little pictures of the decorations, for the shop and the tank.
function drawItem(c2, kind, x, y, s, t = 0) {
  c2.save(); c2.translate(x, y);
  if (kind === "tank") {
    c2.strokeStyle = "rgba(200,235,255,0.9)"; c2.lineWidth = 2.5; c2.fillStyle = "rgba(150,200,230,0.25)";
    c2.beginPath(); c2.roundRect(-s * 0.9, -s * 0.6, s * 1.8, s * 1.2, s * 0.15); c2.fill(); c2.stroke();
    c2.fillStyle = "#c9b28a"; c2.fillRect(-s * 0.85, s * 0.25, s * 1.7, s * 0.3);
    c2.fillStyle = "#ffd66b"; c2.font = `bold ${s * 0.7}px system-ui`; c2.textAlign = "center"; c2.fillText("+", s * 0.55, -s * 0.1);
  } else if (kind === "feeder") {
    c2.fillStyle = "#8a8f96"; c2.beginPath(); c2.moveTo(-s * 0.5, -s * 0.7); c2.lineTo(s * 0.5, -s * 0.7); c2.lineTo(s * 0.2, s * 0.1); c2.lineTo(-s * 0.2, s * 0.1); c2.closePath(); c2.fill();
    c2.fillStyle = "#5e636a"; c2.fillRect(-s * 0.12, s * 0.1, s * 0.24, s * 0.25);
    c2.fillStyle = "#8a6a3a"; for (let i = 0; i < 5; i++) { c2.beginPath(); c2.ellipse(-s * 0.4 + i * s * 0.2, s * 0.55 + (i % 2) * s * 0.06, s * 0.1, s * 0.05, i, 0, 6.283); c2.fill(); }
  } else if (kind === "nest") {
    c2.strokeStyle = "#8a6a3a"; c2.lineWidth = 2.5;
    for (let i = 0; i < 14; i++) { const a = i * 0.9; c2.beginPath(); c2.ellipse(0, 0, s * (0.75 + (i % 3) * 0.08), s * (0.45 + (i % 2) * 0.06), a * 0.15, a, a + 2.2); c2.stroke(); }
    c2.fillStyle = "#4a3820"; c2.beginPath(); c2.ellipse(0, 0, s * 0.5, s * 0.28, 0, 0, 6.283); c2.fill();
    for (const dx of [-0.18, 0.18]) { c2.fillStyle = "#f3ead2"; c2.beginPath(); c2.ellipse(dx * s, -s * 0.04, s * 0.14, s * 0.18, 0, 0, 6.283); c2.fill(); }
  } else if (kind === "grass") {
    c2.lineCap = "round";
    for (let i = 0; i < 9; i++) {
      const bx = (i - 4) * s * 0.16, sway = Math.sin(t * 1.6 + i) * s * 0.12, h = s * (0.9 + (i % 3) * 0.3);
      c2.strokeStyle = `hsl(${95 + i * 5},50%,${34 + (i % 3) * 7}%)`; c2.lineWidth = 3;
      c2.beginPath(); c2.moveTo(bx, s * 0.5); c2.quadraticCurveTo(bx + sway * 0.5, s * 0.5 - h * 0.5, bx + sway, s * 0.5 - h); c2.stroke();
    }
  } else if (kind === "litter") {
    for (let i = 0; i < 7; i++) {
      c2.save(); c2.rotate(i * 0.9); c2.translate(s * 0.28 * Math.cos(i * 2.3), s * 0.2 * Math.sin(i * 1.7));
      c2.fillStyle = `hsl(${20 + i * 7},${50 + i * 3}%,${32 + (i % 3) * 7}%)`;
      c2.beginPath(); c2.ellipse(0, 0, s * 0.42, s * 0.2, 0, 0, 6.283); c2.fill();
      c2.strokeStyle = "rgba(40,20,5,.5)"; c2.lineWidth = 1; c2.beginPath(); c2.moveTo(-s * 0.4, 0); c2.lineTo(s * 0.4, 0); c2.stroke();
      c2.restore();
    }
  } else if (kind === "antlers") {
    c2.strokeStyle = "#e6dcc2"; c2.lineCap = "round";
    for (const [r, x] of [[-0.4, -0.25], [0.5, 0.2]]) {
      c2.save(); c2.translate(x * s, s * 0.2); c2.rotate(r);
      c2.lineWidth = 4; c2.beginPath(); c2.moveTo(0, s * 0.3); c2.quadraticCurveTo(-s * 0.1, -s * 0.2, s * 0.05, -s * 0.7); c2.stroke();
      c2.lineWidth = 3; for (const k of [0.1, -0.25]) { c2.beginPath(); c2.moveTo(-s * 0.04, k * s); c2.lineTo(s * 0.3, (k - 0.25) * s); c2.stroke(); }
      c2.restore();
    }
  } else if (kind === "thorns") {
    c2.fillStyle = "#3f5a2a"; c2.beginPath(); c2.arc(0, 0, s * 0.62, 0, 6.283); c2.fill();
    c2.fillStyle = "#e8e0c8";
    for (let i = 0; i < 12; i++) { const a = i * 0.524; c2.beginPath(); c2.moveTo(Math.cos(a - 0.12) * s * 0.55, Math.sin(a - 0.12) * s * 0.55); c2.lineTo(Math.cos(a) * s * 0.95, Math.sin(a) * s * 0.95); c2.lineTo(Math.cos(a + 0.12) * s * 0.55, Math.sin(a + 0.12) * s * 0.55); c2.fill(); }
    c2.fillStyle = "#5a7a38"; for (let i = 0; i < 5; i++) { c2.beginPath(); c2.arc(Math.cos(i * 1.3) * s * 0.3, Math.sin(i * 1.3) * s * 0.3, s * 0.18, 0, 6.283); c2.fill(); }
  } else if (kind === "moss") {
    for (let i = 0; i < 9; i++) { c2.fillStyle = `hsl(${100 + i * 4},45%,${28 + (i % 3) * 6}%)`; c2.beginPath(); c2.arc(Math.cos(i * 2.4) * s * 0.55, Math.sin(i * 1.7) * s * 0.35, s * 0.32, 0, 6.283); c2.fill(); }
  } else if (kind === "dew") {
    c2.fillStyle = "#9a8f7c"; c2.beginPath(); c2.ellipse(0, 0, s * 0.8, s * 0.55, 0, 0, 6.283); c2.fill();
    c2.fillStyle = "rgba(120,190,240,0.85)"; c2.beginPath(); c2.ellipse(0, 0, s * 0.6, s * 0.38, 0, 0, 6.283); c2.fill();
    c2.fillStyle = "rgba(255,255,255,0.6)"; c2.beginPath(); c2.ellipse(-s * 0.2, -s * 0.12, s * 0.15, s * 0.06, -0.4, 0, 6.283); c2.fill();
  } else if (kind === "log") {
    c2.rotate(-0.3);
    c2.fillStyle = "#7a5230"; c2.beginPath(); c2.roundRect(-s, -s * 0.32, s * 2, s * 0.64, s * 0.3); c2.fill();
    c2.strokeStyle = "rgba(50,30,15,0.6)"; c2.lineWidth = 2; for (let i = -1; i <= 1; i++) { c2.beginPath(); c2.moveTo(-s * 0.8, i * s * 0.14); c2.lineTo(s * 0.8, i * s * 0.14); c2.stroke(); }
    c2.fillStyle = "#b88a58"; c2.beginPath(); c2.ellipse(s, 0, s * 0.18, s * 0.32, 0, 0, 6.283); c2.fill();
    c2.fillStyle = "#c9b28a"; c2.beginPath(); c2.arc(-s * 0.4, -s * 0.3, s * 0.12, Math.PI, 0); c2.fill();
  } else if (kind === "flowers") {
    for (let k = 0; k < 4; k++) {
      const fx = Math.cos(k * 1.9) * s * 0.5, fy = Math.sin(k * 2.6) * s * 0.4, hue = [330, 50, 280, 10][k];
      c2.fillStyle = `hsl(${hue},75%,70%)`;
      for (let i = 0; i < 5; i++) { const a = i * 1.257 + t * 0.3; c2.beginPath(); c2.arc(fx + Math.cos(a) * s * 0.17, fy + Math.sin(a) * s * 0.17, s * 0.13, 0, 6.283); c2.fill(); }
      c2.fillStyle = "#f6d64a"; c2.beginPath(); c2.arc(fx, fy, s * 0.09, 0, 6.283); c2.fill();
    }
  } else if (kind === "shroom") {
    const glow = 0.5 + 0.3 * Math.sin(t * 2);
    const gr = c2.createRadialGradient(0, 0, 0, 0, 0, s * 1.2); gr.addColorStop(0, `rgba(150,255,220,${0.35 * glow})`); gr.addColorStop(1, "rgba(150,255,220,0)");
    c2.fillStyle = gr; c2.beginPath(); c2.arc(0, 0, s * 1.2, 0, 6.283); c2.fill();
    for (const [dx, dy, rr] of [[-0.3, 0.1, 0.45], [0.35, -0.15, 0.35], [0.1, 0.4, 0.28]]) {
      c2.fillStyle = "#7ce8c4"; c2.beginPath(); c2.arc(dx * s, dy * s, rr * s, 0, 6.283); c2.fill();
      c2.fillStyle = "rgba(255,255,255,0.6)"; for (let i = 0; i < 3; i++) { c2.beginPath(); c2.arc((dx + Math.cos(i * 2.1) * rr * 0.5) * s, (dy + Math.sin(i * 2.1) * rr * 0.5) * s, s * 0.05, 0, 6.283); c2.fill(); }
    }
  } else if (kind === "crystal") {
    const glow = 0.5 + 0.4 * Math.sin(t * 3);
    const gr = c2.createRadialGradient(0, 0, 0, 0, 0, s * 1.3); gr.addColorStop(0, `rgba(200,140,255,${0.4 * glow})`); gr.addColorStop(1, "rgba(200,140,255,0)");
    c2.fillStyle = gr; c2.beginPath(); c2.arc(0, 0, s * 1.3, 0, 6.283); c2.fill();
    for (const [dx, h, w, a] of [[0, 1.0, 0.32, 0], [-0.35, 0.7, 0.25, -0.4], [0.35, 0.6, 0.22, 0.5]]) {
      c2.save(); c2.translate(dx * s, s * 0.3); c2.rotate(a);
      c2.fillStyle = "rgba(190,150,255,0.9)"; c2.strokeStyle = "rgba(255,255,255,0.8)"; c2.lineWidth = 1;
      c2.beginPath(); c2.moveTo(0, -h * s); c2.lineTo(w * s, -h * s * 0.6); c2.lineTo(w * s * 0.8, 0); c2.lineTo(-w * s * 0.8, 0); c2.lineTo(-w * s, -h * s * 0.6); c2.closePath(); c2.fill(); c2.stroke();
      c2.restore();
    }
  } else if (kind === "lamp") {
    const gr = c2.createRadialGradient(0, 0, 0, 0, 0, s * 1.4); gr.addColorStop(0, "rgba(255,190,90,0.55)"); gr.addColorStop(1, "rgba(255,190,90,0)");
    c2.fillStyle = gr; c2.beginPath(); c2.arc(0, 0, s * 1.4, 0, 6.283); c2.fill();
    c2.fillStyle = "#3a3a40"; c2.beginPath(); c2.arc(0, 0, s * 0.45, 0, 6.283); c2.fill();
    c2.fillStyle = "#ffd88a"; c2.beginPath(); c2.arc(0, 0, s * 0.28, 0, 6.283); c2.fill();
  }
  c2.restore();
}
function itemIcon(kind, px) {
  const cvs = document.createElement("canvas");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cvs.width = cvs.height = px * dpr; cvs.style.width = cvs.style.height = px + "px";
  const c2 = cvs.getContext("2d"); c2.scale(dpr, dpr);
  drawItem(c2, kind, px / 2, px / 2, px * 0.32, 0.5);
  return cvs;
}

function doRelease() {
  if (!S.focus) return;
  if (S.releaseArm !== S.focus) { S.releaseArm = S.focus; renderTank(); return; }
  const b = bugById(S.focus);
  save.bugs = save.bugs.filter((x) => x.id !== S.focus);
  S.sel = S.sel.filter((id) => id !== S.focus);
  S.focus = null; S.releaseArm = null;
  writeSave(); syncTank();
  toast(`${b?.name ?? "The bug"} wandered off out the window.`);
  renderTank();
}

function showCredits() {
  const o = el("div", "overlay"), m = el("div", "modal");
  m.innerHTML = `<h2>Credits</h2><div class="credits">
    <p>Bugs, arenas and sound effects are drawn and made in code for Brood Brawl.</p></div>`;
  m.appendChild(btn("Close", "", () => o.remove()));
  o.appendChild(m);
  o.addEventListener("click", (e) => { if (e.target === o) o.remove(); });
  ui.appendChild(o);
}

// ---------------------------------------------------------------- the arena: pro brackets
// Pros live in three brackets (Local, Regional, Nationals). Their bugs are bred in the background
// by running arena generations, so they're far more refined than the bugs in your tank.
// You can bet on pro matches, buy a pro winner, or enter one of your own bugs blind (no betting on it).
const quality = (b) => { const c = D.config, g = b.genes, base = baseGenes(); let n = 0; for (const k of c.numericGenes) n += (g[k] || 1) - (base[k] || 1); for (const s of c.slots) if (g[s] !== base[s]) n++; return n + describeParts(g.parts).length + describe(g.morph).length * 0.5; };
// what a bug fetches: its traits, plus 2 food for every win on its record (proven winners sell high)
const sellPrice = (b) => Math.max(1, Math.round(D.config.sellBase + quality(b) * D.config.sellPerQuality * 0.6 + (b.wins || 0) * 2)) * (b.juvenile ? 0.5 : 1) | 0 || 1;
const isFFA = () => save.mode === "ffa";
const arenaSize = (n) => (n <= 2 ? [D.config.arenaW, D.config.arenaH] : n <= 4 ? [D.config.ffaArena, D.config.ffaArena] : [Math.round(125 * Math.sqrt(n)), Math.round(125 * Math.sqrt(n))]);
const bracketCfg = (id) => D.config.brackets.find((b) => b.id === id) || D.config.brackets[0];
const proPrice = (bug, bid) => Math.round(bracketCfg(bid).buy + quality(bug) * 2);

// A winning bet pays its odds rounded up, and always at least one more than the bet: no bet can only break even.
const payout = (bet, odds) => Math.max(bet + 1, Math.ceil(bet * odds));
const PLACE_PAYS = [2, 4, 8, 16, 24, 32];
const PLACE_NAMES = ["1st", "2nd", "3rd", "4th", "5th", "6th"];
// Long shots need a bigger stake: 8x needs at least 2 food, 16x and 24x at least 3, 32x at least 4.
const minBet = (odds) => (odds > 5 ? 1 + Math.floor(Math.log2(odds / 4)) : 1);
const oddsHTML = (o) => `<div class="muted">picked ${PLACE_NAMES[Math.max(0, PLACE_PAYS.indexOf(o))]}</div><div class="odds">pays <b>${o}×</b>${minBet(o) > 1 ? ` <span class="muted">· bet ${minBet(o)}+</span>` : ""}</div>`;
// Is the current bet allowed on this pick?
const betOk = (bet, odds, side) => !bet || (side != null && bet >= minBet(odds[side]));
// Each bug's chance to win, from a quick batch of unseen fights; payouts follow.
// A sumo ring: open sand, no stones.
function sumoMap() { const m = genArena(Math.floor(Math.random() * 1e9), 230, 230); m.obs = []; return m; }
// A race track: long and low, a few stones; in lanes, a stone or two in each lane.
function raceMap(n, lanes, pull = false) {
  const W = pull ? 460 : 640, H = Math.max(200, n * 96), m = genArena(Math.floor(Math.random() * 1e9), W, H);
  m.obs = [];
  const stone = (x, y, r) => m.obs.push({ x, y, r, pts: Array.from({ length: 10 }, () => rnd(0.82, 1.08)), rot: rnd(0, 6.28), kind: Math.random() < 0.3 ? "twig" : "pebble" });
  if (pull) return m;
  // stones to get around: a few in every lane (never quite blocking it), or a scatter across the open track
  if (lanes) for (let i = 0; i < n; i++) { const lh = H / n; for (let k = rint(2, 4); k > 0; k--) stone(rnd(130, W - 150), (i + 0.5) * lh + rnd(-0.25, 0.25) * lh, rnd(7, 12)); }
  else for (let k = rint(8, 12); k > 0; k--) stone(rnd(120, W - 150), rnd(20, H - 20), rnd(8, 14));
  return m;
}
// The ground for any event: o = { sumo } or { race: "open" | "lanes" }, else a fight arena.
function eventMap(o, n) {
  if (o.sumo) return sumoMap();
  if (o.hunt) return genArena(Math.floor(Math.random() * 1e9), 270, 270);
  if (o.stomp) return genArena(Math.floor(Math.random() * 1e9), 250, 250);
  if (o.race) return raceMap(n, o.race !== "open", o.race === "pull");
  const [W, H] = arenaSize(n);
  return genArena(Math.floor(Math.random() * 1e9), W, H);
}
function estimateOdds(bugs, ev = {}) {
  // The bookie runs ONE practice match and calls the finishing order: its pick for 1st pays 2x, 2nd 4x, 3rd 8x,
  // 4th 16x (then 24x, 32x for big fields). One run gives a real hint but often gets it wrong, which is the point.
  const n = bugs.length;
  const f = new Fight(eventMap(ev, n), bugs, { quiet: true, sumo: !!ev.sumo, race: ev.race || null, hunt: !!ev.hunt, prey: ev.hunt ? crickets() : null });
  while (!f.over) f.step(1 / 120);  // the same step the physics uses, or bugs would move in slow motion against the clock
  let order;
  if (f.race) {
    // races and pulls: whoever crossed first, then whoever got furthest
    const far = (i) => (f.pull ? f.sides[i].bodies[0].sled.x : f.sides[i].bodies[0].nodes[0].x);
    order = bugs.map((b, i) => i).sort((x, y) => { const fx = f.finishOrder.indexOf(x), fy = f.finishOrder.indexOf(y); if (fx >= 0 || fy >= 0) return (fx < 0 ? 99 : fx) - (fy < 0 ? 99 : fy); return far(y) - far(x); });
  } else order = f.ranking();
  const out = [];
  order.forEach((bi, rank) => (out[bi] = PLACE_PAYS[Math.min(rank, PLACE_PAYS.length - 1)]));
  return out;
}
// ---- breeding the pros in a background worker
function ensureBrackets() {
  save.brackets ||= {};
  for (const bc of D.config.brackets) {
    let br = save.brackets[bc.id];
    if (!br || !br.bugs || br.bugs.length < 4) {
      br = save.brackets[bc.id] = { bugs: Array.from({ length: 16 }, () => randomHybrid({ wild: true })), day: -999, evolved: false };
    }
    if ((save.day - br.day >= D.config.bracketRefreshDays || !br.evolved) && !S.evoBusy?.[bc.id]) queueEvolve(bc.id);
  }
  writeSave();
}
function queueEvolve(bid) {
  (S.evoBusy ||= {})[bid] = true;
  (S.evoQueue ||= []).push(bid);
  pumpEvolve();
}
function pumpEvolve() {
  if (S.evoRunning || !S.evoQueue?.length) return;
  if (!S.worker) {
    try {
      S.worker = new Worker(new URL("./evolver.js", import.meta.url), { type: "module" });
      S.worker.onmessage = (e) => {
        const m = e.data;
        if (m.progress) { S.evoProgress = m.progress; if (S.screen === "arena") updateEvoNote(); }
        if (m.done) {
          const br = save.brackets[m.done.bracket];
          br.bugs = m.done.bugs; br.day = save.day; br.evolved = true;
          delete (save.cards || {})[m.done.bracket];
          S.evoBusy[m.done.bracket] = false; S.evoRunning = false; S.evoProgress = null;
          writeSave(); log("bracket bred", m.done.bracket);
          if (S.screen === "arena" && S.arenaTab === m.done.bracket && !S.fight) showArena();
          pumpEvolve();
        }
        if (m.error) { console.warn("evolver:", m.error); S.evoRunning = false; S.evoQueue = []; }
      };
    } catch (err) { console.warn("no worker", err); S.evoQueue = []; return; }
  }
  const bid = S.evoQueue.shift();
  S.evoRunning = true;
  const br = save.brackets[bid];
  S.worker.postMessage({ bracket: bid, gens: bracketCfg(bid).gens, seed: br.evolved ? br.bugs : [] });
}
function updateEvoNote() {
  const n = document.getElementById("evonote");
  if (n) n.textContent = S.evoProgress ? `Breeding new ${bracketCfg(S.evoProgress.bracket).name} pros: generation ${S.evoProgress.gen} of ${S.evoProgress.gens}...` : "";
}

// Today's pro match in a bracket: two or four of its bugs, with odds.
function proCard(bid) {
  save.cards ||= {};
  const n = isFFA() ? 4 : 2;
  let card = save.cards[bid];
  const pool = save.brackets[bid].bugs;
  if (!card || card.v !== 2 || card.ids.length !== n || card.ids.some((id) => !pool.find((b) => b.id === id))) {
    const picks = pool.slice().sort(() => Math.random() - 0.5).slice(0, n);
    card = save.cards[bid] = { v: 2, ids: picks.map((b) => b.id), odds: estimateOdds(picks) };
    writeSave();
  }
  return { bugs: card.ids.map((id) => pool.find((b) => b.id === id)), odds: card.odds };
}

function sellBug() {
  const b = bugById(S.focus);
  if (!b || save.bugs.length <= 1) return;
  if (S.sellArm !== b.id) { S.sellArm = b.id; renderTank(); return; }
  S.sellArm = null;
  const price = sellPrice(b);
  save.food += price;
  save.bugs = save.bugs.filter((x) => x.id !== b.id);
  S.sel = []; S.focus = null;
  writeSave(); syncTank(); sfx("coin");
  toast(`<b>${b.name}</b> was turned into ${price} food.`, 3);
  log("sold", b.name, "for", price);
  renderTank();
}

function showArena() {
  const c = D.config;
  ensureBrackets();
  S.screen = "arena";
  S.arenaTab ||= "local";
  const bid = S.arenaTab, bc = bracketCfg(bid);
  const main = pageShell("arena");
  // which event: fights (with the pro brackets) or sumo
  S.event ||= "fight";
  const ev = el("div", "row");
  ev.appendChild(btn("Fights", "" + (S.event === "fight" ? "" : " alt"), () => { S.event = "fight"; showArena(); }));
  ev.appendChild(btn("Sumo", "" + (S.event === "sumo" ? "" : " alt"), () => { S.event = "sumo"; showArena(); }));
  ev.appendChild(btn("Races", "" + (S.event === "race" ? "" : " alt"), () => { S.event = "race"; showArena(); }));
  ev.appendChild(btn("Pulling", "" + (S.event === "pull" ? "" : " alt"), () => { S.event = "pull"; showArena(); }));
  ev.appendChild(btn("Hunting", "" + (S.event === "hunt" ? "" : " alt"), () => { S.event = "hunt"; showArena(); }));
  ev.appendChild(btn("Stompathon", "" + (S.event === "stomp" ? "" : " alt"), () => { S.event = "stomp"; showArena(); }));
  main.appendChild(ev);
  if (S.event === "sumo") { sumoPage(main); return; }
  if (S.event === "race") { racePage(main, "race"); return; }
  if (S.event === "pull") { racePage(main, "pull"); return; }
  if (S.event === "hunt") { racePage(main, "hunt"); return; }
  if (S.event === "stomp") { stompPage(main); return; }
  seasonPage(main);
}

// ---------------------------------------------------------------- seasons
// Fights follow a season, like watching a league: a 16-bug bracket of local pros plays one match a day. Bet on each
// day's match, or back any bug still standing to win the season. From the second season, last season's champion
// goes to the Regionals: an 8-bug bracket against champions of other (simulated) tournaments, a match a day, no picks.
const ROUND_NAME = (n) => (n === 1 ? "Final" : n === 2 ? "Semifinals" : n === 4 ? "Quarterfinals" : `Round of ${n * 2}`);
function makeBracket(bugs) {
  const fresh = bugs.map((b) => { const c = JSON.parse(JSON.stringify(b)); c.legs = c.genes.morph.legs.map(() => true); c.armor = c.genes.parts.segs.map((x) => x.feat === "armor"); return c; });
  return { bugs: fresh, rounds: [Array.from({ length: fresh.length / 2 }, (_, i) => ({ a: 2 * i, b: 2 * i + 1, w: null }))], champ: null, futures: [] };
}
// the next match still to play (building the next round when one finishes); null once there's a champion
function nextMatch(br) {
  for (;;) {
    const r = br.rounds[br.rounds.length - 1], m = r.find((x) => x.w == null);
    if (m) return m;
    if (r.length === 1) { br.champ = r[0].w; return null; }
    br.rounds.push(Array.from({ length: r.length / 2 }, (_, i) => ({ a: r[2 * i].w, b: r[2 * i + 1].w, w: null })));
  }
}
const winsOf = (br, i) => br.rounds.reduce((n, r) => n + r.filter((m) => m.w === i).length, 0);
const roundsTotal = (br) => Math.log2(br.bugs.length);
const futuresPays = (br, i) => 2 ** (roundsTotal(br) - winsOf(br, i));
const shuffled = (a) => a.slice().sort(() => Math.random() - 0.5);
function ensureSeason() {
  ensureBrackets();
  const se = save.season;
  if (!se || (se.local.champ != null && se.endDay != null && save.day > se.endDay)) startSeason();
}
function startSeason() {
  const prev = save.season, n = prev ? prev.n + 1 : 1;
  const fill = (arr, k) => { const out = shuffled(arr).slice(0, k); while (out.length < k) out.push(randomHybrid({ wild: true })); return out; };
  const local = makeBracket(fill(save.brackets.local.bugs, 16));
  let regional = null;
  if (prev && prev.local.champ != null) regional = makeBracket([prev.local.bugs[prev.local.champ], ...fill(save.brackets.regional.bugs, 7)]);
  save.season = { n, local, regional, watched: {}, endDay: null };
  writeSave();
  if (n > 1) toast(`Season ${n} begins! ${regional ? `Last season's champion, <b>${regional.bugs[0].name}</b>, goes on to the Regionals.` : ""}`, 4);
}

// one bracket's match card: the two bugs, the picks (local only), a bet, and Watch
function matchBox(which) {
  const se = save.season, br = se[which], local = which === "local";
  const box = el("div", "box");
  const m = nextMatch(br);
  if (!m) {
    const ch = br.bugs[br.champ];
    box.appendChild(el("h2", "", `${local ? "Season" : "Regionals"} champion: ${ch.name}`));
    box.appendChild(portrait(ch, 120));
    box.appendChild(el("div", "muted", local ? "A new season starts tomorrow." : "The Regionals are over for this season."));
    return box;
  }
  const size = br.rounds[br.rounds.length - 1].length;
  box.appendChild(el("h2", "", `${local ? `Season ${se.n}` : `Season ${se.n} Regionals`} · ${ROUND_NAME(size)}`));
  if (local && !m.odds) { m.odds = estimateOdds([br.bugs[m.a], br.bugs[m.b]]); writeSave(); }
  const odds = local ? m.odds : [2, 2];
  const sideKey = local ? "side" : "rside";
  const row = el("div", "choices");
  [m.a, m.b].forEach((bi, k) => {
    const bug = br.bugs[bi];
    const cd = el("div", "fcard pickable slim" + (S[sideKey] === k ? " chosen" : ""));
    cd.style.borderColor = TEAM_COLORS[k];
    cd.appendChild(portrait(bug, 150));
    cd.insertAdjacentHTML("beforeend", `<b style="font-size:16px">${bug.name}</b>${local ? oddsHTML(odds[k]) : `<div class="odds">pays <b>2×</b></div>`}<div class="muted">${winsOf(br, bi)} win${winsOf(br, bi) === 1 ? "" : "s"} this season</div>`);
    cd.addEventListener("click", () => { S[sideKey] = k; sfx("click"); showArena(); });
    row.appendChild(cd);
  });
  box.appendChild(row);
  const bet = Math.min(S.bet || 0, save.food), side = S[sideKey], watched = se.watched[which] === save.day;
  box.appendChild(el("div", "muted", bet && side != null ? `${bet} food on <b>${br.bugs[side ? m.b : m.a].name}</b> pays ${payout(bet, odds[side])} food if it wins.` : bet ? "Click a bug to bet on it." : "No bet: you'll just watch."));
  box.appendChild(btn(watched ? "You've watched today's match. End the day for the next one." : bet && side == null ? "Pick a bug first" : !betOk(bet, odds, side) ? `Bet at least ${minBet(odds[side])} food on that long shot` : "Watch the match", "big", () => {
    se.watched[which] = save.day;
    startFight({ kind: "season", which, match: m, bugs: [br.bugs[m.a], br.bugs[m.b]].map((b) => JSON.parse(JSON.stringify(b))), side: bet ? side : null, bet, odds, bid: local ? "local" : "regional" });
  }, watched || (!!bet && side == null) || !betOk(bet, odds, side)));
  return box;
}

function seasonPage(main) {
  const c = D.config;
  ensureSeason();
  const se = save.season, br = se.local;
  if (S.bet === undefined || S.bet > save.food) S.bet = 0;
  // the bet slider, shared by every bet on this page
  const betRow = el("div", "row betrow");
  betRow.appendChild(el("span", "", "<b>Bet:</b>"));
  const slider = el("input"); slider.type = "range"; slider.min = 0; slider.max = save.food; slider.value = S.bet; slider.style.width = "260px";
  const amt = el("b", "food", `${S.bet} food`);
  slider.addEventListener("input", () => { S.bet = Number(slider.value); amt.textContent = `${S.bet} food`; });
  slider.addEventListener("change", () => showArena());
  betRow.appendChild(slider); betRow.appendChild(amt);
  main.appendChild(betRow);
  main.appendChild(matchBox("local"));
  if (se.regional) main.appendChild(matchBox("regional"));
  // the bracket so far, and season bets
  const bx = el("div", "box");
  bx.appendChild(el("h2", "", `Season ${se.n} bracket`));
  const alive = new Set(br.bugs.map((b, i) => i).filter((i) => br.rounds.every((r) => !r.some((m) => (m.a === i || m.b === i) && m.w != null && m.w !== i))));
  br.rounds.forEach((r) => {
    bx.appendChild(el("div", "muted", `<b>${ROUND_NAME(r.length)}:</b> ` + r.map((m) => [m.a, m.b].map((i) => (m.w === i ? `<b style="color:#ffd66b">${br.bugs[i].name}</b>` : m.w != null ? `<s>${br.bugs[i].name}</s>` : br.bugs[i].name)).join(" vs ")).join(" · ")));
  });
  if (br.champ == null) {
    bx.appendChild(el("div", "", `<b>Back a bug to win the season.</b> <span class="muted">Pays more the earlier you call it. Uses the bet amount above.</span>`));
    const fr = el("div", "row");
    for (const i of alive) {
      const bug = br.bugs[i], cd = el("div", "bcard");
      cd.appendChild(portrait(bug, 50));
      cd.insertAdjacentHTML("beforeend", `<div class="nm">${bug.name}</div><div class="odds" style="font-size:12px">pays ${futuresPays(br, i)}×</div>`);
      cd.addEventListener("click", () => {
        const bet = Math.min(S.bet || 0, save.food);
        if (!bet) { toast("Set a bet amount first."); return; }
        save.food -= bet; br.futures.push({ i, amt: bet, pays: futuresPays(br, i) }); writeSave(); sfx("coin");
        toast(`${bet} food on <b>${bug.name}</b> to win the season, at ${futuresPays(br, i)}×.`); showArena();
      });
      fr.appendChild(cd);
    }
    bx.appendChild(fr);
  }
  if (br.futures.length) bx.appendChild(el("div", "muted", "Your season bets: " + br.futures.map((f) => `${f.amt} on ${br.bugs[f.i].name} (${f.pays}×)`).join(", ")));
  main.appendChild(bx);
  // entering your own bug against a random local pro
  const bc = bracketCfg("local");
  const ent = el("div", "box"); ent.id = "entry";
  ent.appendChild(el("h2", "", `Enter your own bug · ${bc.entry ? bc.entry + " food" : "free"}`));
  ent.appendChild(el("div", "muted", `Your bug faces a random local pro you won't see until the fight starts. A win pays ${bc.prize} food. You can't bet on your own bug's fight. If it pops, it's gone.`));
  const pickRow = el("div", "row");
  const eligible = save.bugs.filter((b) => !isPure(b.genes) && !b.juvenile && !busyToday(b));
  if (!S.entry || !eligible.find((b) => b.id === S.entry)) S.entry = eligible[0]?.id;
  for (const b of save.bugs) {
    const no = isPure(b.genes) || b.juvenile || busyToday(b);
    const cd = el("div", "bcard" + (S.entry === b.id ? " sel" : "") + (no ? " egg" : ""));
    cd.appendChild(portrait(b, 44, hurtOf(b)));
    cd.insertAdjacentHTML("beforeend", `<div class="nm">${b.name}</div>${no ? `<div class="muted">${b.juvenile ? "hatchling" : busyToday(b) ? "resting" : "purebred"}</div>` : ""}`);
    if (!no) cd.addEventListener("click", () => { S.entry = b.id; sfx("click"); showArena(); });
    pickRow.appendChild(cd);
  }
  ent.appendChild(pickRow);
  if (!eligible.length) ent.appendChild(el("div", "muted", "Purebreds can't compete. Breed a hybrid in the love tank first."));
  const me = bugById(S.entry);
  ent.appendChild(btn(me ? `Send in ${me.name}` : "No bugs to send", "", () => {
    me.busyDay = save.day;
    const pool = save.brackets.local.bugs;
    const opp = JSON.parse(JSON.stringify(pool[rint(0, pool.length - 1)]));
    save.food -= bc.entry;
    startFight({ kind: "entry", bid: "local", bugs: [me, opp] });
  }, !me || save.food < bc.entry));
  main.appendChild(ent);
  main.appendChild(studBox("local"));
  const note = el("div", "muted", ""); note.id = "evonote"; main.appendChild(note);
  updateEvoNote();
}
// Stud service: pay a pro's owner to breed it with one of your bugs. You get the egg; the pro goes home.
// Pros are shown as pictures only, like at the betting window: judge them by their looks.
function studBox(bid) {
  const bc = bracketCfg(bid), fee = D.config.studFees[bid], pool = save.brackets[bid].bugs;
  const box = el("div", "box");
  box.appendChild(el("h2", "", `Stud service · ${bc.name} pros · ${fee} food`));
  box.appendChild(el("div", "muted", "Pick a pro and one of your grown bugs. You take home an egg with both of their genes. It needs a free spot in your nest."));
  const studs = pool.slice(0, 4);
  if (!S.stud || !studs.find((b) => b.id === S.stud)) S.stud = studs[0]?.id;
  const row = el("div", "row");
  for (const b of studs) {
    const cd = el("div", "bcard" + (S.stud === b.id ? " sel" : ""));
    cd.appendChild(portrait(b, 70));
    cd.insertAdjacentHTML("beforeend", `<div class="nm">${b.name}</div>`);
    cd.addEventListener("click", () => { S.stud = b.id; sfx("click"); showArena(); });
    row.appendChild(cd);
  }
  box.appendChild(row);
  const mates = save.bugs.filter((b) => !b.juvenile && !busyToday(b));
  if (!S.studMate || !mates.find((b) => b.id === S.studMate)) S.studMate = mates[0]?.id;
  const mr = el("div", "row");
  mr.appendChild(el("span", "muted", "Your bug:"));
  for (const b of mates) {
    const cd = el("div", "bcard" + (S.studMate === b.id ? " sel" : ""));
    cd.appendChild(portrait(b, 40));
    cd.insertAdjacentHTML("beforeend", `<div class="nm">${b.name}</div>`);
    cd.addEventListener("click", () => { S.studMate = b.id; sfx("click"); showArena(); });
    mr.appendChild(cd);
  }
  box.appendChild(mr);
  const stud = pool.find((b) => b.id === S.stud), mate = bugById(S.studMate), full = save.eggs.length >= eggCap() || save.bugs.length + save.eggs.length >= capacity();
  if (full) box.appendChild(el("div", "muted", "Your nest or tank is full."));
  box.appendChild(btn(stud && mate ? `Breed ${mate.name} with ${stud.name}` : "Pick a pro and a bug", "", () => {
    save.food -= fee;
    const egg = breed(mate, stud, tankBonus("mutate"));
    nurture(egg);
    mate.busyDay = save.day;  // studding uses your bug up for the day, like the love tank
    egg.hatchDay = save.day + hatchTime();
    save.eggs.push(egg);
    writeSave(); sfx("bubble");
    toast(`An egg from <b>${mate.name}</b> and the ${bc.name} pro <b>${stud.name}</b> is in your nest. It hatches in ${hatchTime()} day${hatchTime() > 1 ? "s" : ""}.`, 3.5);
    log("stud", mate.name, stud.name, fee);
    showArena();
  }, !stud || !mate || full || save.food < fee));
  return box;
}

// ---------------------------------------------------------------- sumo
// No pros yet: today's match is two random hybrids. Push the other out of the ring, or stand on it while it's flipped.
function sumoPage(main) {
  const c = D.config;
  if (!save.sumoCard || save.sumoCard.day !== save.day || save.sumoCard.v !== 2) {
    const bugs = [randomHybrid({ wild: true }), randomHybrid({ wild: true })];
    save.sumoCard = { v: 2, day: save.day, bugs, odds: estimateOdds(bugs, { sumo: true }) };
    writeSave();
  }
  const { bugs, odds } = save.sumoCard;
  const box = el("div", "box");
  box.appendChild(el("h2", "", "Today's sumo bout"));
  box.appendChild(el("div", "muted", "Pads on every weapon: nobody gets hurt. The first bug out of the ring loses, and a bug that walks onto a flipped foe pins it and wins."));
  if (S.sumoSide != null && S.sumoSide >= bugs.length) S.sumoSide = null;
  if (S.bet === undefined || S.bet > save.food) S.bet = 0;
  const row = el("div", "choices");
  bugs.forEach((bug, i) => {
    const card = el("div", "fcard pickable slim" + (S.sumoSide === i ? " chosen" : ""));
    card.style.borderColor = TEAM_COLORS[i];
    card.appendChild(portrait(bug, 170));
    card.insertAdjacentHTML("beforeend", `<b style="font-size:16px">${bug.name}</b>${oddsHTML(odds[i])}`);
    card.addEventListener("click", () => { S.sumoSide = i; sfx("click"); showArena(); });
    row.appendChild(card);
  });
  box.appendChild(row);
  const betRow = el("div", "row betrow");
  betRow.appendChild(el("span", "", "<b>Bet:</b>"));
  const slider = el("input"); slider.type = "range"; slider.min = 0; slider.max = save.food; slider.value = S.bet; slider.style.width = "260px";
  const amt = el("b", "food", `${S.bet} food`);
  slider.addEventListener("input", () => { S.bet = Number(slider.value); amt.textContent = `${S.bet} food`; });
  slider.addEventListener("change", () => showArena());
  betRow.appendChild(slider); betRow.appendChild(amt);
  box.appendChild(betRow);
  const watched = save.sumoWatchedDay === save.day, pick = S.sumoSide != null;
  box.appendChild(btn(watched ? "You've watched today's bout. End the day for the next one." : S.bet && !pick ? "Pick a bug first" : !betOk(S.bet, odds, S.sumoSide) ? `Bet at least ${minBet(odds[S.sumoSide])} food on that long shot` : "Watch the bout", "big", () => {
    save.sumoWatchedDay = save.day;
    startFight({ kind: "sumo", sumo: true, bugs, side: S.bet && pick ? S.sumoSide : null, bet: S.bet, odds });
  }, watched || (!!S.bet && !pick) || !betOk(S.bet, odds, S.sumoSide)));
  main.appendChild(box);
  // your own bug: a fed hybrid, against a random hybrid; a small fixed prize if it wins
  const ent = el("div", "box"); ent.id = "entry";
  ent.appendChild(el("h2", "", `Enter your own bug · free · win ${c.sumoPrize} food`));
  ent.appendChild(el("div", "muted", "Only fed, grown hybrids that haven't competed or bred today can wrestle. Each bug gets one event a day. Nobody gets hurt in sumo."));
  const ok = (b) => !isPure(b.genes) && !(b.hunger > 0) && !b.juvenile && !busyToday(b);
  if (!S.sumoEntry || !save.bugs.find((b) => b.id === S.sumoEntry && ok(b))) S.sumoEntry = save.bugs.find(ok)?.id;
  const pr = el("div", "row");
  for (const b of save.bugs) {
    const good = ok(b);
    const cd = el("div", "bcard" + (S.sumoEntry === b.id ? " sel" : "") + (good ? "" : " egg"));
    cd.appendChild(portrait(b, 44, hurtOf(b)));
    cd.insertAdjacentHTML("beforeend", `<div class="nm">${b.name}</div>${good ? "" : `<div class="muted">${isPure(b.genes) ? "purebred" : b.juvenile ? "hatchling" : busyToday(b) ? "resting" : "hungry"}</div>`}`);
    if (good) cd.addEventListener("click", () => { S.sumoEntry = b.id; sfx("click"); showArena(); });
    pr.appendChild(cd);
  }
  ent.appendChild(pr);
  const me = bugById(S.sumoEntry), entered = false;
  ent.appendChild(btn(me ? `Send in ${me.name}` : "No bug can wrestle", "", () => {
    me.busyDay = save.day;
    startFight({ kind: "sumoEntry", sumo: true, bugs: [me, randomHybrid({ wild: true })] });
  }, !me || entered));
  main.appendChild(ent);
}

// ---------------------------------------------------------------- races and weight pulling
const RACE_NAMES = { open: "open track", lanes: "lanes", wander: "wander lanes", pull: "weight pull", hunt: "cricket hunt" };
const RACE_DESC = {
  open: "One open track: bugs can bump and shove each other on the way. First across the finish line wins.",
  lanes: "Each bug has its own lane. First across the finish line wins.",
  wander: "Each bug has its own lane, but nothing draws them to the finish: they just move the way they always do. Some never get there. First across the line wins, or whoever is furthest along when time runs out.",
  hunt: "Eight crickets loose in the arena, and four hunters. The crickets scatter and leap away; whoever catches the most wins. The hunters are padded against each other, so only crickets get hurt.",
  pull: "Each bug is harnessed to a heavy sled in its own lane. Strength, a good grip and lots of legs on the ground haul it along. First sled over the line wins, or whoever has dragged theirs furthest when time runs out.",
};
// A kind of event as Fight options: the cricket hunt, or a race (or pull) of that kind.
const evOpts = (kind) => (kind === "hunt" ? { hunt: true } : { race: kind });
// Eight crickets for a hunt.
const crickets = () => Array.from({ length: 8 }, () => speciesBug("cricket", { wild: true }));
// The lane events and the hunt share a page: today's event to bet on, and entries for your own fed hybrids.
const EVENTS = {
  race: { card: "raceCard", kinds: ["open", "lanes", "wander"], n: 6, prize: "racePrize", watched: "raceWatchedDay", side: "raceSide", entry: "raceEntry", noun: "race", verb: "race" },
  pull: { card: "pullCard", kinds: ["pull"], n: 4, prize: "pullPrize", watched: "pullWatchedDay", side: "pullSide", entry: "pullEntry", noun: "pull", verb: "pull" },
  hunt: { card: "huntCard", kinds: ["hunt"], n: 4, prize: "huntPrize", watched: "huntWatchedDay", side: "huntSide", entry: "huntEntry", noun: "hunt", verb: "hunt" },
};
function racePage(main, which = "race") {
  const c = D.config, E = EVENTS[which];
  let card = save[E.card];
  if (!card || card.day !== save.day || card.v !== 2) {
    const kind = pick(E.kinds);
    const bugs = Array.from({ length: E.n }, () => randomHybrid({ wild: true }));
    card = save[E.card] = { v: 2, day: save.day, kind, bugs, odds: estimateOdds(bugs, evOpts(kind)) };
    writeSave();
  }
  const { bugs, odds, kind } = card;
  const box = el("div", "box");
  box.appendChild(el("h2", "", `Today's ${E.noun} · ${RACE_NAMES[kind]}`));
  box.appendChild(el("div", "muted", RACE_DESC[kind]));
  if (S[E.side] != null && S[E.side] >= bugs.length) S[E.side] = null;
  if (S.bet === undefined || S.bet > save.food) S.bet = 0;
  const row = el("div", "choices");
  bugs.forEach((bug, i) => {
    const cd = el("div", "fcard pickable slim" + (S[E.side] === i ? " chosen" : ""));
    cd.style.borderColor = TEAM_COLORS[i];
    cd.appendChild(portrait(bug, 120));
    cd.insertAdjacentHTML("beforeend", `<b style="font-size:16px">${bug.name}</b>${oddsHTML(odds[i])}`);
    cd.addEventListener("click", () => { S[E.side] = i; sfx("click"); showArena(); });
    row.appendChild(cd);
  });
  box.appendChild(row);
  const betRow = el("div", "row betrow");
  betRow.appendChild(el("span", "", "<b>Bet:</b>"));
  const slider = el("input"); slider.type = "range"; slider.min = 0; slider.max = save.food; slider.value = S.bet; slider.style.width = "260px";
  const amt = el("b", "food", `${S.bet} food`);
  slider.addEventListener("input", () => { S.bet = Number(slider.value); amt.textContent = `${S.bet} food`; });
  slider.addEventListener("change", () => showArena());
  betRow.appendChild(slider); betRow.appendChild(amt);
  box.appendChild(betRow);
  const watched = save[E.watched] === save.day, picked = S[E.side] != null, side = S[E.side];
  box.appendChild(btn(watched ? `You've watched today's ${E.noun}. End the day for the next one.` : S.bet && !picked ? "Pick a bug first" : !betOk(S.bet, odds, side) ? `Bet at least ${minBet(odds[side])} food on that long shot` : `Watch the ${E.noun}`, "big", () => {
    save[E.watched] = save.day;
    startFight({ kind: "race", ...evOpts(kind), bugs, side: S.bet && picked ? side : null, bet: S.bet, odds });
  }, watched || (!!S.bet && !picked) || !betOk(S.bet, odds, side)));
  main.appendChild(box);
  const ent = el("div", "box"); ent.id = "entry";
  ent.appendChild(el("h2", "", `Enter your own bug · free · win ${c[E.prize]} food`));
  ent.appendChild(el("div", "muted", `Each fed, grown hybrid can enter one event a day, if it hasn't competed or bred. It goes up against ${E.n - 1} random hybrids.`));
  const ok = (b) => !isPure(b.genes) && !(b.hunger > 0) && !b.juvenile && !busyToday(b);
  if (!S[E.entry] || !save.bugs.find((b) => b.id === S[E.entry] && ok(b))) S[E.entry] = save.bugs.find(ok)?.id;
  const pr = el("div", "row");
  for (const b of save.bugs) {
    const good = ok(b);
    const cd = el("div", "bcard" + (S[E.entry] === b.id ? " sel" : "") + (good ? "" : " egg"));
    cd.appendChild(portrait(b, 44, hurtOf(b)));
    cd.insertAdjacentHTML("beforeend", `<div class="nm">${b.name}</div>${good ? "" : `<div class="muted">${isPure(b.genes) ? "purebred" : b.juvenile ? "hatchling" : busyToday(b) ? "resting" : "hungry"}</div>`}`);
    if (good) cd.addEventListener("click", () => { S[E.entry] = b.id; sfx("click"); showArena(); });
    pr.appendChild(cd);
  }
  ent.appendChild(pr);
  const me = bugById(S[E.entry]);
  ent.appendChild(btn(me ? `Send in ${me.name}` : `No bug can ${E.verb}`, "", () => {
    me.busyDay = save.day;
    startFight({ kind: "raceEntry", ...evOpts(pick(E.kinds)), bugs: [me, ...Array.from({ length: E.n - 1 }, () => randomHybrid({ wild: true }))] });
  }, !me));
  main.appendChild(ent);
}
// ---------------------------------------------------------------- stompathon
// Over N: it survives at least N stomps (pays 2N). Under N: it's squashed before stomp N (pays more the lower N is).
// The bug never comes back: a giant shoe gets everyone in the end.
const stompPays = (line, call) => (call === "over" ? 2 * line : Math.max(2, 22 - 2 * line));
function stompPage(main) {
  const box = el("div", "box");
  box.appendChild(el("h2", "", "Stompathon"));
  box.appendChild(el("div", "muted", "A shadow appears, grows, and then a giant shoe comes down. A bug that notices the shadow in time runs for it; one that's caught might just survive, if it's tough. Each stomp comes faster than the last. No bug survives the Stompathon: you're betting on how long it lasts."));
  S.stompLine ||= 4; S.stompCall ||= "over";
  const ok = (b) => !b.juvenile && !busyToday(b);
  if (!S.stompBug || !save.bugs.find((b) => b.id === S.stompBug && ok(b))) S.stompBug = save.bugs.find(ok)?.id;
  const pr = el("div", "row");
  for (const b of save.bugs) {
    const good = ok(b);
    const cd = el("div", "bcard" + (S.stompBug === b.id ? " sel" : "") + (good ? "" : " egg"));
    cd.appendChild(portrait(b, 50, hurtOf(b)));
    cd.insertAdjacentHTML("beforeend", `<div class="nm">${b.name}</div>${good ? "" : `<div class="muted">${b.juvenile ? "hatchling" : "resting"}</div>`}`);
    if (good) cd.addEventListener("click", () => { S.stompBug = b.id; sfx("click"); showArena(); });
    pr.appendChild(cd);
  }
  box.appendChild(pr);
  const lr = el("div", "row betrow");
  lr.appendChild(el("span", "", "<b>Line:</b>"));
  const slider = el("input"); slider.type = "range"; slider.min = 1; slider.max = 15; slider.value = S.stompLine; slider.style.width = "220px";
  const lab = el("b", "food", `${S.stompLine} stomps`);
  slider.addEventListener("input", () => { S.stompLine = Number(slider.value); lab.textContent = `${S.stompLine} stomps`; });
  slider.addEventListener("change", () => showArena());
  lr.appendChild(slider); lr.appendChild(lab);
  lr.appendChild(btn(`Over · pays ${stompPays(S.stompLine, "over")}`, "small" + (S.stompCall === "over" ? "" : " alt"), () => { S.stompCall = "over"; showArena(); }));
  lr.appendChild(btn(`Under · pays ${stompPays(S.stompLine, "under")}`, "small" + (S.stompCall === "under" ? "" : " alt"), () => { S.stompCall = "under"; showArena(); }));
  box.appendChild(lr);
  const me = bugById(S.stompBug), N = S.stompLine;
  box.appendChild(el("div", "muted", me ? (S.stompCall === "over" ? `If ${me.name} survives ${N} stomp${N > 1 ? "s" : ""} or more, you win ${stompPays(N, "over")} food.` : `If ${me.name} is squashed before stomp ${N + 0}, so it survives fewer than ${N}, you win ${stompPays(N, "under")} food.`) : "No bug to send."));
  box.appendChild(btn(me ? (S.stompArm === me.id ? `Really send ${me.name}? It won't come back.` : `Send ${me.name} into the Stompathon`) : "No bug to send", "big red", () => {
    if (S.stompArm !== me.id) { S.stompArm = me.id; showArena(); return; }
    S.stompArm = null;
    startFight({ kind: "stomp", stomp: true, bugs: [me], line: N, call: S.stompCall });
  }, !me || save.bugs.length <= 1));
  if (save.bugs.length <= 1) box.appendChild(el("div", "muted", "That's your last bug: keep it."));
  main.appendChild(box);
}

// ---------------------------------------------------------------- fight
function startFight(o) {
  const map = eventMap(o, o.bugs.length);
  const bet = o.side != null ? Math.min(o.bet || 0, save.food) : 0;
  save.food -= bet;
  writeSave();
  S.sandbox = null;
  S.fight = new Fight(map, o.bugs, { sumo: !!o.sumo, race: o.race || null, hunt: !!o.hunt, prey: o.hunt ? crickets() : null, stomp: !!o.stomp });
  Object.assign(S.fight, { which: o.which, match: o.match, line: o.line, call: o.call, kind: o.kind, bid: o.bid, bet, side: o.side, odds: o.odds });
  S.screen = "fight"; S.paused = false;
  if (AUTO) S.speed = 4;
  renderHud();
  log(o.kind, o.bid, o.bugs.map((b) => b.name).join(" vs "), "bet", bet, "on", o.side);
}

function renderHud() {
  const f = S.fight;
  ui.innerHTML = "";
  const h = el("div", "hud");
  if (S.sandbox) h.innerHTML = `<div class="mid"><b>Sandbox</b> <span class="muted">round ${S.sandbox.round}</span> · <b id="timer"></b> · <span id="alive"></span></div>`;
  else h.innerHTML = f.sides.map((s, i) => `<span style="color:${TEAM_COLORS[i]}"><b>${f.kind === "entry" && i === 1 ? "???" : s.bug.name}</b>${f.hunt || f.stomp ? ` <span id="k${i}">0</span>` : ""}${f.kind === "entry" && i === 0 ? ` <span class="yours">Yours</span>` : ""}</span>`).join(" <span class='muted'>vs</span> ") + ` <b id="timer" class="timer"></b>`;
  ui.appendChild(h);
  const ctl = el("div", "hudctl");
  ctl.appendChild(btn(`Speed ${S.speed}x`, "alt small", () => { S.speed = S.speed === 1 ? 2 : S.speed === 2 ? 4 : S.speed === 4 ? 8 : 1; renderHud(); }));
  ctl.appendChild(btn(S.paused ? "Resume" : "Pause (P)", "alt small", () => setPaused(!S.paused)));
  if (S.sandbox) ctl.appendChild(btn(S.boardMin ? "Show traits" : "Hide traits", "alt small", () => { S.boardMin = !S.boardMin; renderHud(); }));
  if (S.sandbox) ctl.appendChild(btn("Stop", "red small", () => { S.sandbox = null; showSandbox(); }));
  ui.appendChild(ctl);
  if (S.sandbox && !S.boardMin) ui.appendChild(sandboxBoard());
}

function updateHud() {
  const f = S.fight;
  const tm = document.getElementById("timer");
  if (tm) tm.textContent = f.stomp ? "" : Math.max(0, Math.ceil(f.limit() - f.t));
  if (f.hunt) f.sides.forEach((s, i) => { const k = document.getElementById("k" + i); if (k) k.textContent = "🦗" + s.kills; });
  if (f.stomp) { const k = document.getElementById("k0"); if (k) k.textContent = `survived ${f.survived} · line ${f.call} ${f.line}`; }
  const al = document.getElementById("alive");
  if (al) al.textContent = `${f.sides.filter((s) => s.bodies.some((b) => !b.dead && !b.out)).length} still standing`;
}

function setPaused(p) { S.paused = p; if (S.screen === "fight" && !S.fight.ended) renderHud(); }

function endFight() {
  const f = S.fight, r = f.result, bc = bracketCfg(f.bid);
  const bugs = f.sides.map((s) => s.bug);
  const w = r.winner;
  const died = (i) => f.sides[i].bodies.every((b) => b.dead);
  const lines = [];
  let title = w == null ? "Draw" : `${bugs[w].name} wins!`;
  const how = f.hunt ? `by catching the most crickets (${w != null ? f.sides[w].kills : 0})` : f.race === "pull" ? (r.how === "time" ? "on time, having dragged its sled furthest" : "by hauling its sled over the line first") : f.race ? (r.how === "time" ? "on time, furthest along the track" : "by crossing the finish line first") : r.how === "time" ? "on time, closest to the middle" : f.sides.some((s) => s.bodies.some((b) => b.pinned)) ? "by a pin" : "by pushing it out";
  if (f.kind === "stomp") {
    const mine = bugs[0], n = r.survived, won = f.call === "over" ? n >= f.line : n < f.line;
    title = `${mine.name} survived ${n} stomp${n === 1 ? "" : "s"}`;
    lines.push(`You called ${f.call} ${f.line}.`);
    save.bugs = save.bugs.filter((b) => b.id !== mine.id); save.love = (save.love || []).filter((id) => id !== mine.id);
    lines.push(`<span class="bad">${mine.name} is gone.</span>`);
    if (won) { const pay = stompPays(f.line, f.call); save.food += pay; lines.push(`<span class="food">You called it! +${pay} food.</span>`); sfx("win"); } else sfx("lose");
  } else if (f.kind === "sumoEntry" || f.kind === "raceEntry") {
    if (f.hunt) lines.push(f.sides.map((s) => `${s.bug.name}: ${s.kills} cricket${s.kills === 1 ? "" : "s"}`).join(" · "));
    const mine = bugs[0], prize = f.hunt ? D.config.huntPrize : f.race === "pull" ? D.config.pullPrize : f.race ? D.config.racePrize : D.config.sumoPrize;
    mine.fights = (mine.fights || 0) + 1; if (w === 0) mine.wins = (mine.wins || 0) + 1;
    title = w === 0 ? `${mine.name} wins!` : w == null ? "Draw" : `${mine.name} lost`;
    if (f.race) lines.push(w === 0 ? `${mine.name} won ${how}.` : `${bugs[w].name} won ${how}.`);
    else lines.push(`It wrestled <b>${bugs[1].name}</b> (${archetype(bugs[1].genes)}) and ${w === 0 ? "won" : "lost"} ${how}.`);
    if (w === 0) { save.food += prize; lines.push(`<span class="food">+${prize} food prize!</span>`); sfx("win"); } else sfx("lose");
  } else if (f.kind === "sumo" || f.kind === "race") {
    if (f.hunt) lines.push(f.sides.map((s) => `${s.bug.name}: ${s.kills} cricket${s.kills === 1 ? "" : "s"}`).join(" · "));
    if (w != null) lines.push(`${bugs[w].name} won ${how}.`);
    if (f.bet) {
      if (w == null) { save.food += f.bet; lines.push(`A draw: your ${f.bet}-food bet comes back.`); }
      else if (w === f.side) { const pay = payout(f.bet, f.odds[w]); save.food += pay; lines.push(`<span class="food">Your bet paid ${pay} food!</span>`); sfx("win"); }
      else { lines.push(`<span class="bad">Your ${f.bet}-food bet is gone.</span>`); sfx("lose"); }
    }
  } else if (f.kind === "season") {
    const se = save.season, br = se[f.which], m = f.match;
    // a draw goes to whoever the practice run favored (a season needs a winner)
    const wk = w != null ? w : (f.odds && f.odds[0] <= f.odds[1] ? 0 : 1);
    m.w = wk === 0 ? m.a : m.b;
    if (w == null) lines.push(`A draw: ${bugs[wk].name} goes through.`);
    if (f.bet) {
      if (wk === f.side && w != null) { const pay = payout(f.bet, f.odds[w]); save.food += pay; lines.push(`<span class="food">Your bet paid ${pay} food!</span>`); sfx("win"); }
      else if (w == null) { save.food += f.bet; lines.push(`Your ${f.bet}-food bet comes back.`); }
      else { lines.push(`<span class="bad">Your ${f.bet}-food bet is gone.</span>`); sfx("lose"); }
    }
    nextMatch(br);
    if (br.champ != null) {
      const ch = br.bugs[br.champ];
      lines.push(`<b style="color:#ffd66b">${ch.name} is the ${f.which === "local" ? `season ${se.n}` : "Regionals"} champion!</b>`);
      for (const fu of br.futures) if (fu.i === br.champ) { const pay = fu.amt * fu.pays; save.food += pay; lines.push(`<span class="food">Your season bet on ${ch.name} paid ${pay} food!</span>`); }
      if (br.futures.length && !br.futures.some((fu) => fu.i === br.champ)) lines.push("None of your season bets came in.");
      br.futures = [];
      if (f.which === "local") se.endDay = save.day;
    }
  } else if (f.kind === "entry") {
    const mine = bugs[0], opp = bugs[1];
    const body = f.sides[0].bodies[0];
    title = w === 0 ? `${mine.name} wins!` : w == null ? "Draw" : `${mine.name} lost`;
    lines.push(`It was up against <b>${opp.name}</b> (${archetype(opp.genes)}).`);
    if (died(0)) { save.bugs = save.bugs.filter((b) => b.id !== mine.id); save.deaths = (save.deaths || 0) + 1; lines.push(`<span class="bad">${mine.name} popped. It's gone.</span>`); }
    else { mine.legs = body.legs.map((l) => l.alive); mine.armor = body.armor.slice(); mine.fights = (mine.fights || 0) + 1; }
    if (w === 0) { save.food += bc.prize; mine.wins = (mine.wins || 0) + 1; save.wins = (save.wins || 0) + 1; lines.push(`<span class="food">+${bc.prize} food prize!</span>`); sfx("win"); }
    else if (w != null) sfx("lose");
  } else {
    if (f.bet) {
      if (w == null) { save.food += f.bet; lines.push(`A draw: your ${f.bet}-food bet comes back.`); }
      else if (w === f.side) { const pay = payout(f.bet, f.odds[w]); save.food += pay; lines.push(`<span class="food">Your bet paid ${pay} food!</span>`); sfx("win"); }
      else { lines.push(`<span class="bad">Your ${f.bet}-food bet is gone.</span>`); sfx("lose"); }
    }
    // pros that popped leave the bracket; the rest heal up for next time
    const pool = save.brackets[f.bid].bugs;
    bugs.forEach((b, i) => { if (died(i)) { const k = pool.indexOf(b); if (k >= 0) pool.splice(k, 1); } });
    while (pool.length < 8) pool.push(randomHybrid({ wild: true }));
    delete save.cards[f.bid];
  }
  save.fights = (save.fights || 0) + 1;
  log(`result ${w ?? "draw"} (${f.kind}) by ${r.how} at ${f.t.toFixed(1)}s; food ${save.food}`);
  const o = el("div", "overlay"), m = el("div", "modal");
  m.appendChild(el("h1", "", title));
  if (w != null) m.appendChild(portrait(bugs[w], 80));
  for (const l of lines) m.appendChild(el("div", "", l));
  if ((f.kind === "pro" || f.kind === "season") && !f.bet) m.appendChild(el("div", "muted", "You were just watching this time."));
  // a pro winner can be bought, for a lot
  if ((f.kind === "pro" || f.kind === "season") && w != null) {
    const W2 = bugs[w], price = proPrice(W2, f.bid), room = save.bugs.length < capacity();
    const buyRow = el("div", "row");
    buyRow.appendChild(btn(`Buy ${W2.name} · ${price} food`, "", () => {
      if (save.food < price || !room) return;
      save.food -= price;
      const pool = save.brackets[f.bid].bugs, k = pool.findIndex((x) => x.id === W2.id); if (k >= 0) pool.splice(k, 1);
      const b = JSON.parse(JSON.stringify(W2)); b.legs = b.genes.morph.legs.map(() => true); b.armor = b.genes.parts.segs.map((x) => x.feat === "armor");
      save.bugs.push(b); writeSave(); syncTank(); sfx("coin");
      toast(`<b>${b.name}</b>, a ${bc.name} pro, is yours. Breed from it.`);
      log("bought pro", b.name, price);
      showTank();
    }, save.food < price || !room));
    buyRow.appendChild(el("span", "muted", !room ? "Your tank is full." : save.food < price ? "Not enough food." : "Pro blood for your brood."));
    m.appendChild(buyRow);
  }
  const row = el("div", "row");
  row.appendChild(btn("Terrarium", "alt", showTank));
  row.appendChild(btn("Back to the arena", "big", showArena));
  m.appendChild(row);
  o.appendChild(m);
  ui.appendChild(o);
  writeSave();
}

// ---------------------------------------------------------------- sandbox
// Throw a pile of bugs in and watch. Nothing is lost; a scoreboard tracks which traits win.
// Evolve mode: the top 4 of each brawl breed the next generation of 16.
function showSandbox() {
  S.screen = "sandboxSetup";
  S.sbCfg ||= { n: 8, mine: false, evolve: false };
  S.sbStats ||= { rounds: 0, seen: {}, won: {} };
  S.fight = null; S.sandbox = null;
  const m = pageShell("sandbox");
  m.appendChild(el("h2", "", "Sandbox"));
  m.appendChild(el("div", "muted", "Throw bugs in and watch them brawl, every bug for itself. Nothing here costs food or hurts your bugs."));
  const modeRow = el("div", "row betrow");
  modeRow.appendChild(btn("Free brawls", "small" + (S.sbCfg.evolve ? " alt" : ""), () => { S.sbCfg.evolve = false; showSandbox(); }));
  modeRow.appendChild(btn("Evolve", "small" + (S.sbCfg.evolve ? "" : " alt"), () => { S.sbCfg.evolve = true; S.sbCfg.n = 16; showSandbox(); }));
  m.appendChild(modeRow);
  if (S.sbCfg.evolve) m.appendChild(el("div", "muted", "Generation 1 is 16 bugs. After each brawl, the last 4 standing become the parents of the next 16. Watch which traits take over."));
  else {
    const nRow = el("div", "row betrow");
    nRow.appendChild(el("span", "", "<b>Bugs:</b>"));
    for (const n of [4, 8, 12, 16]) nRow.appendChild(btn(String(n), "small" + (S.sbCfg.n === n ? "" : " alt"), () => { S.sbCfg.n = n; showSandbox(); }));
    m.appendChild(nRow);
  }
  const srcRow = el("div", "row betrow");
  srcRow.appendChild(btn("Random bugs", "small" + (S.sbCfg.mine ? " alt" : ""), () => { S.sbCfg.mine = false; showSandbox(); }));
  srcRow.appendChild(btn("Mix in copies of my bugs", "small" + (S.sbCfg.mine ? "" : " alt"), () => { S.sbCfg.mine = true; showSandbox(); }));
  m.appendChild(srcRow);
  if (S.sbStats.rounds && !S.sbCfg.evolve) m.appendChild(sandboxBoard(true));
  if (S.evo && S.sbCfg.evolve) m.appendChild(evoBoard(true));
  const go = el("div", "row");
  if (S.sbStats.rounds && !S.sbCfg.evolve) go.appendChild(btn("Clear the board", "red small", () => { S.sbStats = { rounds: 0, seen: {}, won: {} }; showSandbox(); }));
  go.appendChild(el("span", "spacer"));
  if (S.sbCfg.evolve && S.evo) go.appendChild(btn("Keep evolving", "", () => { S.sandbox = { round: S.evo.gen - 1 }; sandboxRound(); }));
  go.appendChild(btn(S.sbCfg.evolve ? "Start from generation 1" : "Start brawling", "big", () => { if (S.sbCfg.evolve) S.evo = { gen: 0, parents: [], history: [] }; S.sandbox = { round: 0 }; sandboxRound(); }));
  m.appendChild(go);
}

const freshCopy = (b) => { const copy = JSON.parse(JSON.stringify(b)); copy.hp = maxHp(copy.genes); copy.legs = copy.genes.morph.legs.map(() => true); copy.armor = copy.genes.parts.segs.map((x) => x.feat === "armor"); return copy; };

function sandboxRound() {
  const n = S.sbCfg.evolve ? 16 : S.sbCfg.n;
  let bugs = [];
  if (S.sbCfg.evolve && S.evo.parents.length >= 2) {
    // the next generation: each child from two different parents among the top four
    const P = S.evo.parents;
    for (let i = 0; i < n; i++) {
      const a = P[i % P.length], b = pick(P.filter((x) => x !== a));
      const egg = breed(a, b, 0.04);
      bugs.push(makeBug(egg.genes, { hue: egg.hue, parents: egg.parents, gen: S.evo.gen + 1 }));
    }
  } else if (S.watchList) {
    // test shortcut (?watch=centipede,spider): a brawl of just these species
    bugs = S.watchList.map((id) => { const [sp, armTip, tailTip] = id.split(":"); const b = speciesBug(sp); if (armTip) b.genes.parts.armTip = armTip; if (tailTip) b.genes.parts.segs[b.genes.parts.segs.length - 1].tip = tailTip; return b; });  // ?watch=scorpion:spike:sprayer sets tips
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
  S.screen = "fight"; S.paused = false;
  renderHud();
}

// Labels a bug's traits for the scoreboards.
function traitTags(b) {
  const g = b.genes, c = D.config, tags = [T[g.move].name, T[g.approach || "noapproach"].name, T[g.escape || "noescape"].name, HEADS[g.parts.head.kind].name, ARMS[g.parts.arms].name, ...g.parts.segs.filter((x) => x.feat !== "none").map((x) => FEATS[x.feat].name), T[g.reflex || "calm"].name, `${c.levelNames.aggression[g.aggression || 1]} temper`, `${g.morph.legs.length} legs`];
  for (const k of ["hearts", "strength", "speed", "size"]) tags.push(k === "hearts" ? `${g.hearts} heart${g.hearts > 1 ? "s" : ""}` : `${c.levelNames[k][g[k]]} ${c.geneNames[k].toLowerCase()}`);
  return tags.concat(describe(g.morph));
}
function traitShares(bugs) {
  const out = {};
  for (const b of bugs) for (const t of new Set(traitTags(b))) out[t] = (out[t] || 0) + 1 / bugs.length;
  return out;
}

function sandboxRecord() {
  const f = S.fight, st = S.sbStats;
  st.rounds++;
  f.sides.forEach((s, i) => { for (const t of traitTags(s.bug)) { st.seen[t] = (st.seen[t] || 0) + 1; if (i === f.result.winner) st.won[t] = (st.won[t] || 0) + 1; } });
  if (S.sbCfg.evolve) {
    // on a timeout every survivor passes on its genes (at least the top 4)
    const alive = f.sides.map((s, i) => i).filter((i) => f.sides[i].bodies.some((b) => !b.dead && !b.out));
    const n = f.result.winner == null ? Math.max(4, alive.length) : 4;
    S.evo.parents = f.ranking().slice(0, n).map((i) => freshCopy(f.sides[i].bug));
  }
}

function sandboxBoard(inModal = false) {
  if (S.sbCfg.evolve && S.evo) return evoBoard(inModal);
  const st = S.sbStats, d = el("div", inModal ? "board inmodal" : "board");
  const rows = Object.keys(st.seen).filter((t) => st.seen[t] >= 3).map((t) => ({ t, rate: (st.won[t] || 0) / st.seen[t], n: st.seen[t] })).sort((a, b) => b.rate - a.rate).slice(0, 12);
  d.innerHTML = `<b>Winning traits</b> <span class="muted">${st.rounds} round${st.rounds === 1 ? "" : "s"}</span>` + (rows.length ? rows.map((r) => `<div class="brow"><span>${r.t}</span><span class="bar"><i style="width:${Math.round(r.rate * 100)}%"></i></span><span class="muted">${Math.round(r.rate * 100)}%</span></div>`).join("") : `<div class="muted">Scores show after a few rounds.</div>`);
  return d;
}

// What share of each generation carries each trait, and how that's changed since generation 1.
function evoBoard(inModal = false) {
  const E = S.evo, d = el("div", inModal ? "board inmodal" : "board");
  const now = E.history[E.history.length - 1]?.shares || {}, first = E.history[0]?.shares || {};
  const rows = Object.keys(now).map((t) => ({ t, now: now[t], was: first[t] || 0 })).sort((a, b) => b.now - a.now || b.now - b.was - (a.now - a.was)).slice(0, 14);
  d.innerHTML = `<b>Generation ${E.gen}</b> <span class="muted">share of the population · since gen 1</span>` +
    rows.map((r) => { const ch = Math.round((r.now - r.was) * 100); return `<div class="brow"><span>${r.t}</span><span class="bar"><i style="width:${Math.round(r.now * 100)}%"></i></span><span class="${ch > 0 ? "up" : ch < 0 ? "down" : "muted"}">${ch > 0 ? "+" : ""}${ch}</span></div>`; }).join("");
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

// ---------------------------------------------------------------- input
// The terrarium tools: the cursor is always tweezers. Grab a bug or a decoration and drop it somewhere else (a quick
// click on a bug selects it); grab a pellet from the bowl and drop it in the tank to feed; drop a bug in the grinder.
const tankXY = (e) => ({ x: (e.clientX - S.scene.ox) / TANK_ZOOM, y: (e.clientY - S.scene.oy) / TANK_ZOOM });
const inRect = (px, py, r) => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
cv.addEventListener("pointerdown", (e) => {
  initAudio();
  if (S.screen === "tank" && S.scene) {
    const { x, y } = tankXY(e), sc = S.scene, T = tableLayout();
    // the bowl: take a pellet
    if (Math.hypot((e.clientX - T.bowl.x) / T.bowl.rx, (e.clientY - T.bowl.y) / (T.bowl.ry * 1.6)) < 1) {
      if (save.food < 1) { toast("The bowl is empty. Win some food in the Arena, or grind a bug."); return; }
      S.drag = { kind: "pellet" }; return;
    }
    if (x < 0 || y < 0 || x > sc.W || y > sc.H) return;
    for (const b of [...S.tank.values()].reverse()) if (S.hopper?.id !== b.bug.id && Math.hypot(x - b.x, y - b.y) < b.r * 1.7) { S.drag = { kind: "bug", c: b, sx: x, sy: y, moved: false }; return; }
    for (const it of itemSpots()) if (Math.hypot(x - it.x, y - it.y) < it.r + 6) { S.drag = { kind: "item", id: it.id, sx: x, sy: y, moved: false }; return; }
  } else if (S.screen === "fight" && S.paused) setPaused(false);
});
cv.addEventListener("pointermove", (e) => {
  if (S.screen !== "tank" || !S.scene) return;
  const { x, y } = tankXY(e), sc = S.scene;
  S.cursor = { x, y, sx: e.clientX, sy: e.clientY, in: x >= 0 && y >= 0 && x <= sc.W && y <= sc.H };
  cv.style.cursor = "none";
  S.hover = null;
  for (const b of S.tank.values()) if (S.hopper?.id !== b.bug.id && Math.hypot(x - b.x, y - b.y) < b.r * 1.7) S.hover = b.bug.id;
  const d = S.drag;
  if (!d || d.kind === "pellet") return;
  if (Math.hypot(x - d.sx, y - d.sy) > 4) d.moved = true;
  if (d.kind === "bug") d.c.moveBy(x - d.c.x, y - d.c.y);   // it follows the tweezers anywhere, even off over the table
  else { const mw = mainBox().x1; save.itemPos[d.id] = { fx: clamp(x, 14, mw - 14) / mw, fy: clamp(y, 14, sc.H - 14) / sc.H }; }
});
window.addEventListener("pointerup", (e) => {
  const d = S.drag; S.drag = null;
  if (!d || S.screen !== "tank") return;
  const sc = S.scene, { x, y } = tankXY(e), inTank = x >= 0 && y >= 0 && x <= sc.W && y <= sc.H;
  if (d.kind === "item") { writeSave(); return; }
  if (d.kind === "pellet") {
    // a pellet dropped in the tank stays there for a hungry bug; anywhere else it goes back in the bowl
    if (inTank) { save.food -= 1; S.pellets.push({ x, y, a: rnd(0, 3) }); writeSave(); sfx("click"); renderTank(); }
    return;
  }
  const c = d.c, id = c.bug.id;
  if (!d.moved) { toggleSel(id); return; }
  // dropped in the grinder's hopper: it waits there until you confirm
  if (inRect(e.clientX, e.clientY, { ...tableLayout().hopper, y: tableLayout().hopper.y - 30, h: tableLayout().hopper.h + 30 })) {
    if (save.bugs.length <= 1) { toast("That's your last bug: keep it."); }
    else { S.hopper = { id }; save.love = (save.love || []).filter((x2) => x2 !== id); sfx("click"); renderTank(); return; }
  }
  // dropped on the love-tank side of the glass: in (it holds two); dropped on the main side: out
  save.love ||= [];
  const wantLove = c.x > loveBox().x0 - 3 && inTank;
  if (wantLove && !inLove(id)) { if (save.love.length >= 2) toast("The love tank only holds two bugs."); else save.love.push(id); }
  if (!wantLove && inLove(id) && inTank) save.love = save.love.filter((x2) => x2 !== id);
  const box = inLove(id) ? loveBox() : mainBox();
  c.moveBy(clamp(c.x, box.x0 + c.r * 1.5, box.x1 - c.r * 1.5) - c.x, clamp(c.y, box.y0 + c.r * 1.5, box.y1 - c.r * 1.5) - c.y);
  writeSave(); sfx("click");
  renderTank();
});
cv.addEventListener("pointerleave", () => { if (S.cursor) S.cursor.in = false; cv.style.cursor = "default"; });window.addEventListener("pointerdown", () => initAudio(), { capture: true });
window.addEventListener("keydown", (e) => {
  if ((e.key === "p" || e.key === "P") && S.screen === "fight") setPaused(!S.paused);
  if (e.key === "m" || e.key === "M") { setMuted(!isMuted()); if (S.screen === "tank") renderTank(); }
});
window.addEventListener("blur", () => { if (S.screen === "fight" && !AUTO && !S.fight?.over) setPaused(true); suspend(true); });
window.addEventListener("focus", () => suspend(false));
document.addEventListener("visibilitychange", () => suspend(document.hidden));

function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.floor(W * DPR); cv.height = Math.floor(H * DPR);
  if (S.scene) {
    const old = S.scene; buildScene();
    for (const b of S.tank.values()) b.moveBy(clamp(b.x * S.scene.W / old.W, b.r * 2, S.scene.W - b.r * 2) - b.x, clamp(b.y * S.scene.H / old.H, b.r * 2, S.scene.H - b.r * 2) - b.y);
  }
}
window.addEventListener("resize", resize);

// ---------------------------------------------------------------- frame
let last = performance.now(), acc = 0;
// One frame. If anything in it throws, the error is logged and the next frame still runs (a thrown frame used to
// stop the loop for good, leaving the canvas blank while the menus kept working).
function frame(now) {
  try { frameBody(now); } catch (err) { console.error("frame error", err); if (!S.frameErr) { S.frameErr = true; toast("Something went wrong drawing that. It's been noted.", 3); } }
  requestAnimationFrame(frame);
}
function frameBody(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  S.t += dt;
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) toastEl.classList.remove("on"); }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#2a3b2a"); bg.addColorStop(1, "#151d14");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  for (const p of S.bubbles) { p.t += dt; p.y += p.vy * dt; }
  S.bubbles = S.bubbles.filter((p) => p.t < p.life);

  if (S.screen !== "tank") cv.style.cursor = "default";
  if (S.screen === "tank" || S.screen === "title") { updateTank(dt); drawTank(); }
  else if (S.screen === "fight" && S.fight) {
    const f = S.fight;
    const view = fitView(f.map, { x: 16, y: 66, w: W - 32, h: H - 76 });
    if (!S.paused) {
      acc += dt * S.speed;
      let n = 0;
      while (acc >= 1 / 120 && n++ < 80) { f.step(1 / 120); acc -= 1 / 120; }
      // the loser pops; the winner strolls about for a moment before the results
      if (f.over && !f.ended && f.afterT > 2.2) { f.ended = true; if (S.sandbox) { sandboxRecord(); sandboxRound(); } else endFight(); }
    }
    drawFight(ctx, f, view, DPR, S.t);
    if (!f.ended) updateHud();
    if (S.paused) {
      ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#fff"; ctx.font = "bold 40px system-ui"; ctx.textAlign = "center";
      ctx.fillText("Paused", W / 2, H / 2); ctx.font = "18px system-ui"; ctx.fillText("Press P or click to resume", W / 2, H / 2 + 34);
    }
  }
  if (AUTO) autopilot(dt);
}

// ---------------------------------------------------------------- title
function showTitle() {
  S.screen = "title";
  ensureStart(); buildScene(); syncTank();
  ui.innerHTML = "";
  const o = el("div", "overlay title"), m = el("div", "modal");
  m.appendChild(el("h1", "", "Brood Brawl"));
  m.appendChild(el("div", "", "Start with three ordinary purebred bugs. Cross them into weird hybrids with horns, claws, shells and stingers. Bet on the pro fights, then send your own hybrid in against the pros."));
  m.appendChild(el("div", "muted", "One good hit pops a bug. A bug that pops in the arena is gone for good."));
  m.appendChild(btn(save.fights || save.day > 1 ? "Continue" : "Start", "big", () => { initAudio(); showTank(); }));
  o.appendChild(m); ui.appendChild(o);
}

// ---------------------------------------------------------------- test autopilot (?auto)
function autopilot(dt) {
  S.autoT += dt;
  if (S.autoT < 0.5) return;
  S.autoT = 0;
  const click = (sel) => { const b = [...document.querySelectorAll(sel)].find((x) => !x.disabled); if (b) b.click(); return !!b; };
  if (S.screen === "title") { click(".modal button"); return; }
  if (S.autoN++ > 60) return;
  if (S.screen === "tank") {
    if (S.autoN % 4 === 1) { showShop(); return; }
    if (save.bugs.length > 3 && chance(0.3)) { S.focus = pick(save.bugs).id; S.sellArm = S.focus; sellBug(); return; }
    showArena(); return;
  }
  if (S.screen === "shop") {
    const buys = [...document.querySelectorAll(".pagemain button.small")].filter((b) => !b.disabled);
    if (buys.length && chance(0.6)) { pick(buys).click(); return; }
    showArena(); return;
  }
  if (S.screen === "arena") {
    const watch = [...document.querySelectorAll(".pagemain button")].find((b) => !b.disabled && b.textContent.startsWith("Watch"));
    if (watch) { watch.click(); return; }
    newDay(); showArena(); return;
    save.watchedDay = save.day;
    if (chance(0.3)) save.mode = save.mode === "ffa" ? "duel" : "ffa";
    S.arenaTab = pick(D.config.brackets).id;
    if (chance(0.3) && save.bugs.length > 1) { click("#entry button"); if (S.screen === "fight") return; }
    const { bugs, odds } = proCard(S.arenaTab);
    const side = rint(0, bugs.length - 1), bet = Math.min(save.food, pick([0, 1, 2]));
    startFight({ kind: "pro", bid: S.arenaTab, bugs, side: bet ? side : null, bet, odds });
    return;
  }
  if (S.screen === "fight" && S.fight?.ended) { const buy = [...document.querySelectorAll(".modal button")].find((b) => !b.disabled && b.textContent.startsWith("Buy")); if (buy && chance(0.3)) { buy.click(); return; } if (chance(0.7)) showArena(); else showTank(); }
}

// Trait check (?traitsim): many random 6-bug free-for-alls; how often each trait ends up the winner.
function traitSim() {
  const rounds = Number(params.get("traitsim")) || 150, n = 6, seen = {}, won = {};
  const [W, H] = arenaSize(n);
  for (let r = 0; r < rounds; r++) {
    const bugs = Array.from({ length: n }, () => (Math.random() < 0.5 ? randomSpeciesBug() : randomHybrid()));
    const f = new Fight(genArena(Math.floor(Math.random() * 1e9), W, H), bugs, { quiet: true });
    while (!f.over) f.step(1 / 120);
    bugs.forEach((b, i) => { for (const t of new Set(traitTags(b))) { seen[t] = (seen[t] || 0) + 1; if (i === f.result.winner) won[t] = (won[t] || 0) + 1; } });
  }
  const rows = Object.keys(seen).map((t) => [t, seen[t], ((won[t] || 0) / seen[t] * n).toFixed(2)]).sort((a, b) => b[2] - a[2]);
  console.log("[traitsim] (1.00 = average; above wins more) " + rows.map((r) => `${r[0]}=${r[2]}(${r[1]})`).join(" | "));
  console.log("[traitsim] done");
}

// Balance check (?sim): many headless fights, results to the console.
function runSim() {
  const N = 40;
  const tally = (label, mk, foeMk) => {
    const out = { win: 0, loss: 0, draw: 0, ko: 0, pin: 0, time: 0, died: 0 };
    const zs = { me: {}, foe: {} };
    for (let i = 0; i < N; i++) {
      const f = new Fight(genArena(Math.floor(Math.random() * 1e9)), mk(), foeMk());
      while (!f.over) f.step(1 / 120);
      const r = f.result;
      for (const side of ["me", "foe"]) for (const [k, v] of Object.entries(f.stats?.[side] || {})) zs[side][k] = (zs[side][k] || 0) + v;
      if (r.winner === "me") out.win++; else if (r.winner === "foe") { out.loss++; if (r.how === "ko") out.died++; } else out.draw++;
      out[r.how]++;
    }
    console.log(`[sim] ${label}: win ${out.win} loss ${out.loss} draw ${out.draw} | ko ${out.ko} pin ${out.pin} time ${out.time} | died ${out.died} || me ${JSON.stringify(zs.me)} foe ${JSON.stringify(zs.foe)}`);
  };
  const starter = (s) => () => { const { id, name, hue, ...genes } = s; return makeBug(genes, { name }); };
  for (const n of [1, 2, 3, 5]) for (const s of D.starters) tally(`${s.name} vs ${n}-upgrade challenger`, starter(s), () => bugWith(n));
  const mk = (o) => () => makeBug({ ...baseGenes(), hearts: 2, strength: 2, speed: 2, size: 2, ...o });
  const atk = { move: "chaser", weapon: "horn" }, def = { move: "hugger", weapon: "spikes", defense: "shell" }, flp = { move: "chaser", weapon: "stag" }, man = { move: "chaser", weapon: "mantis" }, spr = { move: "chaser", weapon: "spray" };
  tally("attacker vs flipper", mk(atk), mk(flp));
  tally("defender vs attacker", mk(def), mk(atk));
  tally("flipper vs defender", mk(flp), mk(def));
  tally("sprayer vs attacker", mk(spr), mk(atk));
  for (const id of ["long", "centipede", "stilts", "roly", "major", "honeypot"]) tally(`${id} attacker vs beetle attacker`, mk({ ...atk, morph: fromPreset(presetById(id)) }), mk(atk));
  console.log("[sim] done");
}

// The old weapon and defense traits, as body parts.
function partsFromOld(g) {
  const n = 1 + g.morph.abdN, p = plainParts(n);
  const w = g.weapon, d = g.defense;
  if (w === "horn") p.head = { kind: "horns", size: 1.1, count: 1 };
  else if (w === "stag") p.head = { kind: "stag", size: 1, count: 1 };
  else if (w === "spray") p.head = { kind: "sprayer", size: 1, count: 1 };
  else if (w === "mantis") p.arms = "mantis";
  else if (w === "spikes") p.segs.forEach((s, i) => { if (i > 0) { s.feat = "spikes"; s.len = 0.35; } });
  if (d === "shell") p.segs.forEach((s) => { if (s.feat === "none") s.feat = "armor"; });
  else if (d === "wings") p.segs[0].feat = "wings";
  else if (d === "stink" && n > 1) p.segs[n - 1].feat = "bombardier";
  delete g.weapon; delete g.defense;
  return fitSegs(p, n);
}

// Older saves: the wedge became stag pincers, bugs grew real legs and body shapes,
// and the windowsill became the shop.
function migrate() {
  const presetFor = { beetle: "beetle", long: "long", centipede: "centipede", stilts: "stilts", round: "roly" };
  const fix = (g) => { if (!g) return; if (g.weapon === "wedge") g.weapon = "stag"; if (!g.morph) g.morph = fromPreset(presetById(presetFor[g.body] || "beetle"), 0.08); if (!g.parts) g.parts = partsFromOld(g); if (!g.morph) g.morph = fromPreset(presetById(presetFor[g.body] || "beetle"), 0.08); delete g.body; if (!g.aggression) g.aggression = g.move === "chaser" ? 3 : 1; if (!g.hind) g.hind = 1; for (const s of D.config.slots) if (!T[g[s]]) g[s] = D.config.baseTraits[s]; };
  const fixLegs = (b) => { if (!b) return; if (b.genes.morph.legs.some((l) => Math.abs(l.upper - b.genes.morph.legs[0].upper) > 1e-6 || Math.abs(l.lower - b.genes.morph.legs[0].lower) > 1e-6)) evenLegs(b.genes.morph); if (!b.legs || b.legs.length !== b.genes.morph.legs.length) b.legs = b.genes.morph.legs.map(() => true); b.genes.parts = fitSegs(b.genes.parts, 1 + b.genes.morph.abdN); if (!b.armor || b.armor.length !== b.genes.parts.segs.length) b.armor = b.genes.parts.segs.map((x) => x.feat === "armor"); };
  for (const b of save.bugs) { fix(b.genes); fixLegs(b); }
  delete save.challenger;
  save.mode ||= "duel";
  for (const e of save.eggs) fix(e.genes);
  if (save.catcher) for (const b of save.catcher.bugs) { fix(b.genes); fixLegs(b); }
  delete save.sill;
  save.items = (save.items || []).filter((id) => ITEMS[id]);
  // the old king-of-the-hill arena is gone: pro brackets took its place
  delete save.pool; delete save.champ; delete save.contenders; delete save.odds; delete save.opp; delete save.streak;
  // pros and catcher bugs from before the species roster are replaced with species-based ones
  if (save.brackets && Object.values(save.brackets).some((br) => (br.bugs || []).some((b) => !b.genes.anc))) { delete save.brackets; delete save.cards; }
  if (save.catcher && save.catcher.bugs.some((b) => !b.genes.anc)) delete save.catcher;
  if (save.brackets) for (const br of Object.values(save.brackets)) for (const b of br.bugs || []) { fix(b.genes); fixLegs(b); }
  if (!save.catcher || save.catcher.day !== save.day) { if (save.started) rollCatcher(); }
  else for (const b of save.catcher.bugs) fix(b.genes);
}

// ---------------------------------------------------------------- boot
async function boot() {
  if (params.has("debug")) window.__bb = { S, save: () => save, TANK_ZOOM, nextMatch: (b) => nextMatch(b), ensureSeason: () => ensureSeason(), showArena: () => showArena() };  // test hook: read positions from the console
  resize();
  requestAnimationFrame(frame);
  try { await loadData(); }
  catch (e) { document.body.appendChild(el("div", "err", String(e.message || e))); console.error(e); return; }
  if (params.has("sim")) return runSim();
  if (params.has("traitsim")) return traitSim();
  if (params.has("stompsim")) {
    // average stomps survived by each species (?stompsim=N runs per species)
    const N = Number(params.get("stompsim")) || 20, out = [];
    for (const sp of D.species) {
      let tot = 0;
      for (let i = 0; i < N; i++) {
        const f = new Fight(eventMap({ stomp: true }, 1), [speciesBug(sp.id)], { quiet: true, stomp: true });
        f.trace = params.has("trace") && sp.id === "cockroach" && i < 3;
        let last = null;
        while (!f.over) { f.step(1 / 120); if (params.has("trace") && sp.id === "cockroach" && i === 0 && f.shoe && f.shoe !== last && (f.shoe.down || f.shoe.t > f.shoe.tele - 0.04)) { const b = f.sides[0].bodies[0]; console.log("[trace] stomp", f.stompN, "tele", f.shoe.tele.toFixed(2), "notice", f.shoe.notice.toFixed(2), "dist", Math.hypot(b.x - f.shoe.x, b.y - f.shoe.y).toFixed(0), "speed", Math.hypot(b.vel().x, b.vel().y).toFixed(0), "aim", JSON.stringify(b.intent)); last = f.shoe; } }
        tot += f.survived;
      }
      out.push([sp.name, (tot / N).toFixed(1)]);
    }
    console.log("[stompsim] " + out.sort((a, b) => b[1] - a[1]).map((r) => `${r[0]}=${r[1]}`).join(" | "));
    return;
  }
  if (params.has("speciessim")) {
    // how often each purebred wins a 6-bug brawl (1.00 = average)
    // add &sumo for 1-on-1 sumo bouts instead (1.00 = average there too)
    const sumo = params.has("sumo"), race = params.get("race"), n = sumo ? 2 : race ? 4 : 6;
    const rounds = Number(params.get("speciessim")) || 120, seen = {}, won = {}, [W, H] = arenaSize(n);
    for (let r = 0; r < rounds; r++) {
      const bugs = Array.from({ length: n }, () => randomSpeciesBug());
      const hunt = race === "hunt";
      const f = new Fight(eventMap(hunt ? { hunt } : { sumo, race }, n), bugs, { quiet: true, sumo, race: hunt ? null : race, hunt, prey: hunt ? crickets() : null });
      while (!f.over) f.step(1 / 120);
      (S.simT ||= []).push(f.t);
      bugs.forEach((b, i) => { const k = archetype(b.genes); seen[k] = (seen[k] || 0) + 1; if (i === f.result.winner) won[k] = (won[k] || 0) + 1; });
    }
    console.log("[speciessim] average length " + (S.simT.reduce((a, b) => a + b, 0) / S.simT.length).toFixed(1) + "s");
    console.log("[speciessim] " + Object.keys(seen).map((k) => [k, ((won[k] || 0) / seen[k] * n).toFixed(2), seen[k]]).sort((a, b) => b[1] - a[1]).map((r) => `${r[0]}=${r[1]}(${r[2]})`).join(" | "));
    return;
  }
  if (params.has("roster")) {
    // a lineup of every species, for checking the art (?roster)
    const o = el("div", "overlay"), m = el("div", "modal wide"), row = el("div", "choices");
    for (const sp of D.species) { const c = el("div", "icard"); c.appendChild(portrait(speciesBug(sp.id), 110)); c.appendChild(el("b", "", sp.name)); row.appendChild(c); }
    m.appendChild(row); o.appendChild(m); ui.appendChild(o);
    return;
  }
  loadSave();
  if (AUTO) resetSave();
  migrate();
  if (params.has("watch")) {
    S.watchList = params.get("watch").split(",");
    S.sbCfg = { n: S.watchList.length, mine: false, evolve: false }; S.sbStats = { rounds: 0, seen: {}, won: {} };
    S.sandbox = { round: 0 }; sandboxRound(); return;
  }
  showTitle();
}
boot();
