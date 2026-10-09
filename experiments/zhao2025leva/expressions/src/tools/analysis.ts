// [tool_2 execute]: function_calls -> computed_insights
// The analysis-function library. It is also listed in system_spec, so the model can only choose from these.
import type { ComputedInsight, Dataset, FunctionCall, Selection, SystemSpec } from '../types';
import { applySelection } from './selectionContext';
import { fmt, mean, nums, pearson, quantile, round, std } from './stats';

export const ANALYSIS_FUNCTIONS: SystemSpec['analysisFunctions'] = [
  { name: 'compare_mean', description: 'Compare the mean of a numeric field inside the selection with the rest of the data (effect size, Cohen d).', args: { field: 'numeric' } },
  { name: 'compare_spread', description: 'Compare the interquartile range and spread of a numeric field in the selection vs. all data.', args: { field: 'numeric' } },
  { name: 'correlation', description: 'Pearson correlation between two numeric fields inside the selection, compared with the whole dataset.', args: { x: 'numeric', y: 'numeric' } },
  { name: 'category_lift', description: 'Which categories of a categorical field are over- or under-represented in the selection (lift = selected share / overall share).', args: { field: 'categorical' } },
  { name: 'outliers', description: 'Count rows in the selection whose value of a numeric field is more than 2.5 standard deviations from the overall mean.', args: { field: 'numeric' } },
  { name: 'extremes', description: 'Report the minimum and maximum of a numeric field within the selection and how they rank in the full data.', args: { field: 'numeric' } },
];

/** Validates model-chosen function calls against the library and the dataset columns. Invalid calls are dropped. */
export function validateFunctionCalls(calls: FunctionCall[], data: Pick<Dataset, 'columns'>): FunctionCall[] {
  const types = new Map(data.columns.map((c) => [c.name, c.type]));
  const seen = new Set<string>();
  return calls.filter((c) => {
    const fn = ANALYSIS_FUNCTIONS.find((f) => f.name === c.name);
    if (!fn) return false;
    for (const [arg, t] of Object.entries(fn.args)) {
      if (types.get(c.args?.[arg]) !== t) return false;
    }
    const key = c.name + JSON.stringify(c.args);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function executeFunctionCalls(data: Dataset, sel: Selection, calls: FunctionCall[]): ComputedInsight[] {
  const idx = applySelection(data, sel)!;
  const S = data.rows.filter((_, i) => idx.has(i));
  const R = data.rows.filter((_, i) => !idx.has(i));
  const A = data.rows;
  const col = (rows: typeof A, f: string) => nums(rows.map((r) => r[f]));
  return calls.map((call, k): ComputedInsight => {
    const id = `ci-${sel.id}-${k}`;
    const a = call.args;
    switch (call.name) {
      case 'compare_mean': {
        const s = col(S, a.field), r = col(R, a.field);
        const pooled = Math.sqrt((std(s) ** 2 + std(r) ** 2) / 2) || 1;
        const d = (mean(s) - mean(r)) / pooled;
        const pct = ((mean(s) - mean(r)) / Math.abs(mean(r) || 1)) * 100;
        return { id, call, statement: `Mean ${a.field} is ${fmt(mean(s))} in the selection vs ${fmt(mean(r))} elsewhere (${pct >= 0 ? '+' : ''}${pct.toFixed(0)}%, d=${d.toFixed(2)}).`, values: { selMean: round(mean(s)), restMean: round(mean(r)), cohenD: round(d), pctDiff: round(pct, 1) } };
      }
      case 'compare_spread': {
        const s = col(S, a.field), all = col(A, a.field);
        const iqrS = quantile(s, 0.75) - quantile(s, 0.25);
        const iqrA = quantile(all, 0.75) - quantile(all, 0.25);
        return { id, call, statement: `${a.field} spans IQR ${fmt(quantile(s, 0.25))}–${fmt(quantile(s, 0.75))} in the selection (width ${fmt(iqrS)}) vs ${fmt(iqrA)} overall (ratio ${(iqrS / (iqrA || 1)).toFixed(2)}).`, values: { selQ1: round(quantile(s, 0.25)), selQ3: round(quantile(s, 0.75)), selIQR: round(iqrS), allIQR: round(iqrA), ratio: round(iqrS / (iqrA || 1)) } };
      }
      case 'correlation': {
        const pairs = (rows: typeof A) => rows.filter((r) => typeof r[a.x] === 'number' && typeof r[a.y] === 'number');
        const ps = pairs(S), pa = pairs(A);
        const rs = pearson(ps.map((r) => r[a.x] as number), ps.map((r) => r[a.y] as number));
        const ra = pearson(pa.map((r) => r[a.x] as number), pa.map((r) => r[a.y] as number));
        return { id, call, statement: `Correlation of ${a.x} and ${a.y} is r=${rs.toFixed(2)} in the selection vs r=${ra.toFixed(2)} overall.`, values: { selR: round(rs), allR: round(ra), n: ps.length } };
      }
      case 'category_lift': {
        const counts = (rows: typeof A) => {
          const m = new Map<string, number>();
          rows.forEach((r) => m.set(String(r[a.field]), (m.get(String(r[a.field])) || 0) + 1));
          return m;
        };
        const cs = counts(S), ca = counts(A);
        const lifts = [...ca.entries()].map(([c, n]) => ({ c, lift: S.length ? ((cs.get(c) || 0) / S.length) / (n / A.length) : 0 }))
          .sort((x, y) => y.lift - x.lift);
        const top = lifts[0], bottom = lifts[lifts.length - 1];
        return { id, call, statement: `In the selection, ${a.field}="${top.c}" is over-represented (lift ${top.lift.toFixed(2)}×) and "${bottom.c}" under-represented (lift ${bottom.lift.toFixed(2)}×).`, values: { topCategory: top.c, topLift: round(top.lift), bottomCategory: bottom.c, bottomLift: round(bottom.lift) } };
      }
      case 'outliers': {
        const all = col(A, a.field);
        const m = mean(all), sd = std(all) || 1;
        const s = col(S, a.field);
        const n = s.filter((v) => Math.abs(v - m) / sd > 2.5).length;
        const nAll = all.filter((v) => Math.abs(v - m) / sd > 2.5).length;
        return { id, call, statement: `${n} of ${s.length} selected rows are ${a.field} outliers (|z|>2.5); the selection contains ${n} of ${nAll} outliers in the whole dataset.`, values: { selOutliers: n, allOutliers: nAll, selCount: s.length } };
      }
      case 'extremes': {
        const s = col(S, a.field), all = [...col(A, a.field)].sort((x, y) => x - y);
        const mn = Math.min(...s), mx = Math.max(...s);
        const pctile = (v: number) => (all.filter((x) => x <= v).length / all.length) * 100;
        return { id, call, statement: `Selected ${a.field} ranges ${fmt(mn)}–${fmt(mx)}, i.e. the ${pctile(mn).toFixed(0)}th to ${pctile(mx).toFixed(0)}th percentile of all data.`, values: { selMin: round(mn), selMax: round(mx), minPct: round(pctile(mn), 0), maxPct: round(pctile(mx), 0) } };
      }
      default:
        return { id, call, statement: `Unknown function ${call.name}`, values: {} };
    }
  });
}
