// [tool_1 compose] steps of process 1.
import type { KG, SLGraph, SLPair } from '../../shared/types.ts';
import { mulberry32, shuffle } from '../util/random.ts';

export const SL_RELATION = 'synthetic_lethal_with';

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export interface Split {
  train: SLPair[];
  test: SLPair[];
}

export function splitPairs(sl: SLGraph, testFraction = 0.2, seed = 21): Split {
  const pairs = shuffle(sl.pairs, mulberry32(seed));
  const nTest = Math.round(pairs.length * testFraction);
  return { test: pairs.slice(0, nTest), train: pairs.slice(nTest) };
}

/** sl_graph_1 + protein_kg_1 -> knowledge_graph_1 (training SL pairs become KG edges). */
export function composeKnowledgeGraph(proteinKg: KG, split: Split): KG {
  const edges = proteinKg.edges.slice();
  for (const p of split.train) edges.push({ id: `${SL_RELATION}|${p.a}|${p.b}`, source: p.a, target: p.b, relation: SL_RELATION });
  return { nodes: proteinKg.nodes.slice(), edges };
}

function zscoreColumns(rows: Record<string, number[]>): Record<string, number[]> {
  const genes = Object.keys(rows);
  const dim = rows[genes[0]].length;
  const out: Record<string, number[]> = Object.fromEntries(genes.map((g) => [g, new Array(dim).fill(0)]));
  for (let j = 0; j < dim; j++) {
    const col = genes.map((g) => rows[g][j]);
    const mean = col.reduce((s, x) => s + x, 0) / col.length;
    const sd = Math.sqrt(col.reduce((s, x) => s + (x - mean) ** 2, 0) / col.length) || 1;
    genes.forEach((g, i) => (out[g][j] = (col[i] - mean) / sd));
  }
  return out;
}

/** sequence_features_1* + description_features_1* -> gene_features_1* */
export function composeGeneFeatures(seq: Record<string, number[]>, desc: Record<string, number[]>): Record<string, number[]> {
  const zs = zscoreColumns(seq);
  const zd = zscoreColumns(desc);
  // Sequence features are weak and numerous; down-weight so the 16 description axes are not drowned out.
  return Object.fromEntries(Object.keys(zs).map((g) => [g, [...zs[g].map((x) => x * 0.5), ...(zd[g] ?? new Array(16).fill(0))]]));
}
