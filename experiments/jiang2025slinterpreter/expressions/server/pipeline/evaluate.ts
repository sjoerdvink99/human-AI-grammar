// [tool_1 evaluate]: predictions -> performance (evaluation tabular)
// Held-out SL pairs (never in the KG) vs held-out non-SL pairs.

import type { PerformanceRow, Prediction } from "../../shared/types.ts";
import { pairKey, type Split } from "./compose.ts";

function auroc(pos: number[], neg: number[]): number {
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return pos.length && neg.length ? wins / (pos.length * neg.length) : 0;
}

function aupr(scored: { s: number; y: number }[]): number {
  const sorted = [...scored].sort((a, b) => b.s - a.s);
  const total = sorted.filter((x) => x.y).length;
  let tp = 0, ap = 0;
  sorted.forEach((x, i) => {
    if (x.y) {
      tp++;
      ap += tp / (i + 1);
    }
  });
  return total ? ap / total : 0;
}

export function evaluatePredictions(predictions: Prediction[], split: Split): PerformanceRow[] {
  const byKey = new Map(predictions.map((p) => [pairKey(p.geneA, p.geneB), p]));
  const pos = [...split.testPositives].map((k) => byKey.get(k)!.score);
  const neg = [...split.testNegatives].map((k) => byKey.get(k)!.score);
  const scored = [...pos.map((s) => ({ s, y: 1 })), ...neg.map((s) => ({ s, y: 0 }))];
  // Ranking among all candidate (non-training) pairs
  const candidates = predictions.filter((p) => !p.known);
  const hitsAt = (k: number) => candidates.slice(0, k).filter((p) => p.heldOut).length;
  const tp = pos.filter((s) => s >= 0.5).length;
  const fp = neg.filter((s) => s >= 0.5).length;
  const fn = pos.length - tp;
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  return [
    { metric: "AUROC", value: auroc(pos, neg) },
    { metric: "AUPR", value: aupr(scored) },
    { metric: "Precision@10", value: hitsAt(10) / 10 },
    { metric: "Recall@50", value: pos.length ? hitsAt(50) / pos.length : 0 },
    { metric: "F1@0.5", value: precision + recall ? (2 * precision * recall) / (precision + recall) : 0 },
  ];
}
