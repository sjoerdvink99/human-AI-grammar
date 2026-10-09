import type { ChartSpec, DataSubset, Row } from '../types';
import { rowLabel, seriesKey } from './layout';

export const measureName = (spec: ChartSpec) => (spec.y.title ?? spec.y.field).replace(/\s*\(.*\)$/, '').toLowerCase();

/** short description of what a subset covers, e.g. "Mar", "Jun–Aug", "Oslo, Jan–Apr", "12 selected points" */
export function subjectLabel(spec: ChartSpec, rows: Row[]): string {
  if (rows.length === 0) return 'nothing';
  if (rows.length === 1) return rowLabel(spec, rows[0]);
  if (spec.mark === 'point') {
    const series = [...new Set(rows.map((r) => seriesKey(spec, r)))].filter(Boolean);
    return `${rows.length} selected points${series.length === 1 ? ` (${series[0]})` : ''}`;
  }
  const series = [...new Set(rows.map((r) => seriesKey(spec, r)))].filter(Boolean);
  const xFirst = String(rows[0][spec.x.field]);
  const xLast = String(rows[rows.length - 1][spec.x.field]);
  const prefix = spec.x.type === 'nominal' ? '' : `${spec.x.title ?? spec.x.field}s `;
  const range = xFirst === xLast ? `${prefix}${xFirst}` : `${prefix}${xFirst}–${xLast}`;
  if (series.length === 1) return `${series[0]}, ${range}`;
  if (series.length > 1) return `${series.join(' & ')}, ${range}`;
  return range;
}

/** rows that a subset is compared against for rank/difference: same series, whole chart */
export function referenceRows(spec: ChartSpec, subset: DataSubset): Row[] {
  const s = new Set(subset.rows.map((r) => seriesKey(spec, r)));
  return spec.data.filter((r) => s.has(seriesKey(spec, r)));
}
