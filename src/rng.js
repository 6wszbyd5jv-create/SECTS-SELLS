// The generator everything uses by default. A Fight swaps in its own seeded one while it runs (setRandom),
// so fights can be replayed exactly. Outside a fight it is plain Math.random.
let current = Math.random;
export const random = () => current();
export function setRandom(fn) {
  const prev = current;
  current = fn;
  return prev;
}
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const rnd = (a = 0, b = 1, r = random) => a + (b - a) * r();
export const rint = (a, b, r = random) => Math.floor(a + (b - a + 1) * r());
export const pick = (arr, r = random) => arr[Math.floor(r() * arr.length)];
export const chance = (p, r = random) => r() < p;
export function weighted(rows, wfn, r = random) {
  const total = rows.reduce((s, x) => s + wfn(x), 0);
  let v = r() * total;
  for (const x of rows) {
    v -= wfn(x);
    if (v <= 0) return x;
  }
  return rows[rows.length - 1];
}
export function shuffle(arr, r = random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
