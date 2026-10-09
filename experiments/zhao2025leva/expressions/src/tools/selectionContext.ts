// [tool_1 execute]: current_selection -> views_2 (linked highlighting) + selection_context
import type { Dataset, Row, Selection, SelectionContext, NumericStat, CategoricalStat } from '../types';
import { mean, median as _m, nums, round, std, fmt } from './stats';

export function rowMatches(row: Row, sel: Pick<Selection, 'ranges' | 'categories'>): boolean {
  for (const [f, [lo, hi]] of Object.entries(sel.ranges)) {
    const v = row[f];
    if (typeof v !== 'number' || v < lo || v > hi) return false;
  }
  for (const [f, cats] of Object.entries(sel.categories)) {
    if (!cats.includes(String(row[f]))) return false;
  }
  return true;
}

/** indices of selected rows — used by every view for linked highlighting (views_2) */
export function applySelection(data: Dataset, sel: Selection | null): Set<number> | null {
  if (!sel) return null;
  const s = new Set<number>();
  data.rows.forEach((r, i) => { if (rowMatches(r, sel)) s.add(i); });
  return s;
}

export function describeSelection(sel: Selection): string {
  const parts: string[] = [];
  for (const [f, [lo, hi]] of Object.entries(sel.ranges)) parts.push(`${f} in [${fmt(lo)}, ${fmt(hi)}]`);
  for (const [f, c] of Object.entries(sel.categories)) parts.push(`${f} ∈ {${c.join(', ')}}`);
  return parts.join(' and ') || 'empty selection';
}

export function computeSelectionContext(data: Dataset, sel: Selection): SelectionContext {
  const idx = applySelection(data, sel)!;
  const selRows = data.rows.filter((_, i) => idx.has(i));
  const restRows = data.rows.filter((_, i) => !idx.has(i));
  const numeric: NumericStat[] = data.columns.filter((c) => c.type === 'numeric').map((c) => {
    const s = nums(selRows.map((r) => r[c.name]));
    const r = nums(restRows.map((r) => r[c.name]));
    const a = nums(data.rows.map((r) => r[c.name]));
    return {
      field: c.name,
      selMean: round(mean(s)), restMean: round(mean(r)),
      selMedian: round(_m(s)), allMedian: round(_m(a)),
      selStd: round(std(s)),
      selMin: round(Math.min(...s)), selMax: round(Math.max(...s)),
      allMin: round(Math.min(...a)), allMax: round(Math.max(...a)),
    };
  });
  const categorical: CategoricalStat[] = data.columns.filter((c) => c.type === 'categorical').map((c) => {
    const allCounts = new Map<string, number>();
    const selCounts = new Map<string, number>();
    data.rows.forEach((r) => allCounts.set(String(r[c.name]), (allCounts.get(String(r[c.name])) || 0) + 1));
    selRows.forEach((r) => selCounts.set(String(r[c.name]), (selCounts.get(String(r[c.name])) || 0) + 1));
    const shares = [...allCounts.entries()].map(([category, n]) => ({
      category,
      allShare: round(n / data.rows.length, 3),
      selShare: round(selRows.length ? (selCounts.get(category) || 0) / selRows.length : 0, 3),
      selCount: selCounts.get(category) || 0,
    })).sort((a, b) => b.selShare - a.selShare).slice(0, 8);
    return { field: c.name, shares };
  });
  return {
    selectionId: sel.id,
    viewId: sel.viewId,
    description: describeSelection(sel),
    count: selRows.length,
    total: data.rows.length,
    numeric,
    categorical,
  };
}
