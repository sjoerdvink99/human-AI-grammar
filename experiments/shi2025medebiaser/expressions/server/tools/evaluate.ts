// [tool evaluate] updated_predictions + labels (test split) -> performance_metrics
import type { LabelMetrics, MetricsTable, Predictions } from '../../shared/types.ts';

function auc(scores: number[], ys: number[]): number {
  const pos = scores.filter((_, i) => ys[i] === 1);
  const neg = scores.filter((_, i) => ys[i] === 0);
  if (!pos.length || !neg.length) return NaN;
  let s = 0;
  for (const p of pos) for (const n of neg) s += p > n ? 1 : p === n ? 0.5 : 0;
  return s / (pos.length * neg.length);
}

export function metricsFor(predictions: Predictions, labelNames: string[], ids: string[], truth: (id: string) => number[]): MetricsTable {
  const perLabel: LabelMetrics[] = labelNames.map((label, c) => {
    let tp = 0, fp = 0, fn = 0, tn = 0;
    const scores: number[] = [];
    const ys: number[] = [];
    for (const id of ids) {
      const p = predictions.rows[id][c];
      const y = truth(id)[c];
      const yhat = p >= predictions.threshold ? 1 : 0;
      if (y && yhat) tp++;
      else if (!y && yhat) fp++;
      else if (y && !yhat) fn++;
      else tn++;
      scores.push(p);
      ys.push(y);
    }
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = tp + fn ? tp / (tp + fn) : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    return { label, precision, recall, f1, accuracy: ids.length ? (tp + tn) / ids.length : 0, auc: auc(scores, ys), support: tp + fn };
  });
  const mean = (k: keyof Omit<LabelMetrics, 'label'>) => {
    const v = perLabel.map((m) => m[k]).filter((x) => !Number.isNaN(x));
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
  };
  return {
    classifierId: predictions.classifierId,
    perLabel,
    macro: { precision: mean('precision'), recall: mean('recall'), f1: mean('f1'), accuracy: mean('accuracy'), auc: mean('auc'), support: perLabel.reduce((a, m) => a + m.support, 0) },
  };
}
