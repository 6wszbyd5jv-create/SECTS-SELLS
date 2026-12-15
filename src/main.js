// Starts the game: the frame loop, the title screen and boot.
import { showArena } from "./arena.js";
import { AUTO, DPR, H, S, W, ctx, cv, el, params, setViewSize, tickToast, toast } from "./core.js";
import { loadData } from "./data.js";
import "./input.js"; // mouse, touch and keyboard: it only adds listeners, so nothing is imported from it
import { autopilot, runDevTool } from "./devtools.js";
import { drawFight, fitView } from "./fightdraw.js";
import { endFight, updateHud } from "./fightui.js";
import { migrate } from "./migrate.js";
import { clamp } from "./rng.js";
import { sandboxRecord, sandboxRound } from "./sandbox.js";
import { loadSave, resetSave, save } from "./save.js";
import { ensureSeason, nextMatch } from "./seasons.js";
import { TANK_ZOOM, buildScene, drawTank, showTitle, updateTank } from "./tank.js";

function resize() {
  setViewSize(window.innerWidth, window.innerHeight, Math.min(2, window.devicePixelRatio || 1));
  cv.width = Math.floor(W * DPR);
  cv.height = Math.floor(H * DPR);
  if (S.scene) {
    const old = S.scene;
    buildScene();
    for (const b of S.tank.values())
      b.moveBy(
        clamp((b.x * S.scene.W) / old.W, b.r * 2, S.scene.W - b.r * 2) - b.x,
        clamp((b.y * S.scene.H) / old.H, b.r * 2, S.scene.H - b.r * 2) - b.y,
      );
  }
}

window.addEventListener("resize", resize);

// ---------------------------------------------------------------- frame
let last = performance.now(),
  acc = 0;

// One frame. If anything in it throws, the error is logged and the next frame still runs (a thrown frame used to
// stop the loop for good, leaving the canvas blank while the menus kept working).
function frame(now) {
  try {
    frameBody(now);
  } catch (err) {
    console.error("frame error", err);
    if (!S.frameErr) {
      S.frameErr = true;
      toast("Something went wrong drawing that. It's been noted.", 3);
    }
  }
  requestAnimationFrame(frame);
}

function frameBody(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  S.t += dt;
  tickToast(dt);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#2a3b2a");
  bg.addColorStop(1, "#151d14");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  for (const p of S.bubbles) {
    p.t += dt;
    p.y += p.vy * dt;
  }
  S.bubbles = S.bubbles.filter((p) => p.t < p.life);

  if (S.screen !== "tank") cv.style.cursor = "default";
  if (S.screen === "tank" || S.screen === "title") {
    updateTank(dt);
    drawTank();
  } else if (S.screen === "fight" && S.fight) {
    const f = S.fight;
    const view = fitView(f.map, { x: 16, y: 66, w: W - 32, h: H - 76 });
    if (!S.paused) {
      acc += dt * S.speed;
      let n = 0;
      while (acc >= 1 / 120 && n++ < 80) {
        f.step(1 / 120);
        acc -= 1 / 120;
      }
      // the loser pops; the winner strolls about for a moment before the results
      if (f.over && !f.ended && f.afterT > 2.2) {
        f.ended = true;
        if (S.sandbox) {
          sandboxRecord();
          sandboxRound();
        } else endFight();
      }
    }
    drawFight(ctx, f, view, DPR, S.t);
    if (!f.ended) updateHud();
    if (S.paused) {
      ctx.fillStyle = "rgba(0,0,0,.45)";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 40px system-ui";
      ctx.textAlign = "center";
      ctx.fillText("Paused", W / 2, H / 2);
      ctx.font = "18px system-ui";
      ctx.fillText("Press P or click to resume", W / 2, H / 2 + 34);
    }
  }
  if (AUTO) autopilot(dt);
}

// ---------------------------------------------------------------- boot
async function boot() {
  if (params.has("debug"))
    window.__bb = {
      S,
      save: () => save,
      TANK_ZOOM,
      nextMatch: (b) => nextMatch(b),
      ensureSeason: () => ensureSeason(),
      showArena: () => showArena(),
    }; // test hook: read positions from the console
  resize();
  requestAnimationFrame(frame);
  try {
    await loadData();
  } catch (e) {
    document.body.appendChild(el("div", "err", String(e.message || e)));
    console.error(e);
    return;
  }
  if (runDevTool()) return;
  loadSave();
  if (AUTO) resetSave();
  migrate();
  if (params.has("watch")) {
    S.watchList = params.get("watch").split(",");
    S.sbCfg = { n: S.watchList.length, mine: false, evolve: false };
    S.sbStats = { rounds: 0, seen: {}, won: {} };
    S.sandbox = { round: 0 };
    sandboxRound();
    return;
  }
  showTitle();
}

boot();
