// Starting a fight, the fight screen's HUD, and what happens when it ends.
import { bracketCfg, eventMap, payout, proPrice, showArena } from "./arena.js";
import { sfx } from "./audio.js";
import { archetype, randomHybrid } from "./bug.js";
import { AUTO, S, btn, el, log, toast, ui } from "./core.js";
import { D } from "./data.js";
import { capacity } from "./days.js";
import { portrait } from "./drawbug.js";
import { Fight } from "./fight.js";
import { TEAM_COLORS } from "./arenamap.js";
import { crickets } from "./races.js";
import { sandboxBoard, showSandbox } from "./sandbox.js";
import { save, writeSave } from "./save.js";
import { nextMatch } from "./seasons.js";
import { stompPays } from "./stomp.js";
import { showTank, syncTank } from "./tank.js";

// ---------------------------------------------------------------- fight
export function startFight(o) {
  const map = eventMap(o, o.bugs.length);
  const bet = o.side != null ? Math.min(o.bet || 0, save.food) : 0;
  save.food -= bet;
  writeSave();
  S.sandbox = null;
  S.fight = new Fight(map, o.bugs, {
    sumo: !!o.sumo,
    race: o.race || null,
    hunt: !!o.hunt,
    prey: o.hunt ? crickets() : null,
    stomp: !!o.stomp,
  });
  Object.assign(S.fight, {
    which: o.which,
    match: o.match,
    line: o.line,
    call: o.call,
    kind: o.kind,
    bid: o.bid,
    bet,
    side: o.side,
    odds: o.odds,
  });
  S.screen = "fight";
  S.paused = false;
  if (AUTO) S.speed = 4;
  renderHud();
  log(o.kind, o.bid, o.bugs.map((b) => b.name).join(" vs "), "bet", bet, "on", o.side);
}

export function renderHud() {
  const f = S.fight;
  ui.innerHTML = "";
  const h = el("div", "hud");
  if (S.sandbox)
    h.innerHTML = `<div class="mid"><b>Sandbox</b> <span class="muted">round ${S.sandbox.round}</span> · <b id="timer"></b> · <span id="alive"></span></div>`;
  else
    h.innerHTML =
      f.sides
        .map(
          (s, i) =>
            `<span style="color:${TEAM_COLORS[i]}"><b>${f.kind === "entry" && i === 1 ? "???" : s.bug.name}</b>${f.hunt || f.stomp ? ` <span id="k${i}">0</span>` : ""}${f.kind === "entry" && i === 0 ? ` <span class="yours">Yours</span>` : ""}</span>`,
        )
        .join(" <span class='muted'>vs</span> ") + ` <b id="timer" class="timer"></b>`;
  ui.appendChild(h);
  const ctl = el("div", "hudctl");
  ctl.appendChild(
    btn(`Speed ${S.speed}x`, "alt small", () => {
      S.speed = S.speed === 1 ? 2 : S.speed === 2 ? 4 : S.speed === 4 ? 8 : 1;
      renderHud();
    }),
  );
  ctl.appendChild(btn(S.paused ? "Resume" : "Pause (P)", "alt small", () => setPaused(!S.paused)));
  if (S.sandbox)
    ctl.appendChild(
      btn(S.boardMin ? "Show traits" : "Hide traits", "alt small", () => {
        S.boardMin = !S.boardMin;
        renderHud();
      }),
    );
  if (S.sandbox)
    ctl.appendChild(
      btn("Stop", "red small", () => {
        S.sandbox = null;
        showSandbox();
      }),
    );
  ui.appendChild(ctl);
  if (S.sandbox && !S.boardMin) ui.appendChild(sandboxBoard());
}

export function updateHud() {
  const f = S.fight;
  const tm = document.getElementById("timer");
  if (tm) tm.textContent = f.stomp ? "" : Math.max(0, Math.ceil(f.limit() - f.t));
  if (f.hunt)
    f.sides.forEach((s, i) => {
      const k = document.getElementById("k" + i);
      if (k) k.textContent = "🦗" + s.kills;
    });
  if (f.stomp) {
    const k = document.getElementById("k0");
    if (k) k.textContent = `survived ${f.survived} · line ${f.call} ${f.line}`;
  }
  const al = document.getElementById("alive");
  if (al) al.textContent = `${f.sides.filter((s) => s.bodies.some((b) => !b.dead && !b.out)).length} still standing`;
}

export function setPaused(p) {
  S.paused = p;
  if (S.screen === "fight" && !S.fight.ended) renderHud();
}

export function endFight() {
  const f = S.fight,
    r = f.result,
    bc = bracketCfg(f.bid);
  const bugs = f.sides.map((s) => s.bug);
  const w = r.winner;
  const died = (i) => f.sides[i].bodies.every((b) => b.dead);
  const lines = [];
  let title = w == null ? "Draw" : `${bugs[w].name} wins!`;
  const how = f.hunt
    ? `by catching the most crickets (${w != null ? f.sides[w].kills : 0})`
    : f.race === "pull"
      ? r.how === "time"
        ? "on time, having dragged its sled furthest"
        : "by hauling its sled over the line first"
      : f.race
        ? r.how === "time"
          ? "on time, furthest along the track"
          : "by crossing the finish line first"
        : r.how === "time"
          ? "on time, closest to the middle"
          : f.sides.some((s) => s.bodies.some((b) => b.pinned))
            ? "by a pin"
            : "by pushing it out";
  if (f.kind === "stomp") {
    const mine = bugs[0],
      n = r.survived,
      won = f.call === "over" ? n >= f.line : n < f.line;
    title = `${mine.name} survived ${n} stomp${n === 1 ? "" : "s"}`;
    lines.push(`You called ${f.call} ${f.line}.`);
    save.bugs = save.bugs.filter((b) => b.id !== mine.id);
    save.love = (save.love || []).filter((id) => id !== mine.id);
    lines.push(`<span class="bad">${mine.name} is gone.</span>`);
    if (won) {
      const pay = stompPays(f.line, f.call);
      save.food += pay;
      lines.push(`<span class="food">You called it! +${pay} food.</span>`);
      sfx("win");
    } else sfx("lose");
  } else if (f.kind === "sumoEntry" || f.kind === "raceEntry") {
    if (f.hunt)
      lines.push(f.sides.map((s) => `${s.bug.name}: ${s.kills} cricket${s.kills === 1 ? "" : "s"}`).join(" · "));
    const mine = bugs[0],
      prize = f.hunt
        ? D.config.huntPrize
        : f.race === "pull"
          ? D.config.pullPrize
          : f.race
            ? D.config.racePrize
            : D.config.sumoPrize;
    mine.fights = (mine.fights || 0) + 1;
    if (w === 0) mine.wins = (mine.wins || 0) + 1;
    title = w === 0 ? `${mine.name} wins!` : w == null ? "Draw" : `${mine.name} lost`;
    if (f.race) lines.push(w === 0 ? `${mine.name} won ${how}.` : `${bugs[w].name} won ${how}.`);
    else
      lines.push(
        `It wrestled <b>${bugs[1].name}</b> (${archetype(bugs[1].genes)}) and ${w === 0 ? "won" : "lost"} ${how}.`,
      );
    if (w === 0) {
      save.food += prize;
      lines.push(`<span class="food">+${prize} food prize!</span>`);
      sfx("win");
    } else sfx("lose");
  } else if (f.kind === "sumo" || f.kind === "race") {
    if (f.hunt)
      lines.push(f.sides.map((s) => `${s.bug.name}: ${s.kills} cricket${s.kills === 1 ? "" : "s"}`).join(" · "));
    if (w != null) lines.push(`${bugs[w].name} won ${how}.`);
    if (f.bet) {
      if (w == null) {
        save.food += f.bet;
        lines.push(`<div class="betbanner push">DRAW <b>${f.bet} food back</b><small>no win, no loss</small></div>`);
      } else if (w === f.side) {
        const pay = payout(f.bet, f.odds[w]);
        save.food += pay;
        lines.push(
          `<div class="betbanner win">BET WON <b>+${pay - f.bet} food</b><small>staked ${f.bet}, paid ${pay}</small></div>`,
        );
        sfx("win");
      } else {
        lines.push(
          `<div class="betbanner lose">BET LOST <b>−${f.bet} food</b><small>better luck next time</small></div>`,
        );
        sfx("lose");
      }
    }
  } else if (f.kind === "season") {
    const se = save.season,
      br = se[f.which],
      m = f.match;
    // a draw goes to whoever the practice run favored (a season needs a winner)
    const wk = w != null ? w : f.odds && f.odds[0] <= f.odds[1] ? 0 : 1;
    m.w = wk === 0 ? m.a : m.b;
    if (w == null) lines.push(`A draw: ${bugs[wk].name} goes through.`);
    if (f.bet) {
      if (wk === f.side && w != null) {
        const pay = payout(f.bet, f.odds[w]);
        save.food += pay;
        lines.push(
          `<div class="betbanner win">BET WON <b>+${pay - f.bet} food</b><small>staked ${f.bet}, paid ${pay}</small></div>`,
        );
        sfx("win");
      } else if (w == null) {
        save.food += f.bet;
        lines.push(
          `<div class="betbanner push">BET RETURNED <b>${f.bet} food back</b><small>no win, no loss</small></div>`,
        );
      } else {
        lines.push(
          `<div class="betbanner lose">BET LOST <b>−${f.bet} food</b><small>better luck next time</small></div>`,
        );
        sfx("lose");
      }
    }
    nextMatch(br);
    if (br.champ != null) {
      const ch = br.bugs[br.champ];
      lines.push(
        `<b style="color:#ffd66b">${ch.name} is the ${f.which === "local" ? `season ${se.n}` : "Regionals"} champion!</b>`,
      );
      for (const fu of br.futures)
        if (fu.i === br.champ) {
          const pay = fu.amt * fu.pays;
          save.food += pay;
          lines.push(`<span class="food">Your season bet on ${ch.name} paid ${pay} food!</span>`);
        }
      if (br.futures.length && !br.futures.some((fu) => fu.i === br.champ))
        lines.push("None of your season bets came in.");
      br.futures = [];
      if (f.which === "local") se.endDay = save.day;
    }
  } else if (f.kind === "entry") {
    const mine = bugs[0],
      opp = bugs[1];
    const body = f.sides[0].bodies[0];
    title = w === 0 ? `${mine.name} wins!` : w == null ? "Draw" : `${mine.name} lost`;
    lines.push(`It was up against <b>${opp.name}</b> (${archetype(opp.genes)}).`);
    if (died(0)) {
      save.bugs = save.bugs.filter((b) => b.id !== mine.id);
      save.deaths = (save.deaths || 0) + 1;
      lines.push(`<span class="bad">${mine.name} popped. It's gone.</span>`);
    } else {
      mine.legs = body.legs.map((l) => l.alive);
      mine.armor = body.armor.slice();
      mine.fights = (mine.fights || 0) + 1;
    }
    if (w === 0) {
      save.food += bc.prize;
      mine.wins = (mine.wins || 0) + 1;
      save.wins = (save.wins || 0) + 1;
      lines.push(`<span class="food">+${bc.prize} food prize!</span>`);
      sfx("win");
    } else if (w != null) sfx("lose");
  } else {
    if (f.bet) {
      if (w == null) {
        save.food += f.bet;
        lines.push(`<div class="betbanner push">DRAW <b>${f.bet} food back</b><small>no win, no loss</small></div>`);
      } else if (w === f.side) {
        const pay = payout(f.bet, f.odds[w]);
        save.food += pay;
        lines.push(
          `<div class="betbanner win">BET WON <b>+${pay - f.bet} food</b><small>staked ${f.bet}, paid ${pay}</small></div>`,
        );
        sfx("win");
      } else {
        lines.push(
          `<div class="betbanner lose">BET LOST <b>−${f.bet} food</b><small>better luck next time</small></div>`,
        );
        sfx("lose");
      }
    }
    // pros that popped leave the bracket; the rest heal up for next time
    const pool = save.brackets[f.bid].bugs;
    bugs.forEach((b, i) => {
      if (died(i)) {
        const k = pool.indexOf(b);
        if (k >= 0) pool.splice(k, 1);
      }
    });
    while (pool.length < 8) pool.push(randomHybrid({ wild: true }));
    delete save.cards[f.bid];
  }
  save.fights = (save.fights || 0) + 1;
  log(`result ${w ?? "draw"} (${f.kind}) by ${r.how} at ${f.t.toFixed(1)}s; food ${save.food}`);
  const o = el("div", "overlay"),
    m = el("div", "modal");
  m.appendChild(el("h1", "", title));
  if (w != null) m.appendChild(portrait(bugs[w], 80));
  for (const l of lines) m.appendChild(el("div", "", l));
  if ((f.kind === "pro" || f.kind === "season") && !f.bet)
    m.appendChild(el("div", "muted", "You were just watching this time."));
  // a pro winner can be bought, for a lot
  if ((f.kind === "pro" || f.kind === "season") && w != null) {
    const W2 = bugs[w],
      price = proPrice(W2, f.bid),
      room = save.bugs.length < capacity();
    const buyRow = el("div", "row");
    buyRow.appendChild(
      btn(
        `Buy ${W2.name} · ${price} food`,
        "",
        () => {
          if (save.food < price || !room) return;
          save.food -= price;
          const pool = save.brackets[f.bid].bugs,
            k = pool.findIndex((x) => x.id === W2.id);
          if (k >= 0) pool.splice(k, 1);
          const b = JSON.parse(JSON.stringify(W2));
          b.legs = b.genes.morph.legs.map(() => true);
          b.armor = b.genes.parts.segs.map((x) => x.feat === "armor");
          save.bugs.push(b);
          writeSave();
          syncTank();
          sfx("coin");
          toast(`<b>${b.name}</b>, a ${bc.name} pro, is yours. Breed from it.`);
          log("bought pro", b.name, price);
          showTank();
        },
        save.food < price || !room,
      ),
    );
    buyRow.appendChild(
      el(
        "span",
        "muted",
        !room ? "Your tank is full." : save.food < price ? "Not enough food." : "Pro blood for your brood.",
      ),
    );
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
