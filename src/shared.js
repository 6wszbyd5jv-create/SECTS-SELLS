// Small helpers shared by the fight files.

export const TAU = Math.PI * 2;

export const angDiff = (a, b) => ((a - b + Math.PI * 3) % TAU) - Math.PI;

// The clock for movement wobble. While a Fight is stepping it is the fight's own time, so a replayed fight
// wobbles exactly the same. Anywhere else (the tank) it is the real clock.
let fightClock = null;
export const now = () => fightClock ?? performance.now();
export function setClock(ms) {
  const prev = fightClock;
  fightClock = ms;
  return prev;
}
