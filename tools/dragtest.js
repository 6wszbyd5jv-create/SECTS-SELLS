// Pick-up test, run in the page with ?debug (tools/check.ps1 -Query "?debug" -Eval (Get-Content tools/dragtest.js -Raw)).
// Picks one bug up with the tweezers, drags it across a second bug, and logs how smooth it was.
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  document.querySelector(".modal button")?.click();
  await sleep(1500);
  const { S, TANK_ZOOM: Z } = window.__bb;
  const sc = S.scene,
    cv = document.getElementById("world");
  const bugs = [...S.tank.values()];
  const A = bugs[0],
    B = bugs[1];
  const scr = (x, y) => ({ clientX: sc.ox + x * Z, clientY: sc.oy + y * Z, bubbles: true });
  const fire = (target, type, x, y) => target.dispatchEvent(new PointerEvent(type, scr(x, y)));
  const rel = (c) =>
    c.legs.map((l) => {
      const a = c.legAttach(l);
      return [l.fx - a.x, l.fy - a.y];
    });
  // grab it off-centre, the way a person would, and see if it jumps on the first move
  const g0 = [A.x, A.y];
  fire(cv, "pointerdown", A.x + A.r, A.y + A.r * 0.5);
  fire(cv, "pointermove", A.x + A.r + 1, A.y + A.r * 0.5);
  const grabJump = Math.hypot(A.x - g0[0], A.y - g0[1]);
  console.log(
    "DRAGTEST screen=" +
      S.screen +
      " drag=" +
      (S.drag ? S.drag.kind : "none") +
      " zoom=" +
      Z +
      " A=" +
      A.x.toFixed(0) +
      "," +
      A.y.toFixed(0),
  );
  let maxFoot = 0,
    maxPull = 0,
    maxB = 0,
    maxBody = 0,
    prevRelA = rel(A),
    prevB = [B.x, B.y],
    prevA = [A.x, A.y];
  // drag A from where it is to B, then circle around B
  for (let i = 0; i < 90; i++) {
    const t = i / 90;
    const ang = i * 0.15;
    const tx = A.x * (1 - Math.min(1, t * 2)) + B.x * Math.min(1, t * 2) + Math.cos(ang) * 6;
    const ty = A.y * (1 - Math.min(1, t * 2)) + B.y * Math.min(1, t * 2) + Math.sin(ang) * 6;
    fire(cv, "pointermove", tx, ty);
    await frame();
    const r = rel(A);
    r.forEach((p, k) => {
      maxFoot = Math.max(
        maxFoot,
        Math.hypot(p[0] - prevRelA[k][0], p[1] - prevRelA[k][1]) / (A.legReach(A.legs[k]) || 1),
      );
    });
    prevRelA = r;
    maxPull = Math.max(maxPull, Math.hypot(A.x - tx, A.y - ty));
    maxB = Math.max(maxB, Math.hypot(B.x - prevB[0], B.y - prevB[1]));
    prevB = [B.x, B.y];
    maxBody = Math.max(maxBody, Math.hypot(A.x - prevA[0], A.y - prevA[1]));
    prevA = [A.x, A.y];
  }
  // drop it right on top of B, then watch both for a second
  window.dispatchEvent(new PointerEvent("pointerup", scr(B.x, B.y)));
  let dropMove = 0,
    dropFoot = 0;
  let pa = [A.x, A.y],
    pb = [B.x, B.y],
    pr = rel(A);
  for (let i = 0; i < 60; i++) {
    await frame();
    dropMove = Math.max(dropMove, Math.hypot(A.x - pa[0], A.y - pa[1]), Math.hypot(B.x - pb[0], B.y - pb[1]));
    pa = [A.x, A.y];
    pb = [B.x, B.y];
    const r = rel(A);
    r.forEach((p, k) => {
      dropFoot = Math.max(dropFoot, Math.hypot(p[0] - pr[k][0], p[1] - pr[k][1]) / (A.legReach(A.legs[k]) || 1));
    });
    pr = r;
  }
  console.log(
    `DRAGTEST after drop: fastest bug ${dropMove.toFixed(1)} px per frame | held bug leg jump ${dropFoot.toFixed(2)} legs | first grab jump ${grabJump.toFixed(1)} px`,
  );
  console.log(
    `DRAGTEST held-bug leg jump per frame ${maxFoot.toFixed(2)} legs | held bug off the cursor by up to ${maxPull.toFixed(1)} px | other bug shoved up to ${maxB.toFixed(1)} px per frame | held bug moved up to ${maxBody.toFixed(1)} px per frame`,
  );
})();
