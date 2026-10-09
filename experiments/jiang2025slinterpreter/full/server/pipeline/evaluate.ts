// [tool_1 evaluate]: performance_n from held-out SL pairs.
import type { MetricRow, SLGraph } from '../../shared/types.ts';
import { makeScorer, type TrainedModel } from '../gnn/rgcn.ts';
import { mulberry32 } from '../util/random.ts';
import { pairKey, type Split } from './compose.ts';

function auroc(pos: number[], neg: number[]) {
  let s = 0;
  for (const p of pos) for (const n of neg) s += p > n ? 1 : p === n ? 0.5 : 0;
  return s / (pos.length * neg.length);
}

function auprc(scored: { s: number; y: number }[]) {
  const sorted = scored.slice().sort((a, b) => b.s - a.s);
  const P = sorted.filter((x) => x.y === 1).length;
  let tp = 0;
  let ap = 0;
  sorted.forEach((x, i) => {
    if (x.y === 1) {
      tp++;
      ap += tp / (i + 1);
    }
  });
  return ap / P;
}

export function evaluate(model: TrainedModel, sl: SLGraph, split: Split): MetricRow[] {
  const score = makeScorer(model);
  const known = new Set(sl.pairs.map((p) => pairKey(p.a, p.b)));
  const train = new Set(split.train.map((p) => pairKey(p.a, p.b)));
  const rnd = mulberry32(99); // fixed negatives so versions are comparable
  const negPairs: [string, string][] = [];
  while (negPairs.length < split.test.length * 5) {
    const a = sl.genes[Math.floor(rnd() * sl.genes.length)];
    const b = sl.genes[Math.floor(rnd() * sl.genes.length)];
    if (a !== b && !known.has(pairKey(a, b))) negPairs.push([a, b]);
  }
  const pos = split.test.map((p) => score(p.a, p.b));
  const neg = negPairs.map(([a, b]) => score(a, b));
  const scored = [...pos.map((s) => ({ s, y: 1 })), ...neg.map((s) => ({ s, y: 0 }))];
  const tp = pos.filter((s) => s >= 0.5).length;
  const fp = neg.filter((s) => s >= 0.5).length;
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp / pos.length;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  // Ranking: rank of held-out partner among all non-training partners of a
  let hits10 = 0;
  let mrr = 0;
  for (const p of split.test) {
    const sTrue = score(p.a, p.b);
    const rank = 1 + sl.genes.filter((g) => g !== p.a && g !== p.b && !train.has(pairKey(p.a, g)) && score(p.a, g) > sTrue).length;
    if (rank <= 10) hits10++;
    mrr += 1 / rank;
  }
  return [
    { metric: 'AUROC', value: auroc(pos, neg) },
    { metric: 'AUPRC', value: auprc(scored) },
    { metric: 'F1 @0.5', value: f1 },
    { metric: 'Precision @0.5', value: precision },
    { metric: 'Recall @0.5', value: recall },
    { metric: 'Hits@10', value: hits10 / split.test.length },
    { metric: 'MRR', value: mrr / split.test.length },
  ];
}
