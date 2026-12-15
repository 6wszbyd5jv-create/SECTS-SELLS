// Sumo ring page.
import { betOk, estimateOdds, minBet, oddsHTML, showArena } from "./arena.js";
import { sfx } from "./audio.js";
import { hurtOf, isPure, randomHybrid } from "./bug.js";
import { S, btn, bugById, el } from "./core.js";
import { D } from "./data.js";
import { portrait } from "./drawbug.js";
import { TEAM_COLORS } from "./arenamap.js";
import { startFight } from "./fightui.js";
import { save, writeSave } from "./save.js";
import { busyToday } from "./tank.js";

// ---------------------------------------------------------------- sumo
// No pros yet: today's match is two random hybrids. Push the other out of the ring, or stand on it while it's flipped.
export function sumoPage(main) {
  const c = D.config;
  if (!save.sumoCard || save.sumoCard.day !== save.day || save.sumoCard.v !== 2) {
    const bugs = [randomHybrid({ wild: true }), randomHybrid({ wild: true })];
    save.sumoCard = { v: 2, day: save.day, bugs, odds: estimateOdds(bugs, { sumo: true }) };
    writeSave();
  }
  const { bugs, odds } = save.sumoCard;
  const box = el("div", "box");
  box.appendChild(el("h2", "", "Today's sumo bout"));
  box.appendChild(
    el(
      "div",
      "muted",
      "Pads on every weapon: nobody gets hurt. The first bug out of the ring loses, and a bug that walks onto a flipped foe pins it and wins.",
    ),
  );
  if (S.sumoSide != null && S.sumoSide >= bugs.length) S.sumoSide = null;
  if (S.bet === undefined || S.bet > save.food) S.bet = 0;
  const row = el("div", "choices");
  bugs.forEach((bug, i) => {
    const card = el("div", "fcard pickable slim" + (S.sumoSide === i ? " chosen" : ""));
    card.style.borderColor = TEAM_COLORS[i];
    card.appendChild(portrait(bug, 170));
    card.insertAdjacentHTML("beforeend", `<b style="font-size:16px">${bug.name}</b>${oddsHTML(odds[i])}`);
    card.addEventListener("click", () => {
      S.sumoSide = i;
      sfx("click");
      showArena();
    });
    row.appendChild(card);
  });
  box.appendChild(row);
  const betRow = el("div", "row betrow");
  betRow.appendChild(el("span", "", "<b>Bet:</b>"));
  const slider = el("input");
  slider.type = "range";
  slider.min = 0;
  slider.max = save.food;
  slider.value = S.bet;
  slider.style.width = "260px";
  const amt = el("b", "food", `${S.bet} food`);
  slider.addEventListener("input", () => {
    S.bet = Number(slider.value);
    amt.textContent = `${S.bet} food`;
  });
  slider.addEventListener("change", () => showArena());
  betRow.appendChild(slider);
  betRow.appendChild(amt);
  box.appendChild(betRow);
  const watched = save.sumoWatchedDay === save.day,
    pick = S.sumoSide != null;
  box.appendChild(
    btn(
      watched
        ? "You've watched today's bout. End the day for the next one."
        : S.bet && !pick
          ? "Pick a bug first"
          : !betOk(S.bet, odds, S.sumoSide)
            ? `Bet at least ${minBet(odds[S.sumoSide])} food on that long shot`
            : "Watch the bout",
      "big",
      () => {
        save.sumoWatchedDay = save.day;
        startFight({ kind: "sumo", sumo: true, bugs, side: S.bet && pick ? S.sumoSide : null, bet: S.bet, odds });
      },
      watched || (!!S.bet && !pick) || !betOk(S.bet, odds, S.sumoSide),
    ),
  );
  main.appendChild(box);
  // your own bug: a fed hybrid, against a random hybrid; a small fixed prize if it wins
  const ent = el("div", "box");
  ent.id = "entry";
  ent.appendChild(el("h2", "", `Enter your own bug · free · win ${c.sumoPrize} food`));
  ent.appendChild(
    el(
      "div",
      "muted",
      "Only fed, grown hybrids that haven't competed or bred today can wrestle. Each bug gets one event a day. Nobody gets hurt in sumo.",
    ),
  );
  const ok = (b) => !isPure(b.genes) && !(b.hunger > 0) && !b.juvenile && !busyToday(b);
  if (!S.sumoEntry || !save.bugs.find((b) => b.id === S.sumoEntry && ok(b))) S.sumoEntry = save.bugs.find(ok)?.id;
  const pr = el("div", "row");
  for (const b of save.bugs) {
    const good = ok(b);
    const cd = el("div", "bcard" + (S.sumoEntry === b.id ? " sel" : "") + (good ? "" : " egg"));
    cd.appendChild(portrait(b, 44, hurtOf(b)));
    cd.insertAdjacentHTML(
      "beforeend",
      `<div class="nm">${b.name}</div>${good ? "" : `<div class="muted">${isPure(b.genes) ? "purebred" : b.juvenile ? "hatchling" : busyToday(b) ? "resting" : "hungry"}</div>`}`,
    );
    if (good)
      cd.addEventListener("click", () => {
        S.sumoEntry = b.id;
        sfx("click");
        showArena();
      });
    pr.appendChild(cd);
  }
  ent.appendChild(pr);
  const me = bugById(S.sumoEntry),
    entered = false;
  ent.appendChild(
    btn(
      me ? `Send in ${me.name}` : "No bug can wrestle",
      "",
      () => {
        me.busyDay = save.day;
        startFight({ kind: "sumoEntry", sumo: true, bugs: [me, randomHybrid({ wild: true })] });
      },
      !me || entered,
    ),
  );
  main.appendChild(ent);
}
