// Stompathon page.
import { showArena } from "./arena.js";
import { sfx } from "./audio.js";
import { hurtOf } from "./bug.js";
import { S, btn, bugById, el } from "./core.js";
import { portrait } from "./drawbug.js";
import { startFight } from "./fightui.js";
import { save } from "./save.js";
import { busyToday } from "./tank.js";

// ---------------------------------------------------------------- stompathon
// Over N: it survives at least N stomps (pays 2N). Under N: it's squashed before stomp N (pays more the lower N is).
// The bug never comes back: a giant shoe gets everyone in the end.
export const stompPays = (line, call) => (call === "over" ? 2 * line : Math.max(2, 22 - 2 * line));

export function stompPage(main) {
  const box = el("div", "box");
  box.appendChild(el("h2", "", "Stompathon"));
  box.appendChild(
    el(
      "div",
      "muted",
      "A shadow appears, grows, and then a giant shoe comes down. A bug that notices the shadow in time runs for it; one that's caught might just survive, if it's tough. Each stomp comes faster than the last. No bug survives the Stompathon: you're betting on how long it lasts.",
    ),
  );
  S.stompLine ||= 4;
  S.stompCall ||= "over";
  const ok = (b) => !b.juvenile && !busyToday(b);
  if (!S.stompBug || !save.bugs.find((b) => b.id === S.stompBug && ok(b))) S.stompBug = save.bugs.find(ok)?.id;
  const pr = el("div", "row");
  for (const b of save.bugs) {
    const good = ok(b);
    const cd = el("div", "bcard" + (S.stompBug === b.id ? " sel" : "") + (good ? "" : " egg"));
    cd.appendChild(portrait(b, 50, hurtOf(b)));
    cd.insertAdjacentHTML(
      "beforeend",
      `<div class="nm">${b.name}</div>${good ? "" : `<div class="muted">${b.juvenile ? "hatchling" : "resting"}</div>`}`,
    );
    if (good)
      cd.addEventListener("click", () => {
        S.stompBug = b.id;
        sfx("click");
        showArena();
      });
    pr.appendChild(cd);
  }
  box.appendChild(pr);
  const lr = el("div", "row betrow");
  lr.appendChild(el("span", "", "<b>Line:</b>"));
  const slider = el("input");
  slider.type = "range";
  slider.min = 1;
  slider.max = 15;
  slider.value = S.stompLine;
  slider.style.width = "220px";
  const lab = el("b", "food", `${S.stompLine} stomps`);
  slider.addEventListener("input", () => {
    S.stompLine = Number(slider.value);
    lab.textContent = `${S.stompLine} stomps`;
  });
  slider.addEventListener("change", () => showArena());
  lr.appendChild(slider);
  lr.appendChild(lab);
  lr.appendChild(
    btn(`Over · pays ${stompPays(S.stompLine, "over")}`, "small" + (S.stompCall === "over" ? "" : " alt"), () => {
      S.stompCall = "over";
      showArena();
    }),
  );
  lr.appendChild(
    btn(`Under · pays ${stompPays(S.stompLine, "under")}`, "small" + (S.stompCall === "under" ? "" : " alt"), () => {
      S.stompCall = "under";
      showArena();
    }),
  );
  box.appendChild(lr);
  const me = bugById(S.stompBug),
    N = S.stompLine;
  box.appendChild(
    el(
      "div",
      "muted",
      me
        ? S.stompCall === "over"
          ? `If ${me.name} survives ${N} stomp${N > 1 ? "s" : ""} or more, you win ${stompPays(N, "over")} food.`
          : `If ${me.name} is squashed before stomp ${N + 0}, so it survives fewer than ${N}, you win ${stompPays(N, "under")} food.`
        : "No bug to send.",
    ),
  );
  box.appendChild(
    btn(
      me
        ? S.stompArm === me.id
          ? `Really send ${me.name}? It won't come back.`
          : `Send ${me.name} into the Stompathon`
        : "No bug to send",
      "big red",
      () => {
        if (S.stompArm !== me.id) {
          S.stompArm = me.id;
          showArena();
          return;
        }
        S.stompArm = null;
        startFight({ kind: "stomp", stomp: true, bugs: [me], line: N, call: S.stompCall });
      },
      !me || save.bugs.length <= 1,
    ),
  );
  if (save.bugs.length <= 1) box.appendChild(el("div", "muted", "That's your last bug: keep it."));
  main.appendChild(box);
}
