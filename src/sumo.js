// Sumo ring page.
import { betSlip, runnerRow, stakeBar } from "./betslip.js";
import { estimateOdds, showArena } from "./arena.js";
import { sfx } from "./audio.js";
import { hurtOf, isPure, randomHybrid } from "./bug.js";
import { S, btn, bugById, el } from "./core.js";
import { D } from "./data.js";
import { portrait } from "./drawbug.js";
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
  box.appendChild(stakeBar(showArena));
  box.appendChild(
    runnerRow({ runners: bugs.map((bug) => ({ bug })), odds, sideKey: "sumoSide", rerender: showArena, size: 150 }),
  );
  box.appendChild(
    betSlip({
      names: bugs.map((b) => b.name),
      odds,
      sideKey: "sumoSide",
      watched: save.sumoWatchedDay === save.day,
      watchLabel: "Watch the bout",
      doneLabel: "You've watched today's bout. End the day for the next one.",
      onGo: (side, bet) => {
        save.sumoWatchedDay = save.day;
        startFight({ kind: "sumo", sumo: true, bugs, side, bet, odds });
      },
    }),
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
