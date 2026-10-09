import type { Dataset, Design, Row } from '../types';

function agg(values: number[], how: Design['aggregate']): number {
  if (!values.length) return 0;
  switch (how) {
    case 'mean':
      return values.reduce((a, b) => a + b, 0) / values.length;
    case 'count':
      return values.length;
    case 'none':
    case 'sum':
    default:
      return values.reduce((a, b) => a + b, 0);
  }
}

/** Aggregated measure per x value (and per color series). */
export function seriesValues(design: Design, data: Dataset) {
  const byKey = new Map<string, Map<string, number[]>>();
  for (const r of data.rows) {
    const k = String(r[design.x.field]);
    const c = design.color ? String(r[design.color.field]) : '';
    const v = Number(r[design.y.field]);
    if (!byKey.has(k)) byKey.set(k, new Map());
    const m = byKey.get(k)!;
    if (!m.has(c)) m.set(c, []);
    if (!Number.isNaN(v)) m.get(c)!.push(v);
  }
  const out = new Map<string, Map<string, number>>();
  for (const [k, m] of byKey) {
    const o = new Map<string, number>();
    for (const [c, vs] of m) o.set(c, agg(vs, design.aggregate));
    out.set(k, o);
  }
  return out;
}

/** The y value an annotation anchored at x should point at. */
export function anchorValue(design: Design, data: Dataset, x: string): number {
  const m = seriesValues(design, data).get(x);
  if (!m) return 0;
  const vals = [...m.values()];
  const stacked = design.chartType === 'bar' || design.chartType === 'area';
  return stacked ? vals.reduce((a, b) => a + b, 0) : Math.max(...vals);
}

/** Distinct x values, in data order. */
export function xValues(design: Design, data: Dataset): string[] {
  return [...new Set(data.rows.map((r) => String(r[design.x.field])))];
}

/** Rows remaining after the design's data filter (top-N categories by aggregated measure). */
export function filteredRows(design: Design, data: Dataset): Row[] {
  const n = design.dataFilter.topN;
  if (!n || design.x.type === 'temporal' || design.x.type === 'quantitative') return data.rows;
  const totals = [...seriesValues(design, data)].map(([k, m]) => [k, [...m.values()].reduce((a, b) => a + b, 0)] as const);
  totals.sort((a, b) => b[1] - a[1]);
  const keep = new Set(totals.slice(0, n).map(([k]) => k));
  return data.rows.filter((r) => keep.has(String(r[design.x.field])));
}

export function categoryCount(design: Design, data: Dataset): number {
  const all = xValues(design, data).length;
  return design.dataFilter.topN ? Math.min(all, design.dataFilter.topN) : all;
}

export function seriesCount(design: Design, data: Dataset): number {
  if (!design.color) return 1;
  return new Set(data.rows.map((r) => String(r[design.color!.field]))).size;
}

export function avgLabelLength(design: Design, data: Dataset): number {
  const xs = xValues(design, data);
  if (design.x.type === 'temporal') return 7;
  return xs.reduce((a, s) => a + s.length, 0) / Math.max(1, xs.length);
}
