// Seasons: your own bracket, betting on matches, and stud fees.
import {
  betOk,
  bracketCfg,
  ensureBrackets,
  estimateOdds,
  minBet,
  oddsHTML,
  payout,
  showArena,
  updateEvoNote,
} from "./arena.js";
import { sfx } from "./audio.js";
import { breed, hurtOf, isPure, randomHybrid } from "./bug.js";
import { S, btn, bugById, el, log, toast } from "./core.js";
import { D } from "./data.js";
import { capacity, eggCap, hatchTime, nurture, tankBonus } from "./days.js";
import { portrait } from "./drawbug.js";
import { TEAM_COLORS } from "./arenamap.js";
import { startFight } from "./fightui.js";
import { rint } from "./rng.js";
import { save, writeSave } from "./save.js";
import { busyToday } from "./tank.js";

// ---------------------------------------------------------------- seasons
// Fights follow a season, like watching a league: a 16-bug bracket of local pros plays one match a day. Bet on each
// day's match, or back any bug still standing to win the season. From the second season, last season's champion
// goes to the Regionals: an 8-bug bracket against champions of other (simulated) tournaments, a match a day, no picks.
export const ROUND_NAME = (n) =>
  n === 1 ? "Final" : n === 2 ? "Semifinals" : n === 4 ? "Quarterfinals" : `Round of ${n * 2}`;

export function makeBracket(bugs) {
  const fresh = bugs.map((b) => {
    const c = JSON.parse(JSON.stringify(b));
    c.legs = c.genes.morph.legs.map(() => true);
    c.armor = c.genes.parts.segs.map((x) => x.feat === "armor");
    return c;
  });
  return {
    bugs: fresh,
    rounds: [Array.from({ length: fresh.length / 2 }, (_, i) => ({ a: 2 * i, b: 2 * i + 1, w: null }))],
    champ: null,
    futures: [],
  };
}

// the next match still to play (building the next round when one finishes); null once there's a champion
export function nextMatch(br) {
  for (;;) {
    const r = br.rounds[br.rounds.length - 1],
      m = r.find((x) => x.w == null);
    if (m) return m;
    if (r.length === 1) {
      br.champ = r[0].w;
      return null;
    }
    br.rounds.push(Array.from({ length: r.length / 2 }, (_, i) => ({ a: r[2 * i].w, b: r[2 * i + 1].w, w: null })));
  }
}

export const winsOf = (br, i) => br.rounds.reduce((n, r) => n + r.filter((m) => m.w === i).length, 0);

export const roundsTotal = (br) => Math.log2(br.bugs.length);

export const futuresPays = (br, i) => 2 ** (roundsTotal(br) - winsOf(br, i));

export const shuffled = (a) => a.slice().sort(() => Math.random() - 0.5);

export function ensureSeason() {
  ensureBrackets();
  const se = save.season;
  if (!se || (se.local.champ != null && se.endDay != null && save.day > se.endDay)) startSeason();
}

export function startSeason() {
  const prev = save.season,
    n = prev ? prev.n + 1 : 1;
  const fill = (arr, k) => {
    const out = shuffled(arr).slice(0, k);
    while (out.length < k) out.push(randomHybrid({ wild: true }));
    return out;
  };
  const local = makeBracket(fill(save.brackets.local.bugs, 16));
  let regional = null;
  if (prev && prev.local.champ != null)
    regional = makeBracket([prev.local.bugs[prev.local.champ], ...fill(save.brackets.regional.bugs, 7)]);
  save.season = { n, local, regional, watched: {}, endDay: null };
  writeSave();
  if (n > 1)
    toast(
      `Season ${n} begins! ${regional ? `Last season's champion, <b>${regional.bugs[0].name}</b>, goes on to the Regionals.` : ""}`,
      4,
    );
}

// one bracket's match card: the two bugs, the picks (local only), a bet, and Watch
export function matchBox(which) {
  const se = save.season,
    br = se[which],
    local = which === "local";
  const box = el("div", "box");
  const m = nextMatch(br);
  if (!m) {
    const ch = br.bugs[br.champ];
    box.appendChild(el("h2", "", `${local ? "Season" : "Regionals"} champion: ${ch.name}`));
    box.appendChild(portrait(ch, 120));
    box.appendChild(
      el("div", "muted", local ? "A new season starts tomorrow." : "The Regionals are over for this season."),
    );
    return box;
  }
  const size = br.rounds[br.rounds.length - 1].length;
  box.appendChild(el("h2", "", `${local ? `Season ${se.n}` : `Season ${se.n} Regionals`} · ${ROUND_NAME(size)}`));
  if (local && !m.odds) {
    m.odds = estimateOdds([br.bugs[m.a], br.bugs[m.b]]);
    writeSave();
  }
  const odds = local ? m.odds : [2, 2];
  const sideKey = local ? "side" : "rside";
  const row = el("div", "choices");
  [m.a, m.b].forEach((bi, k) => {
    const bug = br.bugs[bi];
    const cd = el("div", "fcard pickable slim" + (S[sideKey] === k ? " chosen" : ""));
    cd.style.borderColor = TEAM_COLORS[k];
    cd.appendChild(portrait(bug, 150));
    cd.insertAdjacentHTML(
      "beforeend",
      `<b style="font-size:16px">${bug.name}</b>${local ? oddsHTML(odds[k]) : `<div class="odds">pays <b>2×</b></div>`}<div class="muted">${winsOf(br, bi)} win${winsOf(br, bi) === 1 ? "" : "s"} this season</div>`,
    );
    cd.addEventListener("click", () => {
      S[sideKey] = k;
      sfx("click");
      showArena();
    });
    row.appendChild(cd);
  });
  box.appendChild(row);
  const bet = Math.min(S.bet || 0, save.food),
    side = S[sideKey],
    watched = se.watched[which] === save.day;
  box.appendChild(
    el(
      "div",
      "muted",
      bet && side != null
        ? `${bet} food on <b>${br.bugs[side ? m.b : m.a].name}</b> pays ${payout(bet, odds[side])} food if it wins.`
        : bet
          ? "Click a bug to bet on it."
          : "No bet: you'll just watch.",
    ),
  );
  box.appendChild(
    btn(
      watched
        ? "You've watched today's match. End the day for the next one."
        : bet && side == null
          ? "Pick a bug first"
          : !betOk(bet, odds, side)
            ? `Bet at least ${minBet(odds[side])} food on that long shot`
            : "Watch the match",
      "big",
      () => {
        se.watched[which] = save.day;
        startFight({
          kind: "season",
          which,
          match: m,
          bugs: [br.bugs[m.a], br.bugs[m.b]].map((b) => JSON.parse(JSON.stringify(b))),
          side: bet ? side : null,
          bet,
          odds,
          bid: local ? "local" : "regional",
        });
      },
      watched || (!!bet && side == null) || !betOk(bet, odds, side),
    ),
  );
  return box;
}

export function seasonPage(main) {
  const c = D.config;
  ensureSeason();
  const se = save.season,
    br = se.local;
  if (S.bet === undefined || S.bet > save.food) S.bet = 0;
  // the bet slider, shared by every bet on this page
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
  main.appendChild(betRow);
  main.appendChild(matchBox("local"));
  if (se.regional) main.appendChild(matchBox("regional"));
  // the bracket so far, and season bets
  const bx = el("div", "box");
  bx.appendChild(el("h2", "", `Season ${se.n} bracket`));
  const alive = new Set(
    br.bugs
      .map((b, i) => i)
      .filter((i) => br.rounds.every((r) => !r.some((m) => (m.a === i || m.b === i) && m.w != null && m.w !== i))),
  );
  br.rounds.forEach((r) => {
    bx.appendChild(
      el(
        "div",
        "muted",
        `<b>${ROUND_NAME(r.length)}:</b> ` +
          r
            .map((m) =>
              [m.a, m.b]
                .map((i) =>
                  m.w === i
                    ? `<b style="color:#ffd66b">${br.bugs[i].name}</b>`
                    : m.w != null
                      ? `<s>${br.bugs[i].name}</s>`
                      : br.bugs[i].name,
                )
                .join(" vs "),
            )
            .join(" · "),
      ),
    );
  });
  if (br.champ == null) {
    bx.appendChild(
      el(
        "div",
        "",
        `<b>Back a bug to win the season.</b> <span class="muted">Pays more the earlier you call it. Uses the bet amount above.</span>`,
      ),
    );
    const fr = el("div", "row");
    for (const i of alive) {
      const bug = br.bugs[i],
        cd = el("div", "bcard");
      cd.appendChild(portrait(bug, 50));
      cd.insertAdjacentHTML(
        "beforeend",
        `<div class="nm">${bug.name}</div><div class="odds" style="font-size:12px">pays ${futuresPays(br, i)}×</div>`,
      );
      cd.addEventListener("click", () => {
        const bet = Math.min(S.bet || 0, save.food);
        if (!bet) {
          toast("Set a bet amount first.");
          return;
        }
        save.food -= bet;
        br.futures.push({ i, amt: bet, pays: futuresPays(br, i) });
        writeSave();
        sfx("coin");
        toast(`${bet} food on <b>${bug.name}</b> to win the season, at ${futuresPays(br, i)}×.`);
        showArena();
      });
      fr.appendChild(cd);
    }
    bx.appendChild(fr);
  }
  if (br.futures.length)
    bx.appendChild(
      el(
        "div",
        "muted",
        "Your season bets: " + br.futures.map((f) => `${f.amt} on ${br.bugs[f.i].name} (${f.pays}×)`).join(", "),
      ),
    );
  main.appendChild(bx);
  // entering your own bug against a random local pro
  const bc = bracketCfg("local");
  const ent = el("div", "box");
  ent.id = "entry";
  ent.appendChild(el("h2", "", `Enter your own bug · ${bc.entry ? bc.entry + " food" : "free"}`));
  ent.appendChild(
    el(
      "div",
      "muted",
      `Your bug faces a random local pro you won't see until the fight starts. A win pays ${bc.prize} food. You can't bet on your own bug's fight. If it pops, it's gone.`,
    ),
  );
  const pickRow = el("div", "row");
  const eligible = save.bugs.filter((b) => !isPure(b.genes) && !b.juvenile && !busyToday(b));
  if (!S.entry || !eligible.find((b) => b.id === S.entry)) S.entry = eligible[0]?.id;
  for (const b of save.bugs) {
    const no = isPure(b.genes) || b.juvenile || busyToday(b);
    const cd = el("div", "bcard" + (S.entry === b.id ? " sel" : "") + (no ? " egg" : ""));
    cd.appendChild(portrait(b, 44, hurtOf(b)));
    cd.insertAdjacentHTML(
      "beforeend",
      `<div class="nm">${b.name}</div>${no ? `<div class="muted">${b.juvenile ? "hatchling" : busyToday(b) ? "resting" : "purebred"}</div>` : ""}`,
    );
    if (!no)
      cd.addEventListener("click", () => {
        S.entry = b.id;
        sfx("click");
        showArena();
      });
    pickRow.appendChild(cd);
  }
  ent.appendChild(pickRow);
  if (!eligible.length)
    ent.appendChild(el("div", "muted", "Purebreds can't compete. Breed a hybrid in the love tank first."));
  const me = bugById(S.entry);
  ent.appendChild(
    btn(
      me ? `Send in ${me.name}` : "No bugs to send",
      "",
      () => {
        me.busyDay = save.day;
        const pool = save.brackets.local.bugs;
        const opp = JSON.parse(JSON.stringify(pool[rint(0, pool.length - 1)]));
        save.food -= bc.entry;
        startFight({ kind: "entry", bid: "local", bugs: [me, opp] });
      },
      !me || save.food < bc.entry,
    ),
  );
  main.appendChild(ent);
  main.appendChild(studBox("local"));
  const note = el("div", "muted", "");
  note.id = "evonote";
  main.appendChild(note);
  updateEvoNote();
}

// Stud service: pay a pro's owner to breed it with one of your bugs. You get the egg; the pro goes home.
// Pros are shown as pictures only, like at the betting window: judge them by their looks.
export function studBox(bid) {
  const bc = bracketCfg(bid),
    fee = D.config.studFees[bid],
    pool = save.brackets[bid].bugs;
  const box = el("div", "box");
  box.appendChild(el("h2", "", `Stud service · ${bc.name} pros · ${fee} food`));
  box.appendChild(
    el(
      "div",
      "muted",
      "Pick a pro and one of your grown bugs. You take home an egg with both of their genes. It needs a free spot in your nest.",
    ),
  );
  const studs = pool.slice(0, 4);
  if (!S.stud || !studs.find((b) => b.id === S.stud)) S.stud = studs[0]?.id;
  const row = el("div", "row");
  for (const b of studs) {
    const cd = el("div", "bcard" + (S.stud === b.id ? " sel" : ""));
    cd.appendChild(portrait(b, 70));
    cd.insertAdjacentHTML("beforeend", `<div class="nm">${b.name}</div>`);
    cd.addEventListener("click", () => {
      S.stud = b.id;
      sfx("click");
      showArena();
    });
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
    cd.addEventListener("click", () => {
      S.studMate = b.id;
      sfx("click");
      showArena();
    });
    mr.appendChild(cd);
  }
  box.appendChild(mr);
  const stud = pool.find((b) => b.id === S.stud),
    mate = bugById(S.studMate),
    full = save.eggs.length >= eggCap() || save.bugs.length + save.eggs.length >= capacity();
  if (full) box.appendChild(el("div", "muted", "Your nest or tank is full."));
  box.appendChild(
    btn(
      stud && mate ? `Breed ${mate.name} with ${stud.name}` : "Pick a pro and a bug",
      "",
      () => {
        save.food -= fee;
        const egg = breed(mate, stud, tankBonus("mutate"));
        nurture(egg);
        mate.busyDay = save.day; // studding uses your bug up for the day, like the love tank
        egg.hatchDay = save.day + hatchTime();
        save.eggs.push(egg);
        writeSave();
        sfx("bubble");
        toast(
          `An egg from <b>${mate.name}</b> and the ${bc.name} pro <b>${stud.name}</b> is in your nest. It hatches in ${hatchTime()} day${hatchTime() > 1 ? "s" : ""}.`,
          3.5,
        );
        log("stud", mate.name, stud.name, fee);
        showArena();
      },
      !stud || !mate || full || save.food < fee,
    ),
  );
  return box;
}
