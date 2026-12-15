// The betting pieces every betting page shares: the stake bar, the runner cards and the bet slip.
// The stake lives in S.bet (food). The pick for each page lives in S[sideKey].
import { PLACE_NAMES, PLACE_PAYS, betOk, minBet, payout } from "./arena.js";
import { TEAM_COLORS } from "./arenamap.js";
import { sfx } from "./audio.js";
import { S, btn, el } from "./core.js";
import { portrait } from "./drawbug.js";
import { save } from "./save.js";

export const clampStake = () => {
  if (S.bet === undefined || !Number.isFinite(S.bet)) S.bet = 0;
  S.bet = Math.max(0, Math.min(S.bet, save.food));
  return S.bet;
};

// One row: how much to risk. Chips for the common amounts, a stepper for exact ones.
export function stakeBar(rerender) {
  const bet = clampStake();
  const bar = el("div", "stake");
  bar.appendChild(el("div", "stake-label", "YOUR STAKE"));
  const set = (v) => {
    S.bet = Math.max(0, Math.min(v, save.food));
    sfx("click");
    rerender();
  };
  const step = el("div", "stepper");
  step.appendChild(btn("−", "small alt", () => set(bet - 1), bet <= 0));
  step.appendChild(el("div", "stake-amt", `<b>${bet}</b><span>food</span>`));
  step.appendChild(btn("+", "small alt", () => set(bet + 1), bet >= save.food));
  bar.appendChild(step);
  const chips = el("div", "chips");
  const opts = [
    ["No bet", 0],
    ["1", 1],
    ["2", 2],
    ["5", 5],
    ["10", 10],
    ["Half", Math.floor(save.food / 2)],
    ["All in", save.food],
  ];
  for (const [label, v] of opts) {
    const c = el("button", "chip" + (bet === v ? " on" : ""), label);
    c.disabled = v > save.food || (label !== "No bet" && v === 0);
    c.addEventListener("click", () => set(v));
    chips.appendChild(c);
  }
  bar.appendChild(chips);
  bar.appendChild(el("div", "purse", `You have <b>${save.food}</b> food`));
  return bar;
}

// The cards for the bugs you can back. runners: [{ bug, sub }], odds: payout multipliers in the same order.
export function runnerRow({ runners, odds, sideKey, rerender, size = 120, extra }) {
  const bet = clampStake();
  const lowest = Math.min(...odds);
  const row = el("div", "runners" + (runners.length > 4 ? " many" : ""));
  runners.forEach((r, i) => {
    const o = odds[i];
    const picked = S[sideKey] === i;
    const card = el("div", "runner" + (picked ? " picked" : ""));
    card.style.setProperty("--lane", TEAM_COLORS[i % TEAM_COLORS.length]);
    const tag = o === lowest && odds.some((x) => x !== lowest) ? "Favourite" : o >= 8 ? "Long shot" : "";
    card.appendChild(el("div", "lane-dot"));
    if (tag) card.appendChild(el("div", "tag " + (tag === "Favourite" ? "fav" : "long"), tag));
    card.appendChild(portrait(r.bug, size));
    card.appendChild(el("div", "r-name", r.bug.name));
    if (r.sub) card.appendChild(el("div", "r-sub", r.sub));
    const place = PLACE_NAMES[Math.max(0, PLACE_PAYS.indexOf(o))];
    card.appendChild(
      el(
        "div",
        "r-odds",
        `<span class="x">×${o}</span><span class="r-rate">${place && PLACE_PAYS.includes(o) && odds.length > 2 ? "rated " + place : "pays " + o + " for 1"}</span>`,
      ),
    );
    if (bet > 0) card.appendChild(el("div", "r-win", `${bet} → <b>${payout(bet, o)}</b>`));
    card.appendChild(el("div", "r-pick", picked ? "✓ Your pick" : "Back this bug"));
    card.addEventListener("click", () => {
      S[sideKey] = picked ? null : i;
      sfx("click");
      rerender();
    });
    row.appendChild(card);
  });
  if (extra) row.appendChild(extra);
  return row;
}

// Works out the slip's message and whether the go button is allowed.
export function slipState({ bet, side, odds, watched, watchLabel, doneLabel }) {
  if (watched) return { ok: false, text: doneLabel || "You've watched today's. End the day for the next one." };
  if (bet && side == null) return { ok: false, text: "Pick a bug to put your stake on." };
  if (!betOk(bet, odds, side))
    return { ok: false, text: `That long shot needs a stake of at least ${minBet(odds[side])} food.` };
  return { ok: true, text: bet ? "" : "No stake: you'll just watch.", label: watchLabel };
}

// The bet slip: what you picked, what it costs, what it pays, and the go button.
export function betSlip({ names, odds, sideKey, watched, watchLabel, doneLabel, onGo }) {
  const bet = clampStake();
  const side = S[sideKey];
  const st = slipState({ bet, side, odds, watched, watchLabel, doneLabel });
  const slip = el("div", "slip");
  const lines = el("div", "slip-lines");
  if (side != null && bet > 0) {
    const win = payout(bet, odds[side]);
    lines.innerHTML =
      `<div><span>Backing</span><b>${names[side]}</b></div>` +
      `<div><span>Stake</span><b>${bet} food</b></div>` +
      `<div><span>If it wins</span><b class="up">${win} food (+${win - bet})</b></div>` +
      `<div><span>If it loses</span><b class="down">−${bet} food</b></div>`;
  } else {
    lines.innerHTML = `<div class="slip-empty">${st.text || "Pick a bug and a stake to build your slip."}</div>`;
  }
  slip.appendChild(lines);
  if (!st.ok && st.text && side != null && bet > 0) slip.appendChild(el("div", "slip-warn", st.text));
  const goLabel = watched
    ? doneLabel || "Already watched today"
    : bet && side != null
      ? `Place bet and ${watchLabel.toLowerCase()}`
      : watchLabel;
  slip.appendChild(btn(goLabel, "big", () => onGo(bet && side != null ? side : null, bet), !st.ok));
  return slip;
}
