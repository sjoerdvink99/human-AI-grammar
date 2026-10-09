// Process 4 [tool_1 execute]: answer + source_locations -> highlighted_views
import type { Column, Dataset, SourceLocation, ViewSpec } from '../types';
import { rowMatches } from './selectionContext';

/** Keep only locations that refer to an existing view and a field that view shows, with a well-formed range/categories. */
export function validateSourceLocations(locs: SourceLocation[], views: Pick<ViewSpec, 'id' | 'x' | 'y'>[], columns: Column[]): SourceLocation[] {
  return locs.flatMap((l): SourceLocation[] => {
    const v = views.find((x) => x.id === l.viewId);
    if (!v || (l.field !== v.x && l.field !== v.y)) return [];
    const col = columns.find((c) => c.name === l.field);
    if (!col) return [];
    if (col.type === 'numeric') {
      if (!Array.isArray(l.range) || l.range.length !== 2 || !l.range.every(Number.isFinite)) return [];
      const [a, b] = l.range;
      return [{ viewId: l.viewId, field: l.field, range: [Math.min(a, b), Math.max(a, b)] as [number, number], note: l.note }];
    }
    if (!Array.isArray(l.categories) || !l.categories.length) return [];
    return [{ viewId: l.viewId, field: l.field, categories: l.categories.map(String), note: l.note }];
  });
}

/** Rows highlighted per view (highlighted_views): each view gets the rows matching any of its locations. */
export function highlightRows(data: Dataset, locs: SourceLocation[]): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const l of locs) {
    const set = out.get(l.viewId) ?? new Set<number>();
    const sel = { ranges: l.range ? { [l.field]: l.range } : {}, categories: l.categories ? { [l.field]: l.categories } : {} };
    data.rows.forEach((r, i) => { if (rowMatches(r, sel)) set.add(i); });
    out.set(l.viewId, set);
  }
  return out;
}
