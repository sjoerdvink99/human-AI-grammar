/** Process 4: brush a landscape region and breed new graphs from the graphs inside it. */
import { Graph } from './graph';
import { Rng } from './random';
import { EvolutionConfig, Genome, crossover, decodeGenome, encodeGraph, mutate } from './process2';

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** [tool select] r20 → r21: indices of landscape points inside the brushed rectangle (data coords). */
export function graphsInRegion(points: [number, number][], r: Rect): number[] {
  const [xa, xb] = [Math.min(r.x0, r.x1), Math.max(r.x0, r.x1)];
  const [ya, yb] = [Math.min(r.y0, r.y1), Math.max(r.y0, r.y1)];
  return points.map((p, i) => (p[0] >= xa && p[0] <= xb && p[1] >= ya && p[1] <= yb ? i : -1)).filter((i) => i >= 0);
}

/** [tool generate] r21 → r6_2: encode selected graphs, recombine random pairs and mutate. */
export function breedFromGraphs(graphs: Graph[], count: number, cfg: EvolutionConfig, rng: Rng): Genome[] {
  if (graphs.length === 0) return [];
  const encoded = graphs.map((g) => encodeGraph(g, rng));
  const parents: Genome[] = [];
  for (let k = 0; k < count * 2; k++) parents.push(encoded[Math.floor(rng() * encoded.length)]);
  return mutate(crossover(parents, rng), graphs[0].nodes.length, cfg, rng);
}

/** [tool translate] r6_2 → r22 */
export function decodeAll(genomes: Genome[], nodes: string[], threshold: number): Graph[] {
  return genomes.map((g) => decodeGenome(g, nodes, threshold));
}
