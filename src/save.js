const KEY = "broodbrawl.bugs.v1";
export const save = { started: false, day: 1, food: 0, bugs: [], eggs: [], nextId: 1, fights: 0, wins: 0, deaths: 0, bestStreak: 0, streak: 0, items: [], catcher: null, opp: null };

export function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s && Array.isArray(s.bugs)) Object.assign(save, s);
  } catch { /* fresh start */ }
  return save;
}

export function writeSave() {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* storage blocked */ }
}

export function resetSave() {
  Object.assign(save, { started: false, day: 1, food: 0, bugs: [], eggs: [], nextId: 1, fights: 0, wins: 0, deaths: 0, bestStreak: 0, streak: 0, items: [], catcher: null, opp: null });
}
