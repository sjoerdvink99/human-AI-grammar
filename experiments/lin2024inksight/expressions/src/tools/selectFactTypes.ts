import type { ChartSpec, DataSubset, FactType, SketchType } from '../types';
import { isOrdered, seriesKey } from './layout';
import { mean, std } from './stats';

export function hasOutlier(values: number[]): boolean {
  if (values.length < 4) return false;
  const m = mean(values);
  const s = std(values);
  return s > 0 && values.some((v) => Math.abs(v - m) / s > 2);
}

/**
 * Process 1 — [tool_2 select]: chart_spec_1 + sketch_1 + data_subset_1 → fact_types_1*.
 * Rules on the sketch type, the chart's mark and the size/shape of the subset.
 */
export function selectFactTypes(spec: ChartSpec, type: SketchType, subset: DataSubset): FactType[] {
  const n = subset.rows.length;
  if (n === 0) return [];
  const ys = subset.rows.map((r) => Number(r[spec.y.field]));
  const singleSeries = new Set(subset.rows.map((r) => seriesKey(spec, r))).size === 1;
  const additive = spec.mark === 'bar';

  if (n === 1) {
    const t: FactType[] = ['value', 'rank', 'difference'];
    if (additive) t.push('proportion');
    return t;
  }

  const types: FactType[] = [];
  if (type === 'line') {
    if (isOrdered(spec) && singleSeries) types.push('trend', 'range', 'extreme');
    else if (spec.mark === 'point') types.push('correlation', 'trend', 'aggregate');
    else types.push('extreme', 'aggregate');
  } else {
    // region or point that happened to hit several marks
    types.push('aggregate', 'extreme');
    if (isOrdered(spec) && singleSeries && n >= 3) types.push('trend');
    if (isOrdered(spec) && singleSeries) types.push('range');
    if (spec.mark === 'point' && n >= 5) types.push('correlation');
    if (additive) types.push('proportion');
  }
  if (hasOutlier(ys)) types.push('outlier');
  return types;
}
