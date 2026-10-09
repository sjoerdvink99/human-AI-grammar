import type { ChartSpec, DataFact, DataSubset, FactType } from '../types';
import { rowLabel } from './layout';
import { mean, regression, std, sum } from './stats';
import { measureName, referenceRows, subjectLabel } from './subject';

/**
 * Process 1 — [tool_2 extract]: chart_spec_1 + data_subset_1 + fact_types_1* → data_facts_1*.
 * Pure computation; every number later shown in the documentation originates here.
 */
export function extractFacts(spec: ChartSpec, subset: DataSubset, types: FactType[]): DataFact[] {
  const yf = spec.y.field;
  const rows = subset.rows;
  const ys = rows.map((r) => Number(r[yf]));
  const subject = subjectLabel(spec, rows);
  const measure = measureName(spec);
  const ref = referenceRows(spec, subset);
  const refYs = ref.map((r) => Number(r[yf]));
  const facts: DataFact[] = [];
  const base = { subject, measure };

  for (const type of types) {
    switch (type) {
      case 'value':
        facts.push({ ...base, type, params: { value: ys[0] } });
        break;
      case 'rank': {
        const sorted = [...refYs].sort((a, b) => b - a);
        facts.push({ ...base, type, params: { rank: sorted.indexOf(ys[0]) + 1, total: sorted.length } });
        break;
      }
      case 'difference': {
        const m = mean(refYs);
        const d = ys[0] - m;
        facts.push({ ...base, type, params: { value: ys[0], mean: m, diff: d, pct: m ? (d / Math.abs(m)) * 100 : 0 } });
        break;
      }
      case 'extreme': {
        const iMax = ys.indexOf(Math.max(...ys));
        const iMin = ys.indexOf(Math.min(...ys));
        facts.push({
          ...base,
          type,
          params: {
            max: ys[iMax],
            maxLabel: rowLabel(spec, rows[iMax]),
            min: ys[iMin],
            minLabel: rowLabel(spec, rows[iMin]),
          },
        });
        break;
      }
      case 'aggregate':
        facts.push({ ...base, type, params: { n: ys.length, mean: mean(ys), sum: sum(ys), additive: spec.mark === 'bar' ? 1 : 0 } });
        break;
      case 'range': {
        const start = ys[0];
        const end = ys[ys.length - 1];
        facts.push({
          ...base,
          type,
          params: {
            start,
            end,
            startLabel: rowLabel(spec, rows[0]),
            endLabel: rowLabel(spec, rows[rows.length - 1]),
            change: end - start,
            pct: start ? ((end - start) / Math.abs(start)) * 100 : 0,
          },
        });
        break;
      }
      case 'trend': {
        const xs = spec.x.type === 'nominal' ? ys.map((_, i) => i) : rows.map((r) => Number(r[spec.x.field]));
        const { slope, r } = regression(xs, ys);
        const spread = Math.max(...refYs) - Math.min(...refYs) || 1;
        const relative = (slope * (xs[xs.length - 1] - xs[0])) / spread;
        const direction = Math.abs(relative) < 0.08 ? 'stable' : slope > 0 ? 'increasing' : 'decreasing';
        const unit = spec.x.type === 'nominal' ? 'step' : (spec.x.title ?? spec.x.field).toLowerCase();
        facts.push({ ...base, type, params: { direction, slope, r2: r * r, unit } });
        break;
      }
      case 'correlation': {
        const xs = rows.map((r) => Number(r[spec.x.field]));
        const { r } = regression(xs, ys);
        const a = Math.abs(r);
        const strength = a >= 0.7 ? 'strongly' : a >= 0.4 ? 'moderately' : a >= 0.2 ? 'weakly' : 'barely';
        facts.push({
          ...base,
          type,
          params: { r, strength, sign: r >= 0 ? 'positively' : 'negatively', xName: (spec.x.title ?? spec.x.field).toLowerCase() },
        });
        break;
      }
      case 'outlier': {
        const m = mean(ys);
        const s = std(ys);
        rows.forEach((row, i) => {
          if (s > 0 && Math.abs(ys[i] - m) / s > 2) {
            facts.push({ ...base, type, params: { label: rowLabel(spec, row), value: ys[i], mean: m } });
          }
        });
        break;
      }
      case 'proportion': {
        const total = sum(refYs);
        facts.push({ ...base, type, params: { share: total ? (sum(ys) / total) * 100 : 0 } });
        break;
      }
    }
  }
  return facts;
}
