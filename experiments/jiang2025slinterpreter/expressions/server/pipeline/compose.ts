// [tool_1 compose] (two uses in process 1)
//   sl_graph_1 + protein_kg_1 -> knowledge_graph_1
//   sequence_features_1* + description_features_1* -> gene_features_1*

import type { GeneFeature, KGEdge, KnowledgeGraph } from "../../shared/types.ts";
import { hashString, type RawInputs } from "../data/dataset.ts";

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export interface Split {
  trainPositives: Set<string>;
  testPositives: Set<string>;
  trainNegatives: Set<string>;
  testNegatives: Set<string>;
  genes: string[];
}

/** Deterministic split: ~25% of SL pairs and of non-SL pairs are held out for evaluation. */
export function splitPairs(raw: RawInputs): Split {
  const genes = raw.slGraph.nodes.map((n) => n.id).sort();
  const sl = new Set(raw.slGraph.edges.map((e) => pairKey(e.source, e.target)));
  const s: Split = { trainPositives: new Set(), testPositives: new Set(), trainNegatives: new Set(), testNegatives: new Set(), genes };
  for (let i = 0; i < genes.length; i++)
    for (let j = i + 1; j < genes.length; j++) {
      const k = pairKey(genes[i], genes[j]);
      const test = hashString(k) % 4 === 0;
      if (sl.has(k)) (test ? s.testPositives : s.trainPositives).add(k);
      else (test ? s.testNegatives : s.trainNegatives).add(k);
    }
  return s;
}

export function composeKnowledgeGraph(raw: RawInputs, split: Split): KnowledgeGraph {
  const nodes = new Map(raw.proteinKg.nodes.map((n) => [n.id, n]));
  for (const n of raw.slGraph.nodes) nodes.set(n.id, n);
  const seen = new Set<string>();
  const edges: KGEdge[] = [];
  const add = (e: KGEdge) => {
    const k = `${pairKey(e.source, e.target)}|${e.relation}`;
    if (seen.has(k)) return;
    seen.add(k);
    edges.push({ ...e });
  };
  // Held-out SL edges are kept out of the graph the predictor sees (no leakage into evaluation).
  for (const e of raw.slGraph.edges) if (split.trainPositives.has(pairKey(e.source, e.target))) add(e);
  for (const e of raw.proteinKg.edges) add(e);
  return { version: 1, nodes: [...nodes.values()], edges, excludedMetapaths: [] };
}

function zscoreColumns(rows: number[][]): number[][] {
  if (!rows.length) return rows;
  const d = rows[0].length;
  const mean = Array(d).fill(0);
  const sd = Array(d).fill(0);
  for (const r of rows) r.forEach((v, i) => (mean[i] += v / rows.length));
  for (const r of rows) r.forEach((v, i) => (sd[i] += (v - mean[i]) ** 2 / rows.length));
  return rows.map((r) => r.map((v, i) => (sd[i] > 1e-12 ? (v - mean[i]) / Math.sqrt(sd[i]) : 0)));
}

export function composeGeneFeatures(sequenceFeatures: Record<string, number[]>, descriptionFeatures: Record<string, number[]>): GeneFeature[] {
  const genes = Object.keys(sequenceFeatures).sort();
  const seqZ = zscoreColumns(genes.map((g) => sequenceFeatures[g]));
  const descZ = zscoreColumns(genes.map((g) => descriptionFeatures[g]));
  return genes.map((g, i) => ({
    gene: g,
    sequence: sequenceFeatures[g],
    description: descriptionFeatures[g],
    // Description dimensions weighted ×2: they carry more functional signal than synthetic composition.
    vector: [...seqZ[i].map((v) => v * 0.5), ...descZ[i].map((v) => v * 2)],
  }));
}
