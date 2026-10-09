// How data_1 and history_1 are put into model context (a compact, deterministic serialization).
import type { Dataset, HistoryEntry } from '../types';
import { fmt, mean, nums, quantile } from './stats';

export interface DataContext {
  name: string;
  description: string;
  rowCount: number;
  columns: { name: string; type: string; summary: string }[];
  /** CSV of rows (all rows if small, otherwise an evenly spaced sample) */
  rowsCsv: string;
  rowsNote: string;
}

export function dataContext(data: Dataset, maxRows = 120): DataContext {
  const columns = data.columns.map((c) => {
    const vals = data.rows.map((r) => r[c.name]);
    if (c.type === 'numeric') {
      const v = nums(vals);
      return { name: c.name, type: c.type, summary: `min ${fmt(Math.min(...v))}, q1 ${fmt(quantile(v, 0.25))}, median ${fmt(quantile(v, 0.5))}, q3 ${fmt(quantile(v, 0.75))}, max ${fmt(Math.max(...v))}, mean ${fmt(mean(v))}` };
    }
    const counts = new Map<string, number>();
    vals.forEach((x) => counts.set(String(x), (counts.get(String(x)) || 0) + 1));
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    return { name: c.name, type: c.type, summary: `${counts.size} categories; ` + top.map(([k, n]) => `${k}: ${n}`).join(', ') };
  });
  const step = Math.max(1, Math.ceil(data.rows.length / maxRows));
  const sample = data.rows.filter((_, i) => i % step === 0);
  const header = data.columns.map((c) => c.name).join(',');
  const rowsCsv = [header, ...sample.map((r, i) => [i * step, ...data.columns.map((c) => r[c.name] ?? '')].join(','))].join('\n').replace(header, 'row,' + header);
  return {
    name: data.name,
    description: data.description,
    rowCount: data.rows.length,
    columns,
    rowsCsv,
    rowsNote: step === 1 ? 'all rows' : `every ${step}th row (${sample.length} of ${data.rows.length})`,
  };
}

export function historyContext(history: HistoryEntry[], max = 25): { time: string; kind: string; summary: string }[] {
  return history.slice(-max).map((h) => ({ time: new Date(h.time).toISOString(), kind: h.kind, summary: h.summary }));
}
