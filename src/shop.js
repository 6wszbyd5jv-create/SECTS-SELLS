// The shop and the bug detail window.
import { sfx } from "./audio.js";
import { archetype, isPure } from "./bug.js";
import { S, btn, bugById, el, log, pageShell, toast, ui } from "./core.js";
import { D } from "./data.js";
import { capacity, rollCatcher, upg } from "./days.js";
import { portrait } from "./drawbug.js";
import { save, writeSave } from "./save.js";
import { notable, renderTank, syncTank } from "./tank.js";

// ---------------------------------------------------------------- shop
// What a piece of gear does, as short plain chips.
function effectChips(it) {
  const out = [];
  if (it.eggs) out.push(`+${it.eggs} egg slot`);
  if (it.legLen) out.push(`+${Math.round(it.legLen * 100)}% leg length`);
  if (it.legPairs) out.push(`+${Math.round(it.legPairs * 100)}% extra leg pair`);
  if (it.headGrow) out.push(`+${Math.round(it.headGrow * 100)}% head weapons`);
  if (it.spikes) out.push(`+${Math.round(it.spikes * 100)}% spikes and tails`);
  if (it.mutate) out.push(`+${Math.round(it.mutate * 100)}% odd eggs`);
  return out;
}

const chip2 = (text, cls = "") => `<span class="chip2 ${cls}">${text}</span>`;
const priceHTML = (cost, short) =>
  `<span class="price${short ? " short" : ""}"><span class="pellet"></span>${cost}</span>`;

// One card on the shelf. state: "buy", "owned" or "sold". why: a reason the buy button is switched off.
function shopCard({ id, stage, small, badge, rare, name, sub, chips, cost, state, why, onBuy, label = "Buy" }) {
  const afford = save.food >= cost;
  const can = state === "buy" && afford && !why;
  const card = el("div", "item" + (state === "owned" ? " owned" : state === "sold" ? " sold" : can ? " can" : ""));
  if (S.flash === id) {
    card.classList.add("bought");
    S.flash = null;
  }
  const st = el("div", "stage" + (small ? " small" : ""));
  st.appendChild(stage);
  if (badge) st.appendChild(el("div", "badge" + (rare ? " rare" : ""), badge));
  card.appendChild(st);
  card.appendChild(el("div", "name", name));
  card.appendChild(el("div", "sub", sub));
  if (chips?.length) card.appendChild(el("div", "chips2", chips.join("")));
  const row = el("div", "buyrow");
  if (state === "owned") row.appendChild(el("div", "stamp", "✓ In your tank"));
  else if (state === "sold") row.appendChild(el("div", "stamp", "Sold"));
  else {
    row.innerHTML = priceHTML(cost, !afford);
    if (!afford) row.appendChild(el("div", "need", `Need ${cost - save.food} more food`));
    else if (why) row.appendChild(el("div", "need", why));
    else row.appendChild(btn(label, "", onBuy));
  }
  card.appendChild(row);
  return card;
}

export function showShop() {
  const c = D.config;
  if (!save.catcher || save.catcher.day !== save.day) rollCatcher();
  const keepScroll = document.querySelector(".pagemain")?.scrollTop || 0;
  S.screen = "shop";
  S.fight = null;
  if (!["bugs", "gear", "upgrades"].includes(S.shopTab)) S.shopTab = "bugs";
  const m = pageShell("shop");
  const U = upg(),
    tc = c.tankUpgrades;
  const room = save.bugs.length < capacity();
  const owned = D.tankitems.filter((it) => (save.items || []).includes(it.id)).length;
  const forSale = save.catcher.bugs.filter((b) => !b.sold).length;
  const installed = U.tank + (U.lamp ? 1 : 0) + (U.feeder ? 1 : 0);

  const hero = el("div", "hero");
  hero.innerHTML = `<div class="grow"><h1>The Bug Shop</h1><p>${
    S.shopTab === "bugs"
      ? "Today's catch from the bug catcher. A new lot arrives tomorrow."
      : S.shopTab === "gear"
        ? "Gear stays in your tank for good and shapes every egg laid after you buy it."
        : "Upgrades make your whole tank better."
  }</p></div>`;
  m.appendChild(hero);

  const tabs = el("div", "subtabs");
  for (const [id, label, count] of [
    ["bugs", "🪲 Bugs", `${forSale} left`],
    ["gear", "🧰 Gear", `${owned}/${D.tankitems.length}`],
    ["upgrades", "⚙️ Upgrades", `${installed}/${tc.length + 2}`],
  ]) {
    const b = btn(`${label}<span class="count">${count}</span>`, S.shopTab === id ? "on" : "", () => {
      S.shopTab = id;
      showShop();
    });
    tabs.appendChild(b);
  }
  m.appendChild(tabs);

  const shelf = el("div", "shelf");
  if (S.shopTab === "bugs") {
    for (const b of save.catcher.bugs) {
      const pure = isPure(b.genes);
      const stage = el("div");
      stage.appendChild(portrait(b, 130));
      shelf.appendChild(
        shopCard({
          id: b.id ?? b.name,
          stage,
          badge: b.sold ? "" : "Fresh today",
          name: b.name,
          sub: archetype(b.genes),
          chips: [pure ? chip2("Purebred: breeding stock", "info") : chip2("Hybrid: can compete", "")],
          cost: b.price,
          state: b.sold ? "sold" : "buy",
          why: room ? "" : "Your tank is full",
          onBuy: () => buyBug(b),
          label: "Buy bug",
        }),
      );
    }
    if (!room) shelf.appendChild(el("div", "empty", "Your tank is full. Turn a bug into food to make room."));
  } else if (S.shopTab === "gear") {
    for (const it of D.tankitems) {
      const has = (save.items || []).includes(it.id);
      shelf.appendChild(
        shopCard({
          id: it.id,
          stage: itemIcon(it.draw, 88),
          small: true,
          name: it.name,
          sub: it.desc,
          chips: effectChips(it).map((t) => chip2(t)),
          cost: it.cost,
          state: has ? "owned" : "buy",
          onBuy: () => buyItem(it),
        }),
      );
    }
  } else {
    const upgrade = (id, name, desc, cost, done, buy, icon, extra) =>
      shelf.appendChild(
        shopCard({
          id,
          stage: itemIcon(icon, 88),
          small: true,
          name,
          sub: desc,
          chips: extra,
          cost,
          state: done ? "owned" : "buy",
          onBuy: () => {
            if (save.food < cost) return;
            save.food -= cost;
            buy();
            writeSave();
            sfx("coin");
            S.flash = id;
            toast(`${name} installed.`);
            showShop();
          },
        }),
      );
    const pips = `<span class="pips">${tc.map((_, i) => `<i class="${i < U.tank ? "on" : ""}"></i>`).join("")}</span>`;
    upgrade(
      "tank",
      U.tank < tc.length ? `Bigger Tank ${U.tank + 1}/${tc.length}` : "Biggest Tank",
      `Room for 2 more bugs (you have room for ${capacity()} now).`,
      tc[U.tank],
      U.tank >= tc.length,
      () => {
        U.tank++;
      },
      "tank",
      [chip2("+2 bug slots"), pips],
    );
    upgrade(
      "lamp",
      "Heat Lamp",
      "Keeps the hatchlings warm: they grow up a day sooner.",
      c.lampCost,
      U.lamp,
      () => {
        U.lamp = true;
      },
      "lamp",
      [chip2("Hatchlings grow 1 day sooner")],
    );
    upgrade(
      "feeder",
      "Auto-Feeder",
      "Feeds every hungry bug at the end of the day, while your food lasts.",
      c.feederCost,
      U.feeder,
      () => {
        U.feeder = true;
      },
      "feeder",
      [chip2("Feeds all bugs each night")],
    );
  }
  m.appendChild(shelf);
  m.scrollTop = keepScroll;
}

export function buyItem(it) {
  if (save.food < it.cost || (save.items || []).includes(it.id)) return;
  save.food -= it.cost;
  (save.items ||= []).push(it.id);
  writeSave();
  sfx("coin");
  toast(`The ${it.name} is in your tank.`);
  S.flash = it.id;
  log("bought", it.id);
  showShop();
}

export function buyBug(b) {
  if (save.food < b.price || b.sold || save.bugs.length >= capacity()) return;
  save.food -= b.price;
  b.sold = true;
  const bug = JSON.parse(JSON.stringify(b));
  delete bug.price;
  delete bug.sold;
  save.bugs.push(bug);
  writeSave();
  sfx("win");
  toast(`<b>${bug.name}</b> joins your tank.`);
  S.flash = b.id ?? b.name;
  log("bought bug", bug.name, notable(bug));
  syncTank();
  showShop();
}

// Little pictures of the decorations, for the shop and the tank.
export function drawItem(c2, kind, x, y, s, t = 0) {
  c2.save();
  c2.translate(x, y);
  if (kind === "tank") {
    c2.strokeStyle = "rgba(200,235,255,0.9)";
    c2.lineWidth = 2.5;
    c2.fillStyle = "rgba(150,200,230,0.25)";
    c2.beginPath();
    c2.roundRect(-s * 0.9, -s * 0.6, s * 1.8, s * 1.2, s * 0.15);
    c2.fill();
    c2.stroke();
    c2.fillStyle = "#c9b28a";
    c2.fillRect(-s * 0.85, s * 0.25, s * 1.7, s * 0.3);
    c2.fillStyle = "#ffd66b";
    c2.font = `bold ${s * 0.7}px system-ui`;
    c2.textAlign = "center";
    c2.fillText("+", s * 0.55, -s * 0.1);
  } else if (kind === "feeder") {
    c2.fillStyle = "#8a8f96";
    c2.beginPath();
    c2.moveTo(-s * 0.5, -s * 0.7);
    c2.lineTo(s * 0.5, -s * 0.7);
    c2.lineTo(s * 0.2, s * 0.1);
    c2.lineTo(-s * 0.2, s * 0.1);
    c2.closePath();
    c2.fill();
    c2.fillStyle = "#5e636a";
    c2.fillRect(-s * 0.12, s * 0.1, s * 0.24, s * 0.25);
    c2.fillStyle = "#8a6a3a";
    for (let i = 0; i < 5; i++) {
      c2.beginPath();
      c2.ellipse(-s * 0.4 + i * s * 0.2, s * 0.55 + (i % 2) * s * 0.06, s * 0.1, s * 0.05, i, 0, 6.283);
      c2.fill();
    }
  } else if (kind === "nest") {
    c2.strokeStyle = "#8a6a3a";
    c2.lineWidth = 2.5;
    for (let i = 0; i < 14; i++) {
      const a = i * 0.9;
      c2.beginPath();
      c2.ellipse(0, 0, s * (0.75 + (i % 3) * 0.08), s * (0.45 + (i % 2) * 0.06), a * 0.15, a, a + 2.2);
      c2.stroke();
    }
    c2.fillStyle = "#4a3820";
    c2.beginPath();
    c2.ellipse(0, 0, s * 0.5, s * 0.28, 0, 0, 6.283);
    c2.fill();
    for (const dx of [-0.18, 0.18]) {
      c2.fillStyle = "#f3ead2";
      c2.beginPath();
      c2.ellipse(dx * s, -s * 0.04, s * 0.14, s * 0.18, 0, 0, 6.283);
      c2.fill();
    }
  } else if (kind === "grass") {
    c2.lineCap = "round";
    for (let i = 0; i < 9; i++) {
      const bx = (i - 4) * s * 0.16,
        sway = Math.sin(t * 1.6 + i) * s * 0.12,
        h = s * (0.9 + (i % 3) * 0.3);
      c2.strokeStyle = `hsl(${95 + i * 5},50%,${34 + (i % 3) * 7}%)`;
      c2.lineWidth = 3;
      c2.beginPath();
      c2.moveTo(bx, s * 0.5);
      c2.quadraticCurveTo(bx + sway * 0.5, s * 0.5 - h * 0.5, bx + sway, s * 0.5 - h);
      c2.stroke();
    }
  } else if (kind === "litter") {
    for (let i = 0; i < 7; i++) {
      c2.save();
      c2.rotate(i * 0.9);
      c2.translate(s * 0.28 * Math.cos(i * 2.3), s * 0.2 * Math.sin(i * 1.7));
      c2.fillStyle = `hsl(${20 + i * 7},${50 + i * 3}%,${32 + (i % 3) * 7}%)`;
      c2.beginPath();
      c2.ellipse(0, 0, s * 0.42, s * 0.2, 0, 0, 6.283);
      c2.fill();
      c2.strokeStyle = "rgba(40,20,5,.5)";
      c2.lineWidth = 1;
      c2.beginPath();
      c2.moveTo(-s * 0.4, 0);
      c2.lineTo(s * 0.4, 0);
      c2.stroke();
      c2.restore();
    }
  } else if (kind === "antlers") {
    c2.strokeStyle = "#e6dcc2";
    c2.lineCap = "round";
    for (const [r, x] of [
      [-0.4, -0.25],
      [0.5, 0.2],
    ]) {
      c2.save();
      c2.translate(x * s, s * 0.2);
      c2.rotate(r);
      c2.lineWidth = 4;
      c2.beginPath();
      c2.moveTo(0, s * 0.3);
      c2.quadraticCurveTo(-s * 0.1, -s * 0.2, s * 0.05, -s * 0.7);
      c2.stroke();
      c2.lineWidth = 3;
      for (const k of [0.1, -0.25]) {
        c2.beginPath();
        c2.moveTo(-s * 0.04, k * s);
        c2.lineTo(s * 0.3, (k - 0.25) * s);
        c2.stroke();
      }
      c2.restore();
    }
  } else if (kind === "thorns") {
    c2.fillStyle = "#3f5a2a";
    c2.beginPath();
    c2.arc(0, 0, s * 0.62, 0, 6.283);
    c2.fill();
    c2.fillStyle = "#e8e0c8";
    for (let i = 0; i < 12; i++) {
      const a = i * 0.524;
      c2.beginPath();
      c2.moveTo(Math.cos(a - 0.12) * s * 0.55, Math.sin(a - 0.12) * s * 0.55);
      c2.lineTo(Math.cos(a) * s * 0.95, Math.sin(a) * s * 0.95);
      c2.lineTo(Math.cos(a + 0.12) * s * 0.55, Math.sin(a + 0.12) * s * 0.55);
      c2.fill();
    }
    c2.fillStyle = "#5a7a38";
    for (let i = 0; i < 5; i++) {
      c2.beginPath();
      c2.arc(Math.cos(i * 1.3) * s * 0.3, Math.sin(i * 1.3) * s * 0.3, s * 0.18, 0, 6.283);
      c2.fill();
    }
  } else if (kind === "moss") {
    for (let i = 0; i < 9; i++) {
      c2.fillStyle = `hsl(${100 + i * 4},45%,${28 + (i % 3) * 6}%)`;
      c2.beginPath();
      c2.arc(Math.cos(i * 2.4) * s * 0.55, Math.sin(i * 1.7) * s * 0.35, s * 0.32, 0, 6.283);
      c2.fill();
    }
  } else if (kind === "dew") {
    c2.fillStyle = "#9a8f7c";
    c2.beginPath();
    c2.ellipse(0, 0, s * 0.8, s * 0.55, 0, 0, 6.283);
    c2.fill();
    c2.fillStyle = "rgba(120,190,240,0.85)";
    c2.beginPath();
    c2.ellipse(0, 0, s * 0.6, s * 0.38, 0, 0, 6.283);
    c2.fill();
    c2.fillStyle = "rgba(255,255,255,0.6)";
    c2.beginPath();
    c2.ellipse(-s * 0.2, -s * 0.12, s * 0.15, s * 0.06, -0.4, 0, 6.283);
    c2.fill();
  } else if (kind === "log") {
    c2.rotate(-0.3);
    c2.fillStyle = "#7a5230";
    c2.beginPath();
    c2.roundRect(-s, -s * 0.32, s * 2, s * 0.64, s * 0.3);
    c2.fill();
    c2.strokeStyle = "rgba(50,30,15,0.6)";
    c2.lineWidth = 2;
    for (let i = -1; i <= 1; i++) {
      c2.beginPath();
      c2.moveTo(-s * 0.8, i * s * 0.14);
      c2.lineTo(s * 0.8, i * s * 0.14);
      c2.stroke();
    }
    c2.fillStyle = "#b88a58";
    c2.beginPath();
    c2.ellipse(s, 0, s * 0.18, s * 0.32, 0, 0, 6.283);
    c2.fill();
    c2.fillStyle = "#c9b28a";
    c2.beginPath();
    c2.arc(-s * 0.4, -s * 0.3, s * 0.12, Math.PI, 0);
    c2.fill();
  } else if (kind === "flowers") {
    for (let k = 0; k < 4; k++) {
      const fx = Math.cos(k * 1.9) * s * 0.5,
        fy = Math.sin(k * 2.6) * s * 0.4,
        hue = [330, 50, 280, 10][k];
      c2.fillStyle = `hsl(${hue},75%,70%)`;
      for (let i = 0; i < 5; i++) {
        const a = i * 1.257 + t * 0.3;
        c2.beginPath();
        c2.arc(fx + Math.cos(a) * s * 0.17, fy + Math.sin(a) * s * 0.17, s * 0.13, 0, 6.283);
        c2.fill();
      }
      c2.fillStyle = "#f6d64a";
      c2.beginPath();
      c2.arc(fx, fy, s * 0.09, 0, 6.283);
      c2.fill();
    }
  } else if (kind === "shroom") {
    const glow = 0.5 + 0.3 * Math.sin(t * 2);
    const gr = c2.createRadialGradient(0, 0, 0, 0, 0, s * 1.2);
    gr.addColorStop(0, `rgba(150,255,220,${0.35 * glow})`);
    gr.addColorStop(1, "rgba(150,255,220,0)");
    c2.fillStyle = gr;
    c2.beginPath();
    c2.arc(0, 0, s * 1.2, 0, 6.283);
    c2.fill();
    for (const [dx, dy, rr] of [
      [-0.3, 0.1, 0.45],
      [0.35, -0.15, 0.35],
      [0.1, 0.4, 0.28],
    ]) {
      c2.fillStyle = "#7ce8c4";
      c2.beginPath();
      c2.arc(dx * s, dy * s, rr * s, 0, 6.283);
      c2.fill();
      c2.fillStyle = "rgba(255,255,255,0.6)";
      for (let i = 0; i < 3; i++) {
        c2.beginPath();
        c2.arc((dx + Math.cos(i * 2.1) * rr * 0.5) * s, (dy + Math.sin(i * 2.1) * rr * 0.5) * s, s * 0.05, 0, 6.283);
        c2.fill();
      }
    }
  } else if (kind === "crystal") {
    const glow = 0.5 + 0.4 * Math.sin(t * 3);
    const gr = c2.createRadialGradient(0, 0, 0, 0, 0, s * 1.3);
    gr.addColorStop(0, `rgba(200,140,255,${0.4 * glow})`);
    gr.addColorStop(1, "rgba(200,140,255,0)");
    c2.fillStyle = gr;
    c2.beginPath();
    c2.arc(0, 0, s * 1.3, 0, 6.283);
    c2.fill();
    for (const [dx, h, w, a] of [
      [0, 1.0, 0.32, 0],
      [-0.35, 0.7, 0.25, -0.4],
      [0.35, 0.6, 0.22, 0.5],
    ]) {
      c2.save();
      c2.translate(dx * s, s * 0.3);
      c2.rotate(a);
      c2.fillStyle = "rgba(190,150,255,0.9)";
      c2.strokeStyle = "rgba(255,255,255,0.8)";
      c2.lineWidth = 1;
      c2.beginPath();
      c2.moveTo(0, -h * s);
      c2.lineTo(w * s, -h * s * 0.6);
      c2.lineTo(w * s * 0.8, 0);
      c2.lineTo(-w * s * 0.8, 0);
      c2.lineTo(-w * s, -h * s * 0.6);
      c2.closePath();
      c2.fill();
      c2.stroke();
      c2.restore();
    }
  } else if (kind === "lamp") {
    const gr = c2.createRadialGradient(0, 0, 0, 0, 0, s * 1.4);
    gr.addColorStop(0, "rgba(255,190,90,0.55)");
    gr.addColorStop(1, "rgba(255,190,90,0)");
    c2.fillStyle = gr;
    c2.beginPath();
    c2.arc(0, 0, s * 1.4, 0, 6.283);
    c2.fill();
    c2.fillStyle = "#3a3a40";
    c2.beginPath();
    c2.arc(0, 0, s * 0.45, 0, 6.283);
    c2.fill();
    c2.fillStyle = "#ffd88a";
    c2.beginPath();
    c2.arc(0, 0, s * 0.28, 0, 6.283);
    c2.fill();
  }
  c2.restore();
}

export function itemIcon(kind, px) {
  const cvs = document.createElement("canvas");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cvs.width = cvs.height = px * dpr;
  cvs.style.width = cvs.style.height = px + "px";
  const c2 = cvs.getContext("2d");
  c2.scale(dpr, dpr);
  drawItem(c2, kind, px / 2, px / 2, px * 0.32, 0.5);
  return cvs;
}

export function doRelease() {
  if (!S.focus) return;
  if (S.releaseArm !== S.focus) {
    S.releaseArm = S.focus;
    renderTank();
    return;
  }
  const b = bugById(S.focus);
  save.bugs = save.bugs.filter((x) => x.id !== S.focus);
  S.sel = S.sel.filter((id) => id !== S.focus);
  S.focus = null;
  S.releaseArm = null;
  writeSave();
  syncTank();
  toast(`${b?.name ?? "The bug"} wandered off out the window.`);
  renderTank();
}

export function showCredits() {
  const o = el("div", "overlay"),
    m = el("div", "modal");
  m.innerHTML = `<h2>Credits</h2><div class="credits">
    <p>Bugs, arenas and sound effects are drawn and made in code for 'Sects Sells.</p></div>`;
  m.appendChild(btn("Close", "", () => o.remove()));
  o.appendChild(m);
  o.addEventListener("click", (e) => {
    if (e.target === o) o.remove();
  });
  ui.appendChild(o);
}
