import { D, T, I, BY_SLOT, loadData } from "./data.js";
import { save, loadSave, writeSave } from "./save.js";
import { newGenome, wildGenome, breed, stats, role, shapeCells, mutateSlot, resizeCells, cellTarget, rarityOf } from "./genome.js";
import { drawBlob, portrait, blobRadius } from "./drawblob.js";
import { genMap, Fight, makeFighter, drawArena, arenaView, screenToWorld, drawObstacle, mapBackground } from "./arena.js";
import { initAudio, sfx, setMuted, isMuted, suspend } from "./audio.js";
import { rnd, rint, pick, chance, weighted, shuffle, clamp } from "./rng.js";

const cv = document.getElementById("world");
const ctx = cv.getContext("2d");
const ui = document.getElementById("ui");
const ghost = document.getElementById("ghost");
const toastEl = document.getElementById("toast");
const params = new URLSearchParams(location.search);
const AUTO = params.has("auto");
const log = (...a) => AUTO && console.log("[auto]", ...a);

const S = {
  screen: "boot", t: 0, sel: [], focus: null, tank: new Map(), tankScene: null,
  run: null, fight: null, map: null, view: null, speed: 1, paused: false,
  hold: null, drag: null, releaseArm: null, endTimer: 0, autoT: 0, autoRuns: 0,
  bubbles: [], hover: null,
};
let W = 0, H = 0, DPR = 1;

// ---------------------------------------------------------------- helpers
function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}
function btn(label, cls, fn, disabled = false) {
  const b = el("button", cls, label);
  b.disabled = disabled;
  b.addEventListener("click", (e) => { e.stopPropagation(); sfx("click"); fn(); });
  return b;
}
let toastT = 0;
function toast(msg, secs = 2.6) { toastEl.innerHTML = msg; toastEl.classList.add("on"); toastT = secs; }
const rcls = (r) => "r" + r;
const tname = (id) => `<span class="${rcls(T[id].rarity)}">${T[id].name}</span>`;

function traitLine(g) {
  return D.config.slots.map((s) => tname(g[s])).join(" · ");
}
function statGrid(st) {
  return `<div class="stats">
    <span>Life <b>${st.maxHp}</b></span><span>Dmg <b>${st.dmg.toFixed(1)}</b></span>
    <span>Armor <b>${st.armor}</b></span><span>Speed <b>${Math.round(st.speed)}</b></span>
    <span>Mass <b>${st.mass.toFixed(1)}</b></span><span>Reach <b>${st.reach}</b></span>
    ${st.thorns ? `<span>Thorns <b>${st.thorns}</b></span>` : ""}${st.poison ? `<span>Poison <b>${st.poison}</b></span>` : ""}
    ${st.regen ? `<span>Regen <b>${st.regen}</b></span>` : ""}${st.heal ? `<span>Heals <b>${st.heal}</b></span>` : ""}
    ${st.buff ? `<span>Rally <b>+${Math.round(st.buff * 100)}%</b></span>` : ""}
  </div>`;
}
function miniGrid(g) {
  const w = Math.max(...g.cells.map((c) => c[0])) + 1, h = Math.max(...g.cells.map((c) => c[1])) + 1;
  const on = new Set(g.cells.map((c) => c.join(",")));
  const box = el("div", "minigrid");
  box.style.gridTemplateColumns = `repeat(${w}, 9px)`;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) box.appendChild(el("i", on.has(x + "," + y) ? "on" : ""));
  return box;
}

// ---------------------------------------------------------------- tank
function ensureTank() {
  const c = D.config;
  if (!save.started) {
    save.started = true;
    save.food = c.startFood;
    save.blobs = D.starters.map((s) => newGenome({ ...s }));
    writeSave();
  }
  if (save.blobs.length < c.minTankBlobs) {
    const n = c.minTankBlobs - save.blobs.length;
    for (let i = 0; i < n; i++) save.blobs.push(wildGenome(0, false));
    writeSave();
    toast(`${n} stray blob${n > 1 ? "s" : ""} wandered into your tank.`);
  }
}

function tankArea() { return { x: 12, y: 12, w: W - 380 - 36, h: H - 24 }; }

function syncTankBodies() {
  const a = tankArea();
  const ids = new Set(save.blobs.map((g) => g.id));
  for (const id of [...S.tank.keys()]) if (!ids.has(id)) S.tank.delete(id);
  for (const g of save.blobs) if (!S.tank.has(g.id)) {
    S.tank.set(g.id, { x: a.x + rnd(60, a.w - 60), y: a.y + rnd(60, a.h - 60), vx: 0, vy: 0, facing: rnd(0, 6.28), wob: rnd(0, 10), gx: 0, gy: 0, gT: 0 });
  }
}

function buildTankScene() {
  const a = tankArea();
  const sc = { seed: 4242, W: Math.max(200, a.w), H: Math.max(200, a.h), obstacles: [], deco: [] };
  const r = () => Math.random();
  for (let i = 0; i < 90; i++) sc.deco.push({ x: r() * sc.W, y: r() * sc.H, r: 1.5 + r() * 4, k: Math.floor(r() * 4), a: r() * 6 });
  for (let i = 0; i < 18; i++) sc.deco.push({ plant: true, x: i % 2 ? sc.W - 6 - r() * 20 : 6 + r() * 20, y: 30 + r() * (sc.H - 60), h: 20 + r() * 30, hue: 90 + r() * 50, a: r() * 6 });
  const rocks = [[0.18, 0.25, 40], [0.8, 0.7, 50], [0.55, 0.2, 26], [0.3, 0.8, 32]];
  for (const [fx, fy, rr] of rocks) sc.obstacles.push({ kind: "circle", type: "rock", color: "#7d7468", x: fx * sc.W, y: fy * sc.H, r: rr, pts: Array.from({ length: 11 }, () => 0.85 + r() * 0.2), rot: r() * 6 });
  sc.obstacles.push({ kind: "circle", type: "coral", color: "#e0705f", x: 0.62 * sc.W, y: 0.55 * sc.H, r: 30, rot: 1 });
  sc.bg = mapBackground(sc, DPR);
  sc.ox = a.x; sc.oy = a.y;
  S.tankScene = sc;
}

function updateTank(dt) {
  const sc = S.tankScene; if (!sc) return;
  for (const g of save.blobs) {
    const b = S.tank.get(g.id); if (!b) continue;
    const r = blobRadius(g) * 1.3;
    b.gT -= dt;
    if (b.gT <= 0) { b.gT = rnd(2, 6); b.gx = sc.ox + rnd(50, sc.W - 50); b.gy = sc.oy + rnd(50, sc.H - 50); }
    const dx = b.gx - b.x, dy = b.gy - b.y, d = Math.hypot(dx, dy);
    const sp = 22 + (T[g.loco].speed - g.size * 5) * 0.3;
    if (d > 10) { b.vx += (dx / d) * sp * 2 * dt; b.vy += (dy / d) * sp * 2 * dt; }
    b.vx *= 1 - 2 * dt; b.vy *= 1 - 2 * dt;
    b.x += b.vx * dt; b.y += b.vy * dt;
    for (const o of sc.obstacles) {
      const ox = b.x - (o.x + sc.ox), oy = b.y - (o.y + sc.oy), od = Math.hypot(ox, oy) || 1;
      if (od < o.r + r) { b.x += (ox / od) * (o.r + r - od); b.y += (oy / od) * (o.r + r - od); b.gT = 0; }
    }
    b.x = clamp(b.x, sc.ox + r, sc.ox + sc.W - r); b.y = clamp(b.y, sc.oy + r, sc.oy + sc.H - r);
    if (Math.hypot(b.vx, b.vy) > 4) {
      const fa = Math.atan2(b.vy, b.vx);
      const df = ((fa - b.facing + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      b.facing += df * Math.min(1, dt * 4);
    }
    b.wob += dt;
  }
  // blobs nudge each other apart
  const L = save.blobs.map((g) => [g, S.tank.get(g.id)]).filter((x) => x[1]);
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const [ga, a] = L[i], [gb, b] = L[j];
    const min = (blobRadius(ga) + blobRadius(gb)) * 1.3 + 6;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
    if (d < min) { const p = (min - d) / 2; a.x -= (dx / d) * p; a.y -= (dy / d) * p; b.x += (dx / d) * p; b.y += (dy / d) * p; }
  }
}

function drawTank() {
  const sc = S.tankScene; if (!sc) return;
  ctx.save();
  ctx.fillStyle = "rgba(200,235,255,0.25)";
  ctx.beginPath(); ctx.roundRect(sc.ox - 8, sc.oy - 8, sc.W + 16, sc.H + 16, 18); ctx.fill();
  ctx.beginPath(); ctx.roundRect(sc.ox, sc.oy, sc.W, sc.H, 12); ctx.clip();
  ctx.drawImage(sc.bg, sc.ox, sc.oy, sc.W, sc.H);
  ctx.translate(sc.ox, sc.oy);
  for (const d of sc.deco) if (d.plant) {
    ctx.strokeStyle = `hsl(${d.hue},45%,32%)`; ctx.lineWidth = 3; ctx.lineCap = "round";
    for (let k = 0; k < 3; k++) {
      const sway = Math.sin(S.t * 1.3 + d.a + k) * 6, dir = d.x < sc.W / 2 ? 1 : -1;
      ctx.beginPath(); ctx.moveTo(d.x, d.y + k * 4);
      ctx.quadraticCurveTo(d.x + dir * d.h * 0.5, d.y + k * 4 - 6 + sway, d.x + dir * d.h + sway, d.y + k * 5 - 4); ctx.stroke();
    }
  }
  for (const o of sc.obstacles) drawObstacle(ctx, o);
  ctx.translate(-sc.ox, -sc.oy);
  const sorted = save.blobs.slice().sort((a, b) => (S.tank.get(a.id)?.y || 0) - (S.tank.get(b.id)?.y || 0));
  for (const g of sorted) {
    const b = S.tank.get(g.id); if (!b) continue;
    const selIdx = S.sel.indexOf(g.id);
    drawBlob(ctx, g, { x: b.x, y: b.y, scale: 1.3, t: b.wob, facing: b.facing, moving: Math.min(1, Math.hypot(b.vx, b.vy) / 20), team: selIdx >= 0 ? "me" : null });
    if (selIdx >= 0 || S.hover === g.id || S.focus === g.id) {
      ctx.font = "bold 14px system-ui"; ctx.textAlign = "center";
      ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,.6)";
      const ty = b.y - blobRadius(g) * 1.3 - 22;
      ctx.strokeText(g.name, b.x, ty); ctx.fillStyle = "#fff"; ctx.fillText(g.name, b.x, ty);
    }
  }
  // bubbles from hatching
  for (const p of S.bubbles) {
    ctx.strokeStyle = `rgba(220,250,255,${1 - p.t / p.life})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.stroke();
  }
  // glass shine
  const gl = ctx.createLinearGradient(sc.ox, sc.oy, sc.ox + sc.W, sc.oy + sc.H);
  gl.addColorStop(0, "rgba(255,255,255,0.12)"); gl.addColorStop(0.35, "rgba(255,255,255,0)"); gl.addColorStop(1, "rgba(255,255,255,0.05)");
  ctx.fillStyle = gl; ctx.fillRect(sc.ox, sc.oy, sc.W, sc.H);
  ctx.restore();
}

function toggleSel(id) {
  const i = S.sel.indexOf(id);
  if (i >= 0) S.sel.splice(i, 1);
  else { S.sel.push(id); if (S.sel.length > D.config.teamSize) S.sel.shift(); }
  S.focus = id;
  S.releaseArm = null;
  sfx("click");
  renderTankUI();
}

function showTank() {
  S.screen = "tank";
  S.run = null; S.fight = null;
  ensureTank();
  S.sel = S.sel.filter((id) => save.blobs.some((g) => g.id === id));
  buildTankScene();
  syncTankBodies();
  renderTankUI();
}

function renderTankUI() {
  const c = D.config;
  ui.innerHTML = "";
  const p = el("div", "panel");
  p.appendChild(el("h1", "", "Brood Brawl"));
  p.appendChild(el("div", "row", `<span class="food">Food: ${save.food}</span><span class="muted">Tank ${save.blobs.length}/${c.tankCapacity}</span><span class="spacer"></span><span class="muted">Runs ${save.runs} · Best ${save.bestWins} wins</span>`));
  p.appendChild(el("div", "muted", "Pick 2 blobs to breed them (1 food). Pick up to 3 to take on a run. Blobs that die on runs are gone for good."));
  const list = el("div", "bloblist");
  for (const g of save.blobs) {
    const card = el("div", "bcard" + (S.sel.includes(g.id) ? " sel" : ""));
    if (S.sel.includes(g.id)) card.appendChild(el("span", "badge", S.sel.indexOf(g.id) + 1));
    card.appendChild(portrait(g, 58));
    card.appendChild(el("div", "nm " + rcls(rarityOf(g)), g.name));
    card.appendChild(el("div", "muted", `${role(g)} · size ${g.size}`));
    card.addEventListener("click", () => toggleSel(g.id));
    card.addEventListener("mouseenter", () => (S.hover = g.id));
    card.addEventListener("mouseleave", () => (S.hover = null));
    list.appendChild(card);
  }
  p.appendChild(list);
  const det = el("div", "detail");
  const fg = save.blobs.find((g) => g.id === S.focus) || save.blobs.find((g) => g.id === S.sel[S.sel.length - 1]);
  if (fg) {
    const st = stats(fg);
    det.innerHTML = `<h2 class="${rcls(rarityOf(fg))}">${fg.name} <span class="muted">gen ${fg.gen} · ${role(fg, st)}${fg.wild ? " · wild-born" : ""}</span></h2>
      ${fg.parents.length ? `<div class="muted">Child of ${fg.parents.join(" & ")}</div>` : ""}
      <div class="traits">${c.slots.map((s) => `<div><span class="slot">${c.slotNames[s]}</span>${tname(fg[s])} <span class="muted">${T[fg[s]].desc}</span></div>`).join("")}</div>
      ${statGrid(st)}<div class="muted" style="margin-top:6px">Body: size ${fg.size}, ${fg.cells.length} item spaces</div>`;
    det.appendChild(miniGrid(fg));
  } else det.innerHTML = `<div class="muted">Click a blob to see its genes.</div>`;
  p.appendChild(det);

  const row = el("div", "row");
  const canBreed = S.sel.length === 2 && save.food >= c.breedCost && save.blobs.length < c.tankCapacity;
  row.appendChild(btn(`Breed (${c.breedCost} food)`, "alt", doBreed, !canBreed));
  const relLabel = S.releaseArm && S.releaseArm === S.focus ? "Really release?" : "Release";
  row.appendChild(btn(relLabel, "red", doRelease, !(S.focus && save.blobs.length > 1)));
  row.appendChild(el("span", "spacer"));
  row.appendChild(btn(isMuted() ? "Sound off" : "Sound on", "alt", () => { setMuted(!isMuted()); renderTankUI(); }));
  p.appendChild(row);
  let hint = "";
  if (S.sel.length === 2 && save.food < c.breedCost) hint = "Not enough food. Win rounds on runs to earn more.";
  else if (S.sel.length === 2 && save.blobs.length >= c.tankCapacity) hint = "The tank is full. Release a blob first.";
  if (hint) p.appendChild(el("div", "muted", hint));
  const go = btn(S.sel.length ? `Start run with ${S.sel.length} blob${S.sel.length > 1 ? "s" : ""}` : "Pick blobs for a run", "big", startRun, S.sel.length < 1);
  p.appendChild(go);
  const cr = el("div", "row");
  cr.appendChild(el("span", "spacer"));
  const cb = el("a", "muted", "Credits"); cb.style.cursor = "pointer"; cb.addEventListener("click", showCredits);
  cr.appendChild(cb);
  p.appendChild(cr);
  ui.appendChild(p);
}

function doBreed() {
  const [a, b] = S.sel.map((id) => save.blobs.find((g) => g.id === id));
  if (!a || !b) return;
  save.food -= D.config.breedCost;
  const kid = breed(a, b);
  save.blobs.push(kid);
  save.born = (save.born || 0) + 1;
  writeSave();
  const ba = S.tank.get(a.id), bb = S.tank.get(b.id);
  syncTankBodies();
  const kb = S.tank.get(kid.id);
  if (ba && bb && kb) { kb.x = (ba.x + bb.x) / 2; kb.y = (ba.y + bb.y) / 2; }
  for (let i = 0; i < 14; i++) S.bubbles.push({ x: kb.x + rnd(-20, 20), y: kb.y + rnd(-20, 20), r: rnd(3, 8), t: 0, life: rnd(0.6, 1.3), vy: -rnd(20, 50) });
  sfx("bubble");
  const muts = (kid.mutated || []).map((s) => `${D.config.slotNames[s]} → ${tname(kid[s])}`);
  toast(`<b>${kid.name}</b> hatched! Gen ${kid.gen}, size ${kid.size}.` + (muts.length ? `<br>Mutation: ${muts.join(", ")}` : ""), 3.5);
  S.focus = kid.id;
  S.sel = [];
  log("bred", kid.name, kid.weapon, kid.armor, kid.loco, kid.organ);
  renderTankUI();
}

function doRelease() {
  if (!S.focus) return;
  if (S.releaseArm !== S.focus) { S.releaseArm = S.focus; renderTankUI(); return; }
  const g = save.blobs.find((x) => x.id === S.focus);
  save.blobs = save.blobs.filter((x) => x.id !== S.focus);
  S.sel = S.sel.filter((id) => id !== S.focus);
  S.focus = null; S.releaseArm = null;
  writeSave(); syncTankBodies();
  toast(`${g?.name ?? "The blob"} was released into the wild.`);
  renderTankUI();
}

function showCredits() {
  const o = el("div", "overlay");
  const m = el("div", "modal");
  m.innerHTML = `<h2>Credits</h2><div class="credits">
    <p>Game design and code made for Brood Brawl. Creatures, sound effects and arenas are drawn and made in code.</p></div>`;
  m.appendChild(btn("Close", "", () => o.remove()));
  o.appendChild(m);
  o.addEventListener("click", (e) => { if (e.target === o) o.remove(); });
  ui.appendChild(o);
}

// ---------------------------------------------------------------- run
function startRun() {
  const team = S.sel.map((id) => save.blobs.find((g) => g.id === id)).filter(Boolean);
  if (!team.length) return;
  S.run = {
    team: team.map((g, i) => ({ g, items: [], dx: 0, dy: 0, slot: i })),
    round: 1, wins: 0, losses: 0, gold: D.config.startGold,
    shop: [], found: [], food: 0, dead: [], rival: pick(D.config.rivalNames),
  };
  placeDefaults();
  rollShop();
  newRound();
  log("run start", team.map((g) => g.name).join(","));
  showShop();
}

function placeDefaults() {
  const c = D.config;
  const n = S.run.team.length;
  S.run.team.forEach((m, i) => {
    m.dx = c.arenaW * ((i + 1) / (n + 1));
    m.dy = c.deployTop + (c.arenaH - c.deployTop) * 0.45;
  });
}

function newRound() {
  const r = S.run;
  r.map = genMap(Math.floor(Math.random() * 1e9));
  r.rival = pick(D.config.rivalNames);
  r.foes = genFoes(r.round);
}

function traitOfRarity(slot, rar) {
  let rows = BY_SLOT[slot].filter((t) => t.rarity === rar);
  if (!rows.length) rows = BY_SLOT[slot];
  return pick(rows).id;
}

function genFoes(round) {
  const c = D.config;
  const foes = [];
  const n = round === 1 ? 2 : 3;
  let budget = Math.floor((c.startGold + c.goldPerRound * (round - 1)) * (0.75 + 0.05 * round) + (round > 3 ? 4 : 0));
  for (let i = 0; i < n; i++) {
    const o = { size: clamp(rint(1, 2) + Math.floor(round / 3), 1, 5), gen: round };
    for (const s of c.slots) {
      const roll = Math.random();
      const p3 = 0.0 + 0.035 * (round - 1), p2 = 0.1 + 0.08 * round;
      o[s] = traitOfRarity(s, roll < p3 ? 3 : roll < p3 + p2 ? 2 : 1);
    }
    o.hue = rint(0, 359);
    foes.push({ g: newGenome(o), items: [], slot: i });
  }
  let fails = 0;
  while (budget > 1 && fails < 30) {
    const choices = D.items.filter((it) => it.cost <= budget && it.rarity <= 1 + Math.floor(round / 2));
    if (!choices.length) break;
    const it = pick(choices);
    const m = pick(foes);
    const spot = findSpot(m, it.id);
    if (!spot) { fails++; continue; }
    m.items.push({ id: it.id, x: spot.x, y: spot.y, rot: spot.rot, uid: Math.random() });
    budget -= it.cost;
  }
  foes.forEach((m, i) => {
    m.dx = c.arenaW * ((i + 1) / (n + 1)) + rnd(-40, 40);
    m.dy = c.enemyBottom * rnd(0.35, 0.65);
  });
  return foes;
}

// grid fitting
function occupied(m, skipUid) {
  const occ = new Set();
  for (const p of m.items) {
    if (p.uid === skipUid) continue;
    for (const [x, y] of shapeCells(p.id, p.rot)) occ.add((p.x + x) + "," + (p.y + y));
  }
  return occ;
}
function fits(m, id, rot, ox, oy, skipUid) {
  const body = new Set(m.g.cells.map((c) => c.join(",")));
  const occ = occupied(m, skipUid);
  return shapeCells(id, rot).every(([x, y]) => { const k = (ox + x) + "," + (oy + y); return body.has(k) && !occ.has(k); });
}
function findSpot(m, id) {
  const opts = [];
  for (let rot = 0; rot < 4; rot++) for (const [cx, cy] of m.g.cells) {
    const sc = shapeCells(id, rot);
    const ox = cx - sc[0][0], oy = cy - sc[0][1];
    if (fits(m, id, rot, ox, oy)) opts.push({ x: ox, y: oy, rot });
  }
  return opts.length ? pick(opts) : null;
}
function refit(m) {
  const keep = [];
  const old = m.items; m.items = [];
  for (const p of old) {
    if (fits(m, p.id, p.rot, p.x, p.y)) { m.items.push(p); continue; }
    const s = findSpot(m, p.id);
    if (s) m.items.push({ ...p, ...s });
    else { S.run.gold += I[p.id].cost; keep.push(I[p.id].name); }
  }
  if (keep.length) toast(`No room left for ${keep.join(", ")}: refunded.`);
}

function rollShop() {
  const r = S.run;
  const maxR = r.round >= 5 ? 3 : r.round >= 2 ? 2 : 1;
  const pool = D.items.filter((it) => it.rarity <= maxR);
  r.shop = Array.from({ length: D.config.shopSlots }, () => weighted(pool, (it) => D.config.rarityWeights[it.rarity]).id);
}

// ---------------------------------------------------------------- shop screen
const CPX = 30;

function showShop() {
  S.screen = "shop";
  S.hold = null;
  renderShop();
}

function shapeEl(id, rot, px, color) {
  const box = el("div", "shape");
  const cells = shapeCells(id, rot);
  const w = Math.max(...cells.map((c) => c[0])) + 1, h = Math.max(...cells.map((c) => c[1])) + 1;
  box.style.width = w * px + "px"; box.style.height = h * px + "px";
  for (const [x, y] of cells) {
    const i = el("i");
    i.style.left = x * px + "px"; i.style.top = y * px + "px";
    i.style.width = i.style.height = px - 2 + "px";
    i.style.background = color;
    box.appendChild(i);
  }
  return box;
}

function renderShop() {
  const r = S.run, c = D.config;
  ui.innerHTML = "";
  const root = el("div", "shop");
  const top = el("div", "topbar");
  top.innerHTML = `<b>Round ${r.round}/${c.runRounds}</b><span>Wins ${r.wins}</span><span class="gold">Gold ${r.gold}</span>
    <span class="muted">Click an item, then click a creature's body to fit it in. R or right-click turns it. Next up: <b>${r.rival}</b></span>`;
  top.appendChild(el("span", "spacer"));
  root.appendChild(top);

  const team = el("div", "team");
  r.team.forEach((m, mi) => {
    const st = stats(m.g, m.items);
    const card = el("div", "tcard");
    card.appendChild(portrait(m.g, 84));
    card.appendChild(el("div", "nm " + rcls(rarityOf(m.g)), `${m.g.name} <span class="muted">${role(m.g, st)}</span>`));
    card.appendChild(el("div", "traits", traitLine(m.g)));
    card.appendChild(gridEl(m, mi));
    card.insertAdjacentHTML("beforeend", statGrid(st));
    team.appendChild(card);
  });
  root.appendChild(team);

  const row = el("div", "shoprow");
  r.shop.forEach((id, si) => {
    const card = el("div", "sitem" + (id ? "" : " sold") + (id && I[id].cost > r.gold ? " poor" : ""));
    if (id) {
      const it = I[id];
      card.appendChild(el("div", "nm " + rcls(it.rarity), it.name));
      card.appendChild(shapeEl(id, 0, 18, it.color));
      card.appendChild(el("div", "ds", it.desc));
      card.appendChild(el("div", "gold", `${it.cost} gold`));
      card.addEventListener("click", (e) => {
        e.stopPropagation();
        if (it.cost > r.gold) { sfx("bad"); toast("Not enough gold."); return; }
        const hadPlaced = S.hold && S.hold.from !== "shop";
        cancelHold();
        S.hold = { id, rot: 0, from: "shop", si };
        sfx("pickup");
        if (hadPlaced) renderShop();
        drawGhost(e.clientX, e.clientY);
      });
    }
    row.appendChild(card);
  });
  const sell = el("div", "sellzone" + (S.hold && S.hold.from !== "shop" ? " on" : ""), S.hold && S.hold.from !== "shop" ? `Click here to sell for ${Math.floor(I[S.hold.id].cost * c.sellRefund)} gold` : "Pick up a placed item and click here to sell it");
  sell.addEventListener("click", (e) => {
    e.stopPropagation();
    if (!S.hold || S.hold.from === "shop") return;
    r.gold += Math.floor(I[S.hold.id].cost * c.sellRefund);
    S.hold = null; sfx("coin"); hideGhost(); renderShop();
  });
  row.appendChild(sell);
  const col = el("div", "row"); col.style.flexDirection = "column"; col.style.justifyContent = "center";
  col.appendChild(btn(`Reroll (${c.rerollCost})`, "alt", () => {
    if (r.gold < c.rerollCost) { sfx("bad"); return; }
    r.gold -= c.rerollCost; rollShop(); cancelHold(); sfx("coin"); renderShop();
  }, r.gold < c.rerollCost));
  col.appendChild(btn("Ready", "big", () => { cancelHold(); showDeploy(); }));
  row.appendChild(el("span", "spacer"));
  row.appendChild(col);
  root.appendChild(row);
  root.addEventListener("click", () => { if (S.hold) { cancelHold(); renderShop(); } });
  ui.appendChild(root);
  if (S.hold) drawGhost(S.lastX, S.lastY);
}

function gridEl(m, mi) {
  const g = m.g;
  const w = Math.max(...g.cells.map((c) => c[0])) + 1, h = Math.max(...g.cells.map((c) => c[1])) + 1;
  const box = el("div", "grid");
  box.style.width = w * CPX + "px"; box.style.height = h * CPX + "px";
  for (const [x, y] of g.cells) {
    const c = el("div", "cell");
    c.style.left = x * CPX + "px"; c.style.top = y * CPX + "px";
    c.style.width = c.style.height = CPX - 2 + "px";
    c.dataset.m = mi; c.dataset.x = x; c.dataset.y = y;
    box.appendChild(c);
  }
  for (const p of m.items) {
    const it = I[p.id];
    for (const [x, y] of shapeCells(p.id, p.rot)) {
      const pc = el("div", "piece");
      pc.style.left = (p.x + x) * CPX + "px"; pc.style.top = (p.y + y) * CPX + "px";
      pc.style.width = pc.style.height = CPX - 2 + "px";
      pc.style.background = it.color;
      pc.title = `${it.name}: ${it.desc}`;
      pc.dataset.m = mi; pc.dataset.x = p.x + x; pc.dataset.y = p.y + y;
      pc.addEventListener("click", (e) => {
        e.stopPropagation();
        if (S.hold) { tryPlace(mi, p.x + x, p.y + y); return; }
        S.hold = { id: p.id, rot: p.rot, from: { mi, item: p }, ax: x, ay: y };
        m.items = m.items.filter((q) => q !== p);
        sfx("pickup"); renderShop(); drawGhost(e.clientX, e.clientY);
      });
      box.appendChild(pc);
    }
  }
  box.addEventListener("click", (e) => {
    e.stopPropagation();
    const t = e.target.closest(".cell");
    if (t && S.hold) tryPlace(+t.dataset.m, +t.dataset.x, +t.dataset.y);
  });
  return box;
}

function anchor() {
  const sc = shapeCells(S.hold.id, S.hold.rot);
  return sc[0];
}

function tryPlace(mi, cx, cy) {
  const r = S.run, m = r.team[mi], h = S.hold;
  const [ax, ay] = anchor();
  const ox = cx - ax, oy = cy - ay;
  if (!fits(m, h.id, h.rot, ox, oy)) { sfx("bad"); return; }
  if (h.from === "shop") {
    const cost = I[h.id].cost;
    if (cost > r.gold) { sfx("bad"); return; }
    r.gold -= cost; r.shop[h.si] = null;
    sfx("coin");
  } else sfx("place");
  m.items.push({ id: h.id, x: ox, y: oy, rot: h.rot, uid: Math.random() });
  S.hold = null; hideGhost(); renderShop();
}

function cancelHold() {
  const h = S.hold; if (!h) return;
  if (h.from !== "shop") S.run.team[h.from.mi].items.push(h.from.item);
  S.hold = null; hideGhost();
}

function drawGhost(x, y) {
  if (!S.hold || x === undefined) return;
  const it = I[S.hold.id];
  ghost.innerHTML = "";
  const sh = shapeEl(S.hold.id, S.hold.rot, CPX, it.color);
  ghost.appendChild(sh);
  const [ax, ay] = anchor();
  ghost.style.left = x - ax * CPX - CPX / 2 + "px";
  ghost.style.top = y - ay * CPX - CPX / 2 + "px";
  ghost.style.display = "block";
  highlight(x, y);
}
function hideGhost() { ghost.style.display = "none"; ghost.innerHTML = ""; clearHighlight(); }
function clearHighlight() { document.querySelectorAll(".cell.ok,.cell.bad").forEach((c) => c.classList.remove("ok", "bad")); }
function highlight(x, y) {
  clearHighlight();
  if (!S.hold) return;
  const t = document.elementsFromPoint(x, y).find((e) => e.dataset && e.dataset.m !== undefined && (e.classList.contains("cell") || e.classList.contains("piece")));
  if (!t) return;
  const mi = +t.dataset.m, m = S.run.team[mi];
  const [ax, ay] = anchor();
  const ox = +t.dataset.x - ax, oy = +t.dataset.y - ay;
  const ok = fits(m, S.hold.id, S.hold.rot, ox, oy);
  for (const [sx, sy] of shapeCells(S.hold.id, S.hold.rot)) {
    const c = document.querySelector(`.cell[data-m="${mi}"][data-x="${ox + sx}"][data-y="${oy + sy}"]`);
    if (c) c.classList.add(ok ? "ok" : "bad");
  }
}
function rotateHold() {
  if (!S.hold) return;
  S.hold.rot = (S.hold.rot + 1) % 4;
  sfx("click");
  drawGhost(S.lastX, S.lastY);
}

// ---------------------------------------------------------------- deploy
function deployArea() { return { x: 20, y: 20, w: W - 340 - 50, h: H - 40 }; }

function showDeploy() {
  S.screen = "deploy";
  const r = S.run;
  S.deployF = r.team.map((m) => makeFighter(m, "me", m.dx, m.dy));
  S.foeF = r.foes.map((m) => makeFighter(m, "foe", m.dx, m.dy));
  ui.innerHTML = "";
  const side = el("div", "side");
  side.appendChild(el("h2", "", `Round ${r.round}: vs ${r.rival}`));
  side.appendChild(el("div", "muted", "Drag your blobs anywhere in the blue zone. Rocks and logs block movement and spit. Knocking foes into them hurts."));
  for (const m of r.foes) {
    const f = el("div", "foe");
    f.appendChild(portrait(m.g, 48));
    const st = stats(m.g, m.items);
    f.appendChild(el("div", "", `<b>${m.g.name}</b> <span class="muted">${role(m.g, st)}, size ${m.g.size}, ${m.items.length} items</span><br>${traitLine(m.g)}`));
    side.appendChild(f);
  }
  const row = el("div", "row");
  row.appendChild(btn("Back to shop", "alt", showShop));
  row.appendChild(el("span", "spacer"));
  row.appendChild(btn("Fight!", "big", startFight));
  side.appendChild(row);
  ui.appendChild(side);
}

function startFight() {
  const r = S.run;
  r.team.forEach((m, i) => { m.dx = S.deployF[i].x; m.dy = S.deployF[i].y; });
  const mine = r.team.map((m) => makeFighter(m, "me", m.dx, m.dy));
  const foes = r.foes.map((m) => makeFighter(m, "foe", m.dx, m.dy));
  S.fight = new Fight(r.map, mine, foes);
  S.screen = "fight";
  S.endTimer = 0;
  S.paused = false;
  S.speed = AUTO ? 4 : S.speed;
  renderFightHud();
  sfx("hit");
}

function renderFightHud() {
  ui.innerHTML = "";
  const h = el("div", "hud");
  h.innerHTML = `<b id="timer">0</b><span class="muted">Round ${S.run.round} vs ${S.run.rival}</span>`;
  h.appendChild(btn(`Speed ${S.speed}x`, "alt", () => { S.speed = S.speed === 1 ? 2 : S.speed === 2 ? 4 : 1; renderFightHud(); }));
  h.appendChild(btn(S.paused ? "Resume" : "Pause (P)", "alt", () => { setPaused(!S.paused); }));
  ui.appendChild(h);
}

function setPaused(p) {
  S.paused = p;
  if (S.screen === "fight") renderFightHud();
}

function endFight() {
  const r = S.run, f = S.fight;
  const won = f.winner === "me";
  let died = null;
  if (won) { r.wins++; sfx("win"); }
  else {
    r.losses++; sfx("lose");
    const myDeaths = f.deaths.filter((x) => x.team === "me");
    let victim = myDeaths[0];
    if (!victim) victim = f.f.filter((x) => x.team === "me").sort((a, b) => a.hp / a.st.maxHp - b.hp / b.st.maxHp)[0];
    died = victim.member;
    r.team = r.team.filter((m) => m !== died);
    r.dead.push(died.g);
    save.blobs = save.blobs.filter((g) => g.id !== died.g.id);
    save.lost = (save.lost || 0) + 1;
    writeSave();
  }
  log(`round ${r.round} ${won ? "WON" : "LOST"} (${f.reason}, ${f.t.toFixed(1)}s)` + (died ? ` ${died.g.name} died` : ""));
  const o = el("div", "overlay");
  const m = el("div", "modal");
  m.appendChild(el("h1", "", won ? "Victory!" : "Defeat"));
  if (f.reason === "time") m.appendChild(el("div", "muted", "Time ran out: the side with more life left takes it."));
  if (died) {
    m.appendChild(portrait(died.g, 90));
    m.appendChild(el("div", "", `<b>${died.g.name}</b> fell first and is gone from your gene pool for good.`));
  } else {
    const mvp = f.f.filter((x) => x.team === "me").sort((a, b) => (b.dealt || 0) - (a.dealt || 0))[0];
    if (mvp) m.appendChild(el("div", "", `Top damage: <b>${mvp.g.name}</b> with ${Math.round(mvp.dealt || 0)}.`));
  }
  const over = !r.team.length || r.wins >= D.config.runRounds;
  m.appendChild(btn(over ? "See results" : won ? "Choose a reward" : "Next round", "big", () => {
    if (over) return endRun();
    if (won) return showReward();
    nextRound();
  }));
  o.appendChild(m);
  ui.innerHTML = ""; ui.appendChild(o);
}

function nextRound() {
  const r = S.run, c = D.config;
  r.round++;
  r.gold += c.goldPerRound;
  rollShop();
  newRound();
  showShop();
}

function showReward() {
  const r = S.run;
  r.gold += D.config.winBonusGold;
  const pool = shuffle(D.events);
  const picks = [];
  while (picks.length < 3 && pool.length) {
    const e = weighted(pool, (x) => x.weight);
    picks.push(e); pool.splice(pool.indexOf(e), 1);
  }
  S.screen = "reward";
  ui.innerHTML = "";
  const o = el("div", "overlay"), m = el("div", "modal");
  m.appendChild(el("h2", "", "Something on the trail..."));
  m.appendChild(el("div", "muted", `+${D.config.winBonusGold} gold for winning. Pick one:`));
  const ch = el("div", "choices");
  for (const e of picks) {
    const c = el("div", "choice", `<b>${e.name}</b><span>${e.desc}</span>`);
    c.addEventListener("click", () => { sfx("click"); chooseEvent(e); });
    ch.appendChild(c);
  }
  m.appendChild(ch);
  o.appendChild(m); ui.appendChild(o);
  S.rewardPicks = picks;
}

function chooseEvent(e) {
  const r = S.run;
  if (e.target === "pick") return pickMember(e, (m) => { applyEvent(e, m); });
  applyEvent(e, null);
}

function pickMember(e, fn) {
  ui.innerHTML = "";
  const o = el("div", "overlay"), m = el("div", "modal");
  m.appendChild(el("h2", "", e.name));
  m.appendChild(el("div", "muted", "Which blob?"));
  const ch = el("div", "choices");
  S.run.team.forEach((mem) => {
    const c = el("div", "choice");
    c.appendChild(portrait(mem.g, 70));
    c.insertAdjacentHTML("beforeend", `<b>${mem.g.name}</b><span>${traitLine(mem.g)}</span>`);
    c.addEventListener("click", () => { sfx("click"); fn(mem); });
    ch.appendChild(c);
  });
  m.appendChild(ch);
  o.appendChild(m); ui.appendChild(o);
  S.pickFn = fn;
}

function applyEvent(e, m) {
  const r = S.run, c = D.config;
  let msg = "";
  if (e.effect === "wild") {
    const g = wildGenome(r.round, true);
    if (r.team.length < c.teamSize) {
      const mem = { g, items: [], slot: r.team.length, dx: c.arenaW / 2, dy: c.deployTop + 120 };
      r.team.push(mem);
      msg = `<b>${g.name}</b> joined your team! (${traitLine(g)})`;
    } else {
      r.found.push(g);
      msg = `<b>${g.name}</b> will follow you home to the tank. (${traitLine(g)})`;
    }
  } else if (e.effect === "mutate" || e.effect === "raremutate") {
    const slot = e.slot === "any" ? pick(c.slots) : e.slot;
    const before = m.g[slot];
    const t = mutateSlot(m.g, slot, e.effect === "raremutate" ? 1.5 : 0);
    msg = `${m.g.name}'s ${c.slotNames[slot].toLowerCase()}: ${T[before].name} → ${tname(t.id)}`;
  } else if (e.effect === "grow") {
    if (m.g.size >= 5) { m.g.cells = resizeCells(m.g.cells, m.g.cells.length + 2); msg = `${m.g.name} is already huge, so it grew 2 more item spaces instead.`; }
    else { m.g.size++; m.g.cells = resizeCells(m.g.cells, m.g.cells.length + c.cellsPerSize); msg = `${m.g.name} grew to size ${m.g.size}!`; }
    refit(m);
  } else if (e.effect === "cells") {
    m.g.cells = resizeCells(m.g.cells, Math.min(c.gridMax * c.gridMax, m.g.cells.length + e.value));
    refit(m);
    msg = `${m.g.name} now has ${m.g.cells.length} item spaces.`;
  } else if (e.effect === "gold") { r.gold += e.value; msg = `+${e.value} gold.`; }
  else if (e.effect === "food") { r.food += e.value; msg = `+${e.value} food to bring home.`; }
  writeSave();
  sfx("bubble");
  toast(msg, 3.5);
  log("event", e.id, msg.replace(/<[^>]+>/g, ""));
  nextRound();
}

function endRun() {
  const r = S.run, c = D.config;
  const clear = r.wins >= c.runRounds;
  const food = r.food + r.wins * c.foodPerWin + (clear ? c.foodClearBonus : 0);
  save.food += food;
  save.runs = (save.runs || 0) + 1;
  save.bestWins = Math.max(save.bestWins || 0, r.wins);
  const home = [];
  const lostWild = [];
  for (const m of r.team) if (!save.blobs.some((g) => g.id === m.g.id)) (save.blobs.length < c.tankCapacity ? (save.blobs.push(m.g), home) : lostWild).push(m.g);
  for (const g of r.found) (save.blobs.length < c.tankCapacity ? (save.blobs.push(g), home) : lostWild).push(g);
  writeSave();
  log("run over", r.wins, "wins", food, "food");
  S.screen = "runover";
  ui.innerHTML = "";
  const o = el("div", "overlay"), m = el("div", "modal");
  m.appendChild(el("h1", "", clear ? "Champions!" : "Run over"));
  m.appendChild(el("div", "", `${r.wins} win${r.wins === 1 ? "" : "s"} · <span class="food">+${food} food</span>`));
  if (r.dead.length) m.appendChild(el("div", "muted", `Lost for good: ${r.dead.map((g) => g.name).join(", ")}`));
  if (home.length) m.appendChild(el("div", "", `New in your tank: ${home.map((g) => `<b>${g.name}</b>`).join(", ")}`));
  if (lostWild.length) m.appendChild(el("div", "muted", `No room in the tank for ${lostWild.map((g) => g.name).join(", ")}.`));
  m.appendChild(btn("Back to the tank", "big", () => { S.sel = []; showTank(); }));
  o.appendChild(m); ui.appendChild(o);
}

// ---------------------------------------------------------------- input
cv.addEventListener("pointerdown", (e) => {
  initAudio();
  if (S.screen === "tank") {
    for (const g of save.blobs.slice().reverse()) {
      const b = S.tank.get(g.id);
      if (b && Math.hypot(e.clientX - b.x, e.clientY - b.y) < blobRadius(g) * 1.5) { toggleSel(g.id); return; }
    }
  } else if (S.screen === "deploy") {
    const p = screenToWorld(S.view, e.clientX, e.clientY);
    for (const f of S.deployF) if (Math.hypot(p.x - f.x, p.y - f.y) < f.st.radius + 10) { S.drag = f; cv.setPointerCapture(e.pointerId); sfx("pickup"); return; }
  } else if (S.screen === "fight" && S.paused) setPaused(false);
});
cv.addEventListener("pointermove", (e) => {
  if (S.screen === "tank") {
    S.hover = null;
    for (const g of save.blobs) { const b = S.tank.get(g.id); if (b && Math.hypot(e.clientX - b.x, e.clientY - b.y) < blobRadius(g) * 1.5) S.hover = g.id; }
    cv.style.cursor = S.hover ? "pointer" : "default";
  }
  if (S.screen === "deploy" && S.drag) {
    const c = D.config, p = screenToWorld(S.view, e.clientX, e.clientY), r = S.drag.st.radius;
    S.drag.x = clamp(p.x, r, c.arenaW - r);
    S.drag.y = clamp(p.y, c.deployTop + r, c.arenaH - r);
    for (const o of S.run.map.obstacles) {
      if (o.kind !== "circle") continue;
      const dx = S.drag.x - o.x, dy = S.drag.y - o.y, d = Math.hypot(dx, dy) || 1;
      if (d < o.r + r) { S.drag.x = o.x + (dx / d) * (o.r + r); S.drag.y = o.y + (dy / d) * (o.r + r); }
    }
  }
});
cv.addEventListener("pointerup", () => { if (S.drag) sfx("place"); S.drag = null; });
window.addEventListener("pointermove", (e) => {
  S.lastX = e.clientX; S.lastY = e.clientY;
  if (S.hold) drawGhost(e.clientX, e.clientY);
});
window.addEventListener("pointerdown", () => initAudio(), { capture: true });
window.addEventListener("contextmenu", (e) => { e.preventDefault(); if (S.hold) rotateHold(); });
window.addEventListener("wheel", (e) => { if (S.hold) rotateHold(); }, { passive: true });
window.addEventListener("keydown", (e) => {
  if (e.key === "r" || e.key === "R") rotateHold();
  if ((e.key === "p" || e.key === "P") && S.screen === "fight") setPaused(!S.paused);
  if (e.key === "m" || e.key === "M") { setMuted(!isMuted()); if (S.screen === "tank") renderTankUI(); }
});
window.addEventListener("blur", () => { if (S.screen === "fight" && !AUTO) setPaused(true); suspend(true); });
window.addEventListener("focus", () => suspend(false));
document.addEventListener("visibilitychange", () => suspend(document.hidden));

function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.floor(W * DPR); cv.height = Math.floor(H * DPR);
  if (S.screen === "tank") { buildTankScene(); syncTankBodies(); }
}
window.addEventListener("resize", resize);

// ---------------------------------------------------------------- frame
let last = performance.now(), acc = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  S.t += dt;
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) toastEl.classList.remove("on"); }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#1b4644"); bg.addColorStop(1, "#0f2727");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

  for (const p of S.bubbles) { p.t += dt; p.y += p.vy * dt; }
  S.bubbles = S.bubbles.filter((p) => p.t < p.life);

  if (S.screen === "tank" || S.screen === "title") { updateTank(dt); drawTank(); }
  else if (S.screen === "shop" || S.screen === "reward" || S.screen === "runover") drawBackdrop();
  else if (S.screen === "deploy") {
    S.view = arenaView(W, H, S.run.map, deployArea());
    drawArena(ctx, S.run.map, S.view, S.t, { zones: true, fighters: [...S.deployF, ...S.foeF], dpr: DPR, ghost: S.drag });
  } else if (S.screen === "fight") {
    const f = S.fight;
    S.view = arenaView(W, H, S.run.map, { x: 20, y: 70, w: W - 40, h: H - 90 });
    if (!S.paused) {
      const slow = f.over ? 0.25 : 1;
      acc += dt * S.speed * slow;
      let n = 0;
      while (acc >= 1 / 60 && n++ < 16) { f.step(1 / 60); acc -= 1 / 60; }
      if (f.over && !f.ended) { S.endTimer += dt; if (S.endTimer > 1.4) { f.ended = true; endFight(); } }
    }
    drawArena(ctx, S.run.map, S.view, S.t, { fight: f, dpr: DPR, shake: f.shake });
    const tm = document.getElementById("timer");
    if (tm) tm.textContent = Math.max(0, Math.ceil(D.config.fightSeconds - f.t)) + "s";
    if (S.paused) {
      ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#fff"; ctx.font = "bold 40px system-ui"; ctx.textAlign = "center";
      ctx.fillText("Paused", W / 2, H / 2); ctx.font = "18px system-ui"; ctx.fillText("Press P or click to resume", W / 2, H / 2 + 34);
    }
  }
  if (AUTO) autopilot(dt);
  requestAnimationFrame(frame);
}

function drawBackdrop() {
  for (let i = 0; i < 30; i++) {
    const x = ((i * 137.5) % 1) * W + ((i * 97) % W), y = H - ((S.t * (20 + (i % 7) * 8) + i * 83) % (H + 40));
    ctx.strokeStyle = "rgba(200,240,255,0.15)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x % W, y, 3 + (i % 5) * 2, 0, 6.283); ctx.stroke();
  }
}

// ---------------------------------------------------------------- title
function showTitle() {
  S.screen = "title";
  ensureTank(); buildTankScene(); syncTankBodies();
  ui.innerHTML = "";
  const o = el("div", "overlay title"), m = el("div", "modal");
  m.appendChild(el("h1", "", "Brood Brawl"));
  m.appendChild(el("div", "", "Breed a tank full of blobs. Grow claws, shells and stingers. Stuff them with gear and send three into the pit."));
  m.appendChild(el("div", "muted", "Blobs that fall in battle are gone from your gene pool for good."));
  m.appendChild(btn(save.runs || save.born ? "Continue" : "Start", "big", () => { initAudio(); showTank(); }));
  o.appendChild(m); ui.appendChild(o);
}

// ---------------------------------------------------------------- test autopilot (?auto)
function autopilot(dt) {
  S.autoT += dt;
  if (S.autoT < 0.6) return;
  S.autoT = 0;
  const click = (sel) => { const b = [...document.querySelectorAll(sel)].find((x) => !x.disabled); if (b) b.click(); return !!b; };
  if (S.screen === "title") { click(".modal button"); return; }
  if (S.screen === "tank") {
    if (S.autoRuns >= 3) return;
    if (save.food >= 1 && save.blobs.length >= 2 && save.blobs.length < D.config.tankCapacity && !S.autoBred) {
      S.sel = save.blobs.slice(0, 2).map((g) => g.id); doBreed(); S.autoBred = true; return;
    }
    S.autoBred = false;
    S.sel = save.blobs.slice().sort((a, b) => stats(b).maxHp - stats(a).maxHp).slice(0, 3).map((g) => g.id);
    S.autoRuns++;
    startRun(); return;
  }
  if (S.screen === "shop") {
    const r = S.run;
    for (let k = 0; k < 6; k++) {
      const afford = r.shop.map((id, si) => ({ id, si })).filter((x) => x.id && I[x.id].cost <= r.gold);
      if (!afford.length) break;
      const { id, si } = pick(afford);
      const m = pick(r.team);
      const spot = findSpot(m, id);
      if (!spot) { r.shop[si] = null; continue; }
      r.gold -= I[id].cost; r.shop[si] = null;
      m.items.push({ id, ...spot, uid: Math.random() });
    }
    renderShop();
    showDeploy(); return;
  }
  if (S.screen === "deploy") { startFight(); return; }
  if (S.screen === "fight" && S.fight?.ended) { click(".modal button"); return; }
  if (S.screen === "reward") {
    const c = document.querySelector(".choice"); if (c) c.click();
    return;
  }
  if (S.screen === "runover") click(".modal button");
}

// ---------------------------------------------------------------- boot
async function boot() {
  resize();
  requestAnimationFrame(frame);
  try {
    await loadData();
  } catch (e) {
    const d = el("div", "err", String(e.message || e));
    document.body.appendChild(d);
    console.error(e);
    return;
  }
  loadSave();
  if (AUTO) { save.started = false; save.blobs = []; save.runs = 0; }
  showTitle();
}
boot();
