import type { Table } from './types';

export function numericValues(table: Table, column: string): number[] {
  const out: number[] = [];
  for (const r of table.rows) {
    const v = r[column];
    const n = typeof v === 'number' ? v : Number(v);
    if (v !== '' && v !== undefined && Number.isFinite(n)) out.push(n);
  }
  return out;
}

export function isNumericColumn(table: Table, column: string): boolean {
  if (table.rows.length === 0) return false;
  let numeric = 0;
  let total = 0;
  for (const r of table.rows) {
    const v = r[column];
    if (v === '' || v === undefined) continue;
    total++;
    if (typeof v === 'number' || Number.isFinite(Number(v))) numeric++;
  }
  return total > 0 && numeric / total > 0.95;
}

export function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

export function sd(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

export function pearson(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;
  const mx = mean(xs.slice(0, n));
  const my = mean(ys.slice(0, n));
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
}

/** Pearson correlation over rows where both columns are numeric. */
export function columnCorrelation(table: Table, a: string, b: string): number {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const r of table.rows) {
    const x = Number(r[a]);
    const y = Number(r[b]);
    if (r[a] !== '' && r[b] !== '' && Number.isFinite(x) && Number.isFinite(y)) {
      xs.push(x);
      ys.push(y);
    }
  }
  return pearson(xs, ys);
}

/** Two-sample Kolmogorov–Smirnov statistic. */
export function ksStatistic(a: number[], b: number[]): number {
  if (!a.length || !b.length) return 1;
  const sa = [...a].sort((x, y) => x - y);
  const sb = [...b].sort((x, y) => x - y);
  let i = 0;
  let j = 0;
  let d = 0;
  while (i < sa.length && j < sb.length) {
    const v = Math.min(sa[i], sb[j]);
    while (i < sa.length && sa[i] <= v) i++;
    while (j < sb.length && sb[j] <= v) j++;
    d = Math.max(d, Math.abs(i / sa.length - j / sb.length));
  }
  return d;
}

export function frequencies(table: Table, column: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of table.rows) {
    const k = String(r[column] ?? '');
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

export function totalVariation(a: Map<string, number>, b: Map<string, number>): number {
  const na = [...a.values()].reduce((x, y) => x + y, 0) || 1;
  const nb = [...b.values()].reduce((x, y) => x + y, 0) || 1;
  const keys = new Set([...a.keys(), ...b.keys()]);
  let s = 0;
  for (const k of keys) s += Math.abs((a.get(k) ?? 0) / na - (b.get(k) ?? 0) / nb);
  return s / 2;
}

export function extent(xs: number[]): [number, number] {
  if (!xs.length) return [0, 1];
  let lo = Infinity;
  let hi = -Infinity;
  for (const x of xs) {
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  if (lo === hi) return [lo - 1, hi + 1];
  return [lo, hi];
}
