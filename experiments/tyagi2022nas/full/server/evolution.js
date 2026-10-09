// Process 2: evolutionary architecture search over the shared-weight template.
import { randomMask, maskToArch, archToMask, archPaths, pathKey } from './template.js';
import { evaluateArch } from './supernet.js';

export const SEARCH_DEFAULTS = { populationSize: 20, elites: 5, tournament: 3, mutationRate: 0.15 };

let idCounter = 0;
const withId = (arch, mask, origin) => ({ id: `a${++idCounter}`, ...arch, mask, origin });

export function createSearch() {
  return {
    generation: 0,
    population: [],      // population_1
    archive: new Map(),  // every evaluated candidate (sig -> entry), feeds validation_scores_1
    pathFitness: {},     // path_fitness_1
    pathFrequency: {},   // path_frequency_1
    history: [],
    restrict: null,      // search-space restriction from a spatial region (process 4)
    injected: [],        // focused_candidates_1 waiting to join the population
    lastElites: [],
    lastParents: [],
  };
}

// [tool generate] + [tool translate]: initial candidate_masks_1 -> population_1
export function initialPopulation(search, template, rng, size = SEARCH_DEFAULTS.populationSize) {
  search.population = Array.from({ length: size }, () => {
    const mask = randomMask(template, rng, search.restrict);
    return withId(maskToArch(template, mask), mask, 'random');
  });
}

// After a template edit (template_3) candidates are repaired to the new search space.
export function repairPopulation(search, template, rng) {
  search.population = search.population.map((a) => {
    const mask = archToMask(template, a, rng);
    return { ...withId(maskToArch(template, mask), mask, a.origin), acc: undefined };
  });
  // Path fitness of removed paths is dropped; the archive stays for comparison.
  const valid = new Set(template.cells.flatMap((c) => c.edges.flatMap((e) => e.ops.map((o) => pathKey(e.key, o)))));
  for (const k of Object.keys(search.pathFitness)) if (!valid.has(k)) delete search.pathFitness[k];
}

// [tool evaluate]: validation_scores_1
export function evaluatePopulation(search, weights, template, dataset) {
  for (const a of search.population) {
    if (a.acc !== undefined) continue; // already scored with the current weights
    a.acc = evaluateArch(weights, template, a, dataset.val);
    search.archive.set(a.sig, { id: a.id, sig: a.sig, cells: a.cells, acc: a.acc, generation: search.generation, templateVersion: template.version });
  }
}

// [tool evaluate]: path_fitness_1 — mean accuracy of candidates using each path, smoothed over generations.
export function updatePathFitness(search) {
  const sum = {}, cnt = {};
  for (const a of search.population) for (const p of archPaths(a)) {
    sum[p] = (sum[p] || 0) + a.acc;
    cnt[p] = (cnt[p] || 0) + 1;
  }
  for (const p of Object.keys(sum)) {
    const now = sum[p] / cnt[p];
    search.pathFitness[p] = search.pathFitness[p] === undefined ? now : 0.5 * search.pathFitness[p] + 0.5 * now;
  }
}

// [tool extract]: path_frequency_1 — share of the population that uses each path (process 5).
export function pathFrequency(population) {
  const f = {};
  for (const a of population) for (const p of archPaths(a)) f[p] = (f[p] || 0) + 1 / population.length;
  return f;
}

// [tool select]: elite_candidates_1 + parents_1
export function selectElitesAndParents(search, rng, opts = SEARCH_DEFAULTS) {
  const sorted = [...search.population].sort((a, b) => b.acc - a.acc);
  const elites = sorted.slice(0, opts.elites);
  const nChildren = search.population.length - elites.length;
  const parents = [];
  for (let i = 0; i < nChildren * 2; i++) {
    let best = null;
    for (let k = 0; k < opts.tournament; k++) {
      const c = rng.pick(search.population);
      if (!best || c.acc > best.acc) best = c;
    }
    parents.push(best);
  }
  return { elites, parents };
}

// [tool compose]: child_masks_1 by uniform crossover of two parents' masks (per edge).
export function crossover(parents, rng) {
  const children = [];
  for (let i = 0; i + 1 < parents.length; i += 2) {
    const a = parents[i].mask, b = parents[i + 1].mask;
    children.push(a.map((cell, ci) => cell.map((m, ei) => [...(rng() < 0.5 ? m : b[ci][ei])])));
  }
  return children;
}

// [tool modify]: child_masks_2 by mutation; new ops are drawn in proportion to path fitness
// and only from the restricted subspace when the user has steered the search.
export function mutate(masks, template, search, rng, rate = SEARCH_DEFAULTS.mutationRate) {
  return masks.map((mask) => mask.map((cell, ci) => cell.map((m, ei) => {
    const e = template.cells[ci].edges[ei];
    const restricted = search.restrict?.[e.key]?.filter((o) => e.ops.includes(o));
    const choices = restricted?.length ? restricted : e.ops;
    const current = e.ops[m.indexOf(1)];
    const outside = !choices.includes(current);
    if (!outside && rng() >= rate) return m;
    const w = choices.map((o) => (search.pathFitness[pathKey(e.key, o)] ?? 0.5) + 0.05);
    let r = rng() * w.reduce((s, x) => s + x, 0), pick = choices[0];
    for (let k = 0; k < choices.length; k++) { r -= w[k]; if (r <= 0) { pick = choices[k]; break; } }
    return e.ops.map((o) => (o === pick ? 1 : 0));
  })));
}

// One full generation: evaluate -> fitness -> select -> crossover -> mutate -> translate -> compose.
export function runGeneration(search, weights, template, dataset, rng) {
  if (search.population.length === 0) initialPopulation(search, template, rng);
  evaluatePopulation(search, weights, template, dataset);
  updatePathFitness(search);
  search.pathFrequency = pathFrequency(search.population);
  const accs = search.population.map((a) => a.acc);
  search.history.push({
    generation: search.generation,
    best: Math.max(...accs),
    mean: accs.reduce((s, x) => s + x, 0) / accs.length,
    templateVersion: template.version,
    steered: !!search.restrict,
  });
  const { elites, parents } = selectElitesAndParents(search, rng);
  search.lastElites = elites.map((e) => e.id);
  search.lastParents = [...new Set(parents.map((p) => p.id))];
  const childMasks1 = crossover(parents, rng);
  const childMasks2 = mutate(childMasks1, template, search, rng);
  let offspring = childMasks2.map((m) => withId(maskToArch(template, m), m, 'offspring'));
  if (search.injected.length) {
    // focused_candidates_1 from a region selection replace part of the offspring.
    const inj = search.injected.splice(0, offspring.length);
    offspring = [...inj, ...offspring].slice(0, offspring.length);
  }
  const keptElites = elites.map((e) => ({ ...e, origin: 'elite' }));
  search.population = [...keptElites, ...offspring];
  search.generation++;
  evaluatePopulation(search, weights, template, dataset);
}

export function newCandidate(template, mask, origin) {
  return withId(maskToArch(template, mask), mask, origin);
}
