// Race and weight-pulling pages.
import { betOk, estimateOdds, minBet, oddsHTML, showArena } from "./arena.js";
import { sfx } from "./audio.js";
import { hurtOf, isPure, randomHybrid, speciesBug } from "./bug.js";
import { S, btn, bugById, el } from "./core.js";
import { D } from "./data.js";
import { portrait } from "./drawbug.js";
import { TEAM_COLORS } from "./arenamap.js";
import { startFight } from "./fightui.js";
import { pick } from "./rng.js";
import { save, writeSave } from "./save.js";
import { busyToday } from "./tank.js";

// ---------------------------------------------------------------- races and weight pulling
export const RACE_NAMES = {
  open: "open track",
  lanes: "lanes",
  wander: "wander lanes",
  pull: "weight pull",
  hunt: "cricket hunt",
};

export const RACE_DESC = {
  open: "One open track: bugs can bump and shove each other on the way. First across the finish line wins.",
  lanes: "Each bug has its own lane. First across the finish line wins.",
  wander:
    "Each bug has its own lane, but nothing draws them to the finish: they just move the way they always do. Some never get there. First across the line wins, or whoever is furthest along when time runs out.",
  hunt: "Eight crickets loose in the arena, and four hunters. The crickets scatter and leap away; whoever catches the most wins. The hunters are padded against each other, so only crickets get hurt.",
  pull: "Each bug is harnessed to a heavy sled in its own lane. Strength, a good grip and lots of legs on the ground haul it along. First sled over the line wins, or whoever has dragged theirs furthest when time runs out.",
};

// A kind of event as Fight options: the cricket hunt, or a race (or pull) of that kind.
export const evOpts = (kind) => (kind === "hunt" ? { hunt: true } : { race: kind });

// Eight crickets for a hunt.
export const crickets = () => Array.from({ length: 8 }, () => speciesBug("cricket", { wild: true }));

// The lane events and the hunt share a page: today's event to bet on, and entries for your own fed hybrids.
export const EVENTS = {
  race: {
    card: "raceCard",
    kinds: ["open", "lanes", "wander"],
    n: 6,
    prize: "racePrize",
    watched: "raceWatchedDay",
    side: "raceSide",
    entry: "raceEntry",
    noun: "race",
    verb: "race",
  },
  pull: {
    card: "pullCard",
    kinds: ["pull"],
    n: 4,
    prize: "pullPrize",
    watched: "pullWatchedDay",
    side: "pullSide",
    entry: "pullEntry",
    noun: "pull",
    verb: "pull",
  },
  hunt: {
    card: "huntCard",
    kinds: ["hunt"],
    n: 4,
    prize: "huntPrize",
    watched: "huntWatchedDay",
    side: "huntSide",
    entry: "huntEntry",
    noun: "hunt",
    verb: "hunt",
  },
};

export function racePage(main, which = "race") {
  const c = D.config,
    E = EVENTS[which];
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
    cd.addEventListener("click", () => {
      S[E.side] = i;
      sfx("click");
      showArena();
    });
    row.appendChild(cd);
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
  const watched = save[E.watched] === save.day,
    picked = S[E.side] != null,
    side = S[E.side];
  box.appendChild(
    btn(
      watched
        ? `You've watched today's ${E.noun}. End the day for the next one.`
        : S.bet && !picked
          ? "Pick a bug first"
          : !betOk(S.bet, odds, side)
            ? `Bet at least ${minBet(odds[side])} food on that long shot`
            : `Watch the ${E.noun}`,
      "big",
      () => {
        save[E.watched] = save.day;
        startFight({ kind: "race", ...evOpts(kind), bugs, side: S.bet && picked ? side : null, bet: S.bet, odds });
      },
      watched || (!!S.bet && !picked) || !betOk(S.bet, odds, side),
    ),
  );
  main.appendChild(box);
  const ent = el("div", "box");
  ent.id = "entry";
  ent.appendChild(el("h2", "", `Enter your own bug · free · win ${c[E.prize]} food`));
  ent.appendChild(
    el(
      "div",
      "muted",
      `Each fed, grown hybrid can enter one event a day, if it hasn't competed or bred. It goes up against ${E.n - 1} random hybrids.`,
    ),
  );
  const ok = (b) => !isPure(b.genes) && !(b.hunger > 0) && !b.juvenile && !busyToday(b);
  if (!S[E.entry] || !save.bugs.find((b) => b.id === S[E.entry] && ok(b))) S[E.entry] = save.bugs.find(ok)?.id;
  const pr = el("div", "row");
  for (const b of save.bugs) {
    const good = ok(b);
    const cd = el("div", "bcard" + (S[E.entry] === b.id ? " sel" : "") + (good ? "" : " egg"));
    cd.appendChild(portrait(b, 44, hurtOf(b)));
    cd.insertAdjacentHTML(
      "beforeend",
      `<div class="nm">${b.name}</div>${good ? "" : `<div class="muted">${isPure(b.genes) ? "purebred" : b.juvenile ? "hatchling" : busyToday(b) ? "resting" : "hungry"}</div>`}`,
    );
    if (good)
      cd.addEventListener("click", () => {
        S[E.entry] = b.id;
        sfx("click");
        showArena();
      });
    pr.appendChild(cd);
  }
  ent.appendChild(pr);
  const me = bugById(S[E.entry]);
  ent.appendChild(
    btn(
      me ? `Send in ${me.name}` : `No bug can ${E.verb}`,
      "",
      () => {
        me.busyDay = save.day;
        startFight({
          kind: "raceEntry",
          ...evOpts(pick(E.kinds)),
          bugs: [me, ...Array.from({ length: E.n - 1 }, () => randomHybrid({ wild: true }))],
        });
      },
      !me,
    ),
  );
  main.appendChild(ent);
}
