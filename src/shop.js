// The shop and the bug detail window.
import { sfx } from "./audio.js";
import { archetype } from "./bug.js";
import { S, btn, bugById, el, log, pageShell, toast, ui } from "./core.js";
import { D } from "./data.js";
import { capacity, rollCatcher, upg } from "./days.js";
import { portrait } from "./drawbug.js";
import { save, writeSave } from "./save.js";
import { notable, renderTank, syncTank } from "./tank.js";

// ---------------------------------------------------------------- shop
export function showShop() {
  const c = D.config;
  if (!save.catcher || save.catcher.day !== save.day) rollCatcher();
  S.screen = "shop";
  S.fight = null;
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
  const ups = el("div", "choices"),
    U = upg(),
    tc = c.tankUpgrades;
  const upCard = (name, desc, cost, owned, buy, icon) => {
    const card = el("div", "icard" + (owned ? " owned" : ""));
    card.appendChild(itemIcon(icon, 54));
    card.insertAdjacentHTML("beforeend", `<b>${name}</b><span>${desc}</span>`);
    if (owned) card.appendChild(el("div", "muted", "Installed"));
    else
      card.appendChild(
        btn(
          `Buy · ${cost} food`,
          "small",
          () => {
            if (save.food < cost) return;
            save.food -= cost;
            buy();
            writeSave();
            sfx("coin");
            toast(`${name} installed.`);
            showShop();
          },
          save.food < cost,
        ),
      );
    ups.appendChild(card);
  };
  upCard(
    U.tank < tc.length ? `Bigger Tank ${U.tank + 1}/${tc.length}` : "Biggest Tank",
    `Room for 2 more bugs (now ${capacity()}).`,
    tc[U.tank],
    U.tank >= tc.length,
    () => {
      U.tank++;
    },
    "tank",
  );
  upCard(
    "Heat Lamp",
    "Keeps the hatchlings warm: they grow up a day sooner.",
    c.lampCost,
    U.lamp,
    () => {
      U.lamp = true;
    },
    "lamp",
  );
  upCard(
    "Auto-Feeder",
    "Feeds every hungry bug at the end of the day, while your food lasts.",
    c.feederCost,
    U.feeder,
    () => {
      U.feeder = true;
    },
    "feeder",
  );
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

export function buyItem(it) {
  if (save.food < it.cost || (save.items || []).includes(it.id)) return;
  save.food -= it.cost;
  (save.items ||= []).push(it.id);
  writeSave();
  sfx("coin");
  toast(`The ${it.name} is in your tank.`);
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
