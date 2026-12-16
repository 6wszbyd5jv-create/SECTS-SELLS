// Shared setup: the canvas, the page, the one big state object S, and small helpers for building the UI.
import { showArena } from "./arena.js";
import { sfx } from "./audio.js";
import { archetype, canRecover, condition, hurtOf, maxHp, recoverTime } from "./bug.js";
import { D } from "./data.js";
import { capacity, growNeed, newDay } from "./days.js";
import { portrait } from "./drawbug.js";
import { describe } from "./morph.js";
import { ARMS, FEATS, HEADS } from "./parts.js";
import { showSandbox } from "./sandbox.js";
import { save } from "./save.js";
import { showShop } from "./shop.js";
import { renderTank, showTank } from "./tank.js";

export const cv = document.getElementById("world");

export const ctx = cv.getContext("2d");

export const ui = document.getElementById("ui");

export const toastEl = document.getElementById("toast");

export const params = new URLSearchParams(location.search);

export const AUTO = params.has("auto");

export const log = (...a) => AUTO && console.log("[auto]", ...a);

export const S = {
  screen: "boot",
  t: 0,
  sel: [],
  focus: null,
  tank: new Map(),
  scene: null,
  fight: null,
  foes: null,
  foesDay: 0,
  speed: 1,
  paused: false,
  hover: null,
  bubbles: [],
  autoT: 0,
  autoN: 0,
};

export let W = 0,
  H = 0,
  DPR = 1;

// The canvas size changes on resize. Other files read W, H and DPR, but only this file may set them.
export function setViewSize(w, h, dpr) {
  W = w;
  H = h;
  DPR = dpr;
}

// ---------------------------------------------------------------- helpers
export function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

export function btn(label, cls, fn, disabled = false) {
  const b = el("button", cls, label);
  b.disabled = disabled;
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    sfx("click");
    fn();
  });
  return b;
}

export let toastT = 0;

export function tickToast(dt) {
  if (toastT > 0) {
    toastT -= dt;
    if (toastT <= 0) toastEl.classList.remove("on");
  }
}

export function toast(msg, secs = 2.8) {
  toastEl.innerHTML = msg;
  toastEl.classList.add("on");
  toastT = secs;
}

export const bugById = (id) => save.bugs.find((b) => b.id === id);

export function statsHTML(bug, opts = {}) {
  const g = bug.genes,
    c = D.config;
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

export const headLabel = (h) =>
  h.kind === "horns"
    ? `${h.count} horn${h.count > 1 ? "s" : ""}, ${h.size > 1.45 ? "huge" : h.size > 1.15 ? "long" : h.size < 0.75 ? "stubby" : "medium"}`
    : HEADS[h.kind].name + (h.kind !== "jaws" && h.size > 1.3 ? " (big)" : "");

export const segLabel = (p) =>
  p.segs
    .map((x, i) =>
      x.feat === "none"
        ? null
        : `${FEATS[x.feat].name.toLowerCase()}${x.feat === "spikes" || x.feat === "stinger" ? (x.len > 1 ? " (long)" : x.len < 0.45 ? " (short)" : "") : ""}`,
    )
    .filter(Boolean)
    .join(", ") || "bare";

// A bug's record across events, e.g. "3 wins in 5".
export const recordOf = (b) => (b.fights ? `${b.wins || 0} win${b.wins === 1 ? "" : "s"} in ${b.fights}` : "");

export function cardHTML(bug) {
  const hurt = bug.hp < maxHp(bug.genes);
  const status = bug.juvenile
    ? `hatchling, grows in ${growNeed() - (bug.growth || 0)} fed day${growNeed() - (bug.growth || 0) > 1 ? "s" : ""}`
    : bug.hunger > 0
      ? "hungry"
      : condition(bug);
  return `<div class="nm">${bug.name}</div><div class="muted">${archetype(bug.genes)}</div><div class="${bug.hunger > 0 || hurt ? "bad" : "muted"}" style="font-size:11px">${status}</div>${recordOf(bug) ? `<div class="muted" style="font-size:11px">${recordOf(bug)}</div>` : ""}`;
}

const TAB_ICONS = { tank: "🪴", shop: "🛒", arena: "🏟️", sandbox: "🧪" };

// The bar across the top of every screen.
export function navBar(cur) {
  const n = el("div", "nav");
  n.appendChild(el("span", "logo", "'Sects Sells"));
  for (const [id, label, fn] of [
    ["tank", "Terrarium", showTank],
    ["shop", "Shop", showShop],
    ["arena", "Arena", showArena],
    ["sandbox", "Sandbox", showSandbox],
  ]) {
    const t = btn(`<span class="ico">${TAB_ICONS[id]}</span>${label}`, "tab" + (cur === id ? " on" : ""), fn);
    n.appendChild(t);
  }
  n.appendChild(el("span", "spacer"));
  n.appendChild(el("span", "pill", `Day <b>${save.day}</b>`));
  const food = el("span", "pill", `<span class="pellet"></span><b>${save.food}</b> food`);
  // the pill bounces when your food changes
  if (S.lastFood !== undefined && S.lastFood !== save.food) food.classList.add("bump");
  S.lastFood = save.food;
  n.appendChild(food);
  n.appendChild(
    btn("End day", "small", () => {
      newDay();
      (cur === "tank" ? renderTank : cur === "shop" ? showShop : cur === "arena" ? showArena : showSandbox)();
    }),
  );
  return n;
}

// Your bugs, docked at the side of the shop and arena screens.
export function dock() {
  const d = el("div", "dock");
  d.appendChild(el("div", "muted", `Your bugs ${save.bugs.length}/${capacity()}`));
  for (const b of save.bugs) {
    const card = el("div", "dcard" + (S.focus === b.id ? " sel" : ""));
    card.appendChild(portrait(b, 40, hurtOf(b)));
    card.insertAdjacentHTML(
      "beforeend",
      `<div><div class="nm">${b.name}</div><div class="muted">${archetype(b.genes)}</div></div>`,
    );
    card.addEventListener("click", () => {
      S.focus = b.id;
      S.sel = [b.id];
      showTank();
    });
    d.appendChild(card);
  }
  for (const e of save.eggs)
    d.appendChild(
      el(
        "div",
        "dcard egg",
        `<div class="eggicon"></div><div class="muted">Egg, hatches in ${Math.max(1, e.hatchDay - save.day)}d</div>`,
      ),
    );
  return d;
}

export function pageShell(cur) {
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
