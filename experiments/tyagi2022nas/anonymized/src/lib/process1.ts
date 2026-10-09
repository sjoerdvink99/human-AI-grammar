/** Process 1: dataset → initial graph (tool select) → user edits → train (tool train). */
import { Dataset } from './datasets';
import { Graph, emptyGraph, parentsOf } from './graph';
import { Scorer } from './scoring';
import { ols, partialCorrelation, standardizedColumns } from './stats';

/**
 * [tool select] r2 → r3_1: select edges whose absolute partial correlation exceeds a threshold.
 * Edges are oriented by column order (earlier column → later column), which is always acyclic;
 * the user is expected to fix orientations in the next (human modify) step.
 */
export function selectInitialGraph(data: Dataset, threshold = 0.1): Graph {
  const pc = partialCorrelation(standardizedColumns(data.rows));
  const g = emptyGraph(data.columns);
  for (let i = 0; i < data.columns.length; i++)
    for (let j = i + 1; j < data.columns.length; j++) if (Math.abs(pc[i][j]) > threshold) g.adj[i][j] = 1;
  return g;
}

/** r4: fitted linear structural model. weights[i][j] is the coefficient of parent i in child j. */
export interface TrainedModel {
  weights: number[][];
  residualVariance: number[];
}

/** r5: evaluation of the trained model. */
export interface TrainEvaluation {
  r2: number[];
  score: number;
}

/** [tool train] r2 + r3_2 → r4 + r5: OLS per node on its parents (standardized data). */
export function trainModel(data: Dataset, graph: Graph): { model: TrainedModel; evaluation: TrainEvaluation } {
  const cols = standardizedColumns(data.rows);
  const N = data.rows.length;
  const n = graph.nodes.length;
  const weights = graph.nodes.map(() => Array(n).fill(0));
  const residualVariance: number[] = [];
  const r2: number[] = [];
  for (let j = 0; j < n; j++) {
    const ps = parentsOf(graph, j);
    const { coef, rss } = ols(ps.map((p) => cols[p]), cols[j]);
    ps.forEach((p, k) => (weights[p][j] = coef[k]));
    residualVariance.push(rss / N);
    r2.push(1 - rss / (N - 1));
  }
  const score = new Scorer(data.rows).score(graph);
  return { model: { weights, residualVariance }, evaluation: { r2, score } };
}
