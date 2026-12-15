// Background worker: breeds the professional bracket bugs by running arena generations
// out of sight. Each generation: two 8-bug brawls; the top 2 of each, plus two fresh purebreds,
// parent the next 16. Only bred bugs are kept, so every pro is a hybrid.
import { loadData } from "./data.js";
import { breed, makeBug, randomSpeciesBug } from "./bug.js";
import { Fight } from "./fight.js";
import { genArena } from "./arenamap.js";

let ready = loadData();

function brawl(bugs) {
  const n = bugs.length,
    size = Math.round(125 * Math.sqrt(n));
  const f = new Fight(genArena(Math.floor(Math.random() * 1e9), size, size), bugs, { quiet: true });
  while (!f.over) f.step(1 / 120);
  return f.ranking().map((i) => bugs[i]);
}

const fresh = (b) => {
  const c = JSON.parse(JSON.stringify(b));
  c.hp = c.genes.hearts * 2 + (c.genes.size - 1);
  c.legs = c.genes.morph.legs.map(() => true);
  c.armor = c.genes.parts.segs.map((s) => s.feat === "armor");
  return c;
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];

async function evolve({ bracket, gens, seed }) {
  await ready;
  let pop = seed && seed.length ? seed.map(fresh) : [];
  while (pop.length < 16) pop.push(randomSpeciesBug({ wild: true }));
  pop = pop.slice(0, 16);
  for (let g = 0; g < gens; g++) {
    const a = brawl(pop.slice(0, 8)),
      b = brawl(pop.slice(8, 16));
    // fresh purebreds each generation keep the gene pool from collapsing to one build
    const parents = [a[0], a[1], b[0], b[1], randomSpeciesBug(), randomSpeciesBug()].map(fresh);
    const next = [];
    while (next.length < 16) {
      const p = pick(parents),
        q = pick(parents.filter((x) => x !== p));
      const egg = breed(p, q, 0.05);
      next.push(makeBug(egg.genes, { hue: egg.hue, parents: egg.parents, gen: egg.gen }));
    }
    pop = next;
    postMessage({ progress: { bracket, gen: g + 1, gens } });
  }
  postMessage({ done: { bracket, bugs: pop.map(fresh) } });
}

onmessage = (e) => {
  evolve(e.data).catch((err) => postMessage({ error: String((err && err.message) || err) }));
};
