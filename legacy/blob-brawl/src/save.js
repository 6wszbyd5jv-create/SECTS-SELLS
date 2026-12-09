const KEY = "broodbrawl.save.v1";
export const save = { nextId: 1, food: 0, blobs: [], runs: 0, bestWins: 0, lost: 0, born: 0, started: false };

export function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s && Array.isArray(s.blobs)) Object.assign(save, s);
  } catch { /* fresh start */ }
  return save;
}

export function writeSave() {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* storage full or blocked */ }
}

export function wipeSave() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
