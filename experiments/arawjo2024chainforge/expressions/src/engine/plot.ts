import type { ResponseRecord } from '../types';

export const groupValue = (r: ResponseRecord, by: string): string =>
  by === '' ? 'all' : by === 'model' ? r.model : r.vars[by] ?? r.metavars[by] ?? '(none)';

export interface PlotRow {
  key: string; // stable key: group + sub
  group: string;
  sub: string;
  responses: ResponseRecord[];
  values: number[]; // numeric values, or 1/0 for categorical
  kind: 'categorical' | 'numeric';
}

/** Keys of evaluations present on the responses, with labels. */
export function evaluatorsOf(responses: ResponseRecord[]): { key: string; label: string; kind: 'categorical' | 'numeric' }[] {
  const m = new Map<string, { key: string; label: string; kind: 'categorical' | 'numeric' }>();
  for (const r of responses) for (const [k, e] of Object.entries(r.evals)) m.set(k, { key: k, label: e.label, kind: e.kind });
  return [...m.values()];
}

/** Grouping dimensions available for plots and the inspector. */
export function dimensionsOf(responses: ResponseRecord[]): string[] {
  const s = new Set<string>(['model']);
  for (const r of responses) {
    Object.keys(r.vars).forEach((v) => s.add(v));
    Object.keys(r.metavars).filter((m) => !m.startsWith('__')).forEach((m) => s.add(m));
  }
  return [...s];
}

/** tool translate: evaluated responses → rows of a plot (one row per group × colour sub-group) */
export function plotRows(responses: ResponseRecord[], evaluator: string, groupBy: string, colorBy: string): PlotRow[] {
  const rows = new Map<string, PlotRow>();
  for (const r of responses) {
    const e = r.evals[evaluator];
    if (!e) continue;
    const group = groupValue(r, groupBy);
    const sub = colorBy ? groupValue(r, colorBy) : '';
    const key = `${group}\u0000${sub}`;
    const row = rows.get(key) ?? { key, group, sub, responses: [], values: [], kind: e.kind };
    row.responses.push(r);
    if (e.value !== null) row.values.push(typeof e.value === 'boolean' ? (e.value ? 1 : 0) : e.value);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.group.localeCompare(b.group, undefined, { numeric: true }) || a.sub.localeCompare(b.sub));
}

export function quartiles(values: number[]) {
  const v = [...values].sort((a, b) => a - b);
  const q = (p: number) => {
    if (v.length === 0) return NaN;
    const i = (v.length - 1) * p;
    const lo = Math.floor(i);
    return v[lo] + (v[Math.ceil(i)] - v[lo]) * (i - lo);
  };
  return { min: v[0], q1: q(0.25), median: q(0.5), q3: q(0.75), max: v[v.length - 1], mean: v.reduce((a, b) => a + b, 0) / (v.length || 1) };
}
