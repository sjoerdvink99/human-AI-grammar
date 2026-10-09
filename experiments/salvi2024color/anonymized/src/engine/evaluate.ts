import {
  columnCorrelation,
  frequencies,
  isNumericColumn,
  ksStatistic,
  mean,
  numericValues,
  sd,
  totalVariation,
} from './stats';
import type { ColumnMetric, Metrics, Table } from './types';

/** P6 [tool evaluate]: r7 (synthetic) + r12 (reference) → r13 (numbers).
 *  Compares the columns the two tables share by name. */
export function evaluate(synth: Table, ref: Table): Metrics {
  const shared = synth.columns.filter((c) => ref.columns.includes(c));
  const columns: ColumnMetric[] = [];
  const numericColumns: string[] = [];
  for (const c of shared) {
    if (isNumericColumn(synth, c) && isNumericColumn(ref, c)) {
      const a = numericValues(synth, c);
      const b = numericValues(ref, c);
      const distance = ksStatistic(a, b);
      numericColumns.push(c);
      columns.push({
        column: c,
        type: 'numeric',
        distance,
        score: 1 - distance,
        synthMean: mean(a),
        refMean: mean(b),
        synthSd: sd(a),
        refSd: sd(b),
      });
    } else {
      const distance = totalVariation(frequencies(synth, c), frequencies(ref, c));
      columns.push({ column: c, type: 'categorical', distance, score: 1 - distance });
    }
  }
  const synthCorr = numericColumns.map((a) => numericColumns.map((b) => (a === b ? 1 : columnCorrelation(synth, a, b))));
  const refCorr = numericColumns.map((a) => numericColumns.map((b) => (a === b ? 1 : columnCorrelation(ref, a, b))));
  let diffSum = 0;
  let diffN = 0;
  for (let i = 0; i < numericColumns.length; i++)
    for (let j = i + 1; j < numericColumns.length; j++) {
      diffSum += Math.abs(synthCorr[i][j] - refCorr[i][j]);
      diffN++;
    }
  const corrDiff = diffN ? diffSum / diffN : 0;
  const marginal = columns.length ? mean(columns.map((c) => c.score)) : 0;
  // overall fidelity: marginal similarity and correlation similarity weighted equally (when correlations exist)
  const overall = diffN ? (marginal + (1 - corrDiff / 2)) / 2 : marginal;
  return { columns, numericColumns, synthCorr, refCorr, corrDiff, overall, synthRows: synth.rows.length, refRows: ref.rows.length };
}
