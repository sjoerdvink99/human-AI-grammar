// Process 2 — evolutionary search over paths of the supernet using the shared weights.
// Masks (artifact numeric) are flat one-hot vectors of length layers × OP_KINDS.length.
import { OP_KINDS, PARAMETRIC, enabledOps, accuracy } from './supernet.mjs';

const K = OP_KINDS.length;

export function opsToMask(ops) {
  const m = new Array(ops.length * K).fill(0);
  ops.forEach((kind, l) => (m[l * K + OP_KINDS.indexOf(kind)] = 1));
  return m;
}

// [tool generate] template -> candidate_masks_1*: random valid masks, optionally seeded.
export function generateMasks(template, n, rng, seeds = []) {
  const out = seeds.slice(0, n).map((m) => [...m]);
  while (out.length < n) {
    out.push(opsToMask(template.layers.map((_, l) => { const e = enabledOps(template, l); return e[rng.int(e.length)]; })));
  }
  return out;
}

// [tool translate] masks -> architectures (paths through the template graph).
// Ops the template no longer allows (after pruning) are repaired to a random enabled op.
export function masksToArchs(masks, template, rng) {
  return masks.map((m) => {
    const ops = template.layers.map((_, l) => {
      const row = m.slice(l * K, l * K + K);
      let kind = OP_KINDS[row.indexOf(Math.max(...row))];
      const e = enabledOps(template, l);
      if (!e.includes(kind)) kind = e[rng.int(e.length)];
      return kind;
    });
    return archFromOps(ops);
  });
}

export function archFromOps(ops) {
  return { key: ops.map((k) => OP_KINDS.indexOf(k)).join(''), ops, edges: ops.map((op, layer) => ({ layer, op })) };
}

export function complexity(arch) {
  return arch.ops.filter((k) => PARAMETRIC.has(k)).length / arch.ops.length;
}

// [tool evaluate] population -> validation_scores (accuracy on val split with shared weights).
export function evaluatePopulation(net, population, val) {
  return population.map((a) => accuracy(net, a.ops, val));
}

// [tool evaluate] -> path_fitness: accuracy penalised by path complexity.
export function pathFitness(population, scores, lambda) {
  return population.map((a, i) => scores[i] - lambda * complexity(a));
}

// [tool select] -> elite_candidates (top-k) + parents (tournament).
export function selectElitesAndParents(fitness, nElite, nParents, rng, tournament = 3) {
  const order = fitness.map((f, i) => i).sort((a, b) => fitness[b] - fitness[a]);
  const elites = order.slice(0, nElite);
  const parents = [];
  for (let i = 0; i < nParents; i++) {
    let best = rng.int(fitness.length);
    for (let t = 1; t < tournament; t++) {
      const c = rng.int(fitness.length);
      if (fitness[c] > fitness[best]) best = c;
    }
    parents.push(best);
  }
  return { elites, parents };
}

// [tool compose] parents -> child_masks_1: uniform per-layer crossover of parent pairs.
export function crossover(parentMasks, nChildren, L, rng) {
  const children = [];
  for (let c = 0; c < nChildren; c++) {
    const a = parentMasks[(2 * c) % parentMasks.length], b = parentMasks[(2 * c + 1) % parentMasks.length];
    const child = [];
    for (let l = 0; l < L; l++) child.push(...(rng() < 0.5 ? a : b).slice(l * K, l * K + K));
    children.push(child);
  }
  return children;
}

// [tool modify] child_masks_1 -> child_masks_2: per-layer mutation to another enabled op.
export function mutate(masks, template, rate, rng) {
  return masks.map((m) => {
    const out = [...m];
    template.layers.forEach((_, l) => {
      if (rng() >= rate) return;
      const e = enabledOps(template, l);
      const kind = e[rng.int(e.length)];
      for (let k = 0; k < K; k++) out[l * K + k] = OP_KINDS[k] === kind ? 1 : 0;
    });
    return out;
  });
}

// [tool compose] elite_candidates + offspring -> population (next generation).
export function composePopulation(population, elites, offspring) {
  return [...elites.map((i) => population[i]), ...offspring];
}

// One full generation of process 2 given an evaluated population. Returns all intermediates.
export function nextGeneration({ population, fitness, template, config, rng }) {
  const L = template.layers.length;
  const { elites, parents } = selectElitesAndParents(fitness, config.elite, 2 * (config.populationSize - config.elite), rng);
  const parentMasks = parents.map((i) => opsToMask(population[i].ops));
  const childMasks1 = crossover(parentMasks, config.populationSize - config.elite, L, rng);
  const childMasks2 = mutate(childMasks1, template, config.mutationRate, rng);
  const offspring = masksToArchs(childMasks2, template, rng);
  return { elites, parents, childMasks1, childMasks2, offspring, population: composePopulation(population, elites, offspring) };
}
