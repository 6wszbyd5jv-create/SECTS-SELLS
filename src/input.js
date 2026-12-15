// Mouse, touch and keyboard.
import { initAudio, isMuted, setMuted, sfx, suspend } from "./audio.js";
import { AUTO, S, cv, toast } from "./core.js";
import { setPaused } from "./fightui.js";
import { clamp, rnd } from "./rng.js";
import { save, writeSave } from "./save.js";
import { TANK_ZOOM, inLove, itemSpots, loveBox, mainBox, renderTank, tableLayout, toggleSel } from "./tank.js";

// ---------------------------------------------------------------- input
// The terrarium tools: the cursor is always tweezers. Grab a bug or a decoration and drop it somewhere else (a quick
// click on a bug selects it); grab a pellet from the bowl and drop it in the tank to feed; drop a bug in the grinder.
export const tankXY = (e) => ({ x: (e.clientX - S.scene.ox) / TANK_ZOOM, y: (e.clientY - S.scene.oy) / TANK_ZOOM });

export const inRect = (px, py, r) => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;

cv.addEventListener("pointerdown", (e) => {
  initAudio();
  if (S.screen === "tank" && S.scene) {
    const { x, y } = tankXY(e),
      sc = S.scene,
      T = tableLayout();
    // the bowl: take a pellet
    if (Math.hypot((e.clientX - T.bowl.x) / T.bowl.rx, (e.clientY - T.bowl.y) / (T.bowl.ry * 1.6)) < 1) {
      if (save.food < 1) {
        toast("The bowl is empty. Win some food in the Arena, or grind a bug.");
        return;
      }
      S.drag = { kind: "pellet" };
      return;
    }
    if (x < 0 || y < 0 || x > sc.W || y > sc.H) return;
    for (const b of [...S.tank.values()].reverse())
      if (S.hopper?.id !== b.bug.id && Math.hypot(x - b.x, y - b.y) < b.r * 1.7) {
        // keep the spot you grabbed it by under the tweezers, so it doesn't jump to centre itself on the cursor
        S.drag = { kind: "bug", c: b, sx: x, sy: y, ox: b.x - x, oy: b.y - y, moved: false };
        return;
      }
    for (const it of itemSpots())
      if (Math.hypot(x - it.x, y - it.y) < it.r + 6) {
        S.drag = { kind: "item", id: it.id, sx: x, sy: y, moved: false };
        return;
      }
  } else if (S.screen === "fight" && S.paused) setPaused(false);
});

cv.addEventListener("pointermove", (e) => {
  if (S.screen !== "tank" || !S.scene) return;
  const { x, y } = tankXY(e),
    sc = S.scene;
  S.cursor = { x, y, sx: e.clientX, sy: e.clientY, in: x >= 0 && y >= 0 && x <= sc.W && y <= sc.H };
  cv.style.cursor = "none";
  S.hover = null;
  for (const b of S.tank.values())
    if (S.hopper?.id !== b.bug.id && Math.hypot(x - b.x, y - b.y) < b.r * 1.7) S.hover = b.bug.id;
  const d = S.drag;
  if (!d || d.kind === "pellet") return;
  if (Math.hypot(x - d.sx, y - d.sy) > 4) d.moved = true;
  if (d.kind === "bug")
    d.c.moveBy(x + d.ox - d.c.x, y + d.oy - d.c.y); // it follows the tweezers anywhere, even off over the table
  else {
    const mw = mainBox().x1;
    save.itemPos[d.id] = { fx: clamp(x, 14, mw - 14) / mw, fy: clamp(y, 14, sc.H - 14) / sc.H };
  }
});

window.addEventListener("pointerup", (e) => {
  const d = S.drag;
  S.drag = null;
  if (!d || S.screen !== "tank") return;
  const sc = S.scene,
    { x, y } = tankXY(e),
    inTank = x >= 0 && y >= 0 && x <= sc.W && y <= sc.H;
  if (d.kind === "item") {
    writeSave();
    return;
  }
  if (d.kind === "pellet") {
    // a pellet dropped in the tank stays there for a hungry bug; anywhere else it goes back in the bowl
    if (inTank) {
      save.food -= 1;
      S.pellets.push({ x, y, a: rnd(0, 3) });
      writeSave();
      sfx("click");
      renderTank();
    }
    return;
  }
  const c = d.c,
    id = c.bug.id;
  if (!d.moved) {
    toggleSel(id);
    return;
  }
  // dropped in the grinder's hopper: it waits there until you confirm
  if (
    inRect(e.clientX, e.clientY, {
      ...tableLayout().hopper,
      y: tableLayout().hopper.y - 30,
      h: tableLayout().hopper.h + 30,
    })
  ) {
    if (save.bugs.length <= 1) {
      toast("That's your last bug: keep it.");
    } else {
      S.hopper = { id };
      save.love = (save.love || []).filter((x2) => x2 !== id);
      sfx("click");
      renderTank();
      return;
    }
  }
  // dropped on the love-tank side of the glass: in (it holds two); dropped on the main side: out
  save.love ||= [];
  const wantLove = c.x > loveBox().x0 - 3 && inTank;
  if (wantLove && !inLove(id)) {
    if (save.love.length >= 2) toast("The love tank only holds two bugs.");
    else save.love.push(id);
  }
  if (!wantLove && inLove(id) && inTank) save.love = save.love.filter((x2) => x2 !== id);
  const box = inLove(id) ? loveBox() : mainBox();
  c.moveBy(
    clamp(c.x, box.x0 + c.r * 1.5, box.x1 - c.r * 1.5) - c.x,
    clamp(c.y, box.y0 + c.r * 1.5, box.y1 - c.r * 1.5) - c.y,
  );
  writeSave();
  sfx("click");
  renderTank();
});

cv.addEventListener("pointerleave", () => {
  if (S.cursor) S.cursor.in = false;
  cv.style.cursor = "default";
});
window.addEventListener("pointerdown", () => initAudio(), { capture: true });

window.addEventListener("keydown", (e) => {
  if ((e.key === "p" || e.key === "P") && S.screen === "fight") setPaused(!S.paused);
  if (e.key === "m" || e.key === "M") {
    setMuted(!isMuted());
    if (S.screen === "tank") renderTank();
  }
});

window.addEventListener("blur", () => {
  if (S.screen === "fight" && !AUTO && !S.fight?.over) setPaused(true);
  suspend(true);
});

window.addEventListener("focus", () => suspend(false));

document.addEventListener("visibilitychange", () => suspend(document.hidden));
