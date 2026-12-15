// Save data lives in the browser's localStorage. The key was renamed from "broodbrawl.bugs.v1"
// when the game became 'Sects Sells; an old save is picked up once and moved to the new key.
const KEY = "sectssells.save.v1";
const OLD_KEY = "broodbrawl.bugs.v1";

const defaults = () => ({
  started: false,
  day: 1,
  food: 0,
  bugs: [],
  eggs: [],
  nextId: 1,
  fights: 0,
  wins: 0,
  deaths: 0,
  bestStreak: 0,
  streak: 0,
  items: [],
  catcher: null,
  opp: null,
});

export const save = defaults();

// Keep only fields we know about, with the right type, so an older or damaged save
// can never leave a field missing (undefined) or the wrong kind of value.
function merge(s) {
  const d = defaults();
  for (const k of Object.keys(d)) {
    if (!(k in s) || s[k] === undefined) continue;
    const ok = Array.isArray(d[k])
      ? Array.isArray(s[k])
      : typeof d[k] === "number"
        ? Number.isFinite(s[k])
        : typeof d[k] === "boolean"
          ? typeof s[k] === "boolean"
          : true;
    if (ok) d[k] = s[k];
  }
  // Other fields (such as pro brackets) are kept as they are.
  for (const k of Object.keys(s)) if (!(k in d)) d[k] = s[k];
  return d;
}

export function loadSave() {
  try {
    let raw = localStorage.getItem(KEY);
    let fromOld = false;
    if (raw === null) {
      raw = localStorage.getItem(OLD_KEY);
      fromOld = raw !== null;
    }
    const s = JSON.parse(raw || "null");
    if (s && typeof s === "object" && Array.isArray(s.bugs)) {
      Object.assign(save, merge(s));
      if (fromOld) {
        writeSave();
        try {
          localStorage.removeItem(OLD_KEY);
        } catch {
          /* storage blocked */
        }
      }
    }
  } catch {
    /* fresh start */
  }
  return save;
}

export function writeSave() {
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    /* storage blocked */
  }
}

export function resetSave() {
  for (const k of Object.keys(save)) delete save[k];
  Object.assign(save, defaults());
}
