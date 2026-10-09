/** Process 2: genetic search over graphs, seeded from the trained model r4. */
import { Graph, emptyGraph, wouldCreateCycle } from './graph';
import { Rng, gaussian, randInt } from './random';
import { Scorer, agreementScore } from './scoring';
import { TrainedModel } from './process1';

/** r6 / r12: a genome is a flat n×n vector of non-negative edge strengths. */
export type Genome = number[];

export interface Individual {
  id: number;
  genome: Genome;
  graph: Graph;
  /** r8 */
  fit: number;
  /** r9 */
  agree: number;
}

export interface EvolutionConfig {
  populationSize: number;
  generations: number;
  elites: number;
  tournament: number;
  /** weight of r9 versus r8 when selecting */
  agreementWeight: number;
  mutationRate: number;
  mutationScale: number;
  threshold: number;
}

export const defaultConfig: EvolutionConfig = {
  populationSize: 60,
  generations: 25,
  elites: 6,
  tournament: 3,
  agreementWeight: 0.3,
  mutationRate: 0.08,
  mutationScale: 0.35,
  threshold: 0.3,
};

let nextId = 1;
export const newId = () => nextId++;

/** [tool generate] r4 → r6_1: perturb the trained weights to seed a population of genomes. */
export function generateGenomes(model: TrainedModel, count: number, rng: Rng): Genome[] {
  const n = model.weights.length;
  const base = model.weights.flatMap((row, i) =>
    row.map((w, j) => (i === j ? 0 : w !== 0 ? Math.max(0.5, Math.min(1, Math.abs(w) + 0.3)) : 0)),
  );
  return Array.from({ length: count }, (_, k) =>
    base.map((b, idx) => {
      const i = Math.floor(idx / n);
      if (i === idx % n) return 0;
      // the first genome reproduces the trained graph exactly
      if (k === 0) return b;
      return Math.max(0, b + 0.3 * gaussian(rng));
    }),
  );
}

/**
 * [tool translate] genome → DAG. Edge i → j is a candidate when g[i,j] exceeds the threshold
 * and is stronger than g[j,i]; candidates are added strongest first, skipping any that close a cycle.
 */
export function decodeGenome(genome: Genome, nodes: string[], threshold = defaultConfig.threshold): Graph {
  const n = nodes.length;
  const g = emptyGraph(nodes);
  const cands: [number, number, number][] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const w = genome[i * n + j];
      if (w > threshold && w >= genome[j * n + i]) cands.push([w, i, j]);
    }
  cands.sort((a, b) => b[0] - a[0]);
  for (const [, i, j] of cands) if (!g.adj[j][i] && !wouldCreateCycle(g.adj, i, j)) g.adj[i][j] = 1;
  return g;
}

/** Encode a graph back to a genome (used by process 4 to breed from selected graphs). */
export function encodeGraph(g: Graph, rng: Rng): Genome {
  return g.adj.flatMap((row, i) => row.map((v, j) => (i === j ? 0 : v ? 0.7 + 0.2 * rng() : 0.15 * rng())));
}

/** [tool evaluate] ×2 → r8, r9 */
export function evaluatePopulation(pop: Individual[], scorer: Scorer, user: Graph): Individual[] {
  return pop.map((p) => ({ ...p, fit: scorer.score(p.graph), agree: agreementScore(p.graph, user) }));
}

function combined(pop: Individual[], w: number): number[] {
  const fits = pop.map((p) => p.fit);
  const lo = Math.min(...fits);
  const hi = Math.max(...fits);
  return pop.map((p) => (1 - w) * (hi > lo ? (p.fit - lo) / (hi - lo) : 1) + w * p.agree);
}

/** [tool select] → r10 (elites carried over) and r11 (parents chosen by tournament). */
export function selectSurvivors(pop: Individual[], cfg: EvolutionConfig, rng: Rng) {
  const c = combined(pop, cfg.agreementWeight);
  const order = pop.map((_, i) => i).sort((a, b) => c[b] - c[a]);
  const elites = order.slice(0, cfg.elites).map((i) => pop[i]);
  const parentCount = 2 * (cfg.populationSize - cfg.elites);
  const parents: Individual[] = [];
  for (let k = 0; k < parentCount; k++) {
    let best = randInt(rng, pop.length);
    for (let t = 1; t < cfg.tournament; t++) {
      const cand = randInt(rng, pop.length);
      if (c[cand] > c[best]) best = cand;
    }
    parents.push(pop[best]);
  }
  return { elites, parents };
}

/** [tool compose] r11 → r12_1: uniform crossover of consecutive parent pairs. */
export function crossover(parents: (Individual | Genome)[], rng: Rng): Genome[] {
  const gs = parents.map((p) => (Array.isArray(p) ? p : p.genome));
  const out: Genome[] = [];
  for (let k = 0; k + 1 < gs.length; k += 2) out.push(gs[k].map((v, i) => (rng() < 0.5 ? v : gs[k + 1][i])));
  return out;
}

/** [tool modify] r12_1 → r12_2: Gaussian mutation of a fraction of genes. */
export function mutate(genomes: Genome[], n: number, cfg: EvolutionConfig, rng: Rng): Genome[] {
  return genomes.map((g) =>
    g.map((v, idx) => {
      if (Math.floor(idx / n) === idx % n) return 0;
      return rng() < cfg.mutationRate ? Math.max(0, v + cfg.mutationScale * gaussian(rng) + (v < cfg.threshold ? 0.15 : -0.15) * rng()) : v;
    }),
  );
}

/** [tool compose] r10 + r13 → r7: the next population. */
export function mergePopulation(elites: Individual[], children: { genome: Genome; graph: Graph }[]): Individual[] {
  return [
    ...elites,
    ...children.map((c) => ({ id: newId(), genome: c.genome, graph: c.graph, fit: NaN, agree: NaN })),
  ];
}

export interface GenerationStats {
  generation: number;
  bestFit: number;
  meanFit: number;
  meanAgree: number;
  unique: number;
}

export function stats(pop: Individual[], generation: number): GenerationStats {
  const fits = pop.map((p) => p.fit);
  return {
    generation,
    bestFit: Math.max(...fits),
    meanFit: fits.reduce((a, b) => a + b, 0) / fits.length,
    meanAgree: pop.reduce((a, p) => a + p.agree, 0) / pop.length,
    unique: new Set(pop.map((p) => p.graph.adj.map((r) => r.join('')).join('|'))).size,
  };
}

/** Initial population: generate r6_1 and translate it into r7. */
export function initialPopulation(model: TrainedModel, nodes: string[], cfg: EvolutionConfig, rng: Rng): Individual[] {
  return generateGenomes(model, cfg.populationSize, rng).map((genome) => ({
    id: newId(),
    genome,
    graph: decodeGenome(genome, nodes, cfg.threshold),
    fit: NaN,
    agree: NaN,
  }));
}

/** One round of the loop: select → crossover → mutate → translate → merge. Input must be evaluated. */
export function nextGeneration(pop: Individual[], nodes: string[], cfg: EvolutionConfig, rng: Rng): Individual[] {
  const { elites, parents } = selectSurvivors(pop, cfg, rng);
  const r12_1 = crossover(parents, rng);
  const r12_2 = mutate(r12_1, nodes.length, cfg, rng);
  const r13 = r12_2.map((genome) => ({ genome, graph: decodeGenome(genome, nodes, cfg.threshold) }));
  return mergePopulation(elites, r13);
}
