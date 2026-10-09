import { normal, rng, newId } from './random';
import { extent, numericValues } from './stats';
import type {
  Bounds,
  Cell,
  ColumnSpec,
  Constraint,
  DatasetSpec,
  PatternCandidate,
  Pattern,
  PinConstraint,
  RegionConstraint,
  RegionSelection,

  Table,
} from './types';

export const PATTERNS: { pattern: Pattern; label: string; fraction: number }[] = [
  { pattern: 'cluster', label: 'Cluster', fraction: 0.15 },
  { pattern: 'trend-up', label: 'Rising trend', fraction: 0.15 },
  { pattern: 'trend-down', label: 'Falling trend', fraction: 0.15 },
  { pattern: 'uniform', label: 'Uniform fill', fraction: 0.15 },
  { pattern: 'empty', label: 'Empty gap', fraction: 0 },
];

function r2(v: number): number {
  return Math.round(v * 100) / 100;
}

function axisRange(table: Table, spec: DatasetSpec, column: string): [number, number] {
  const col = spec.columns.find((c) => c.name === column);
  if (col && col.type === 'numeric' && col.max > col.min) return [col.min, col.max];
  return extent(numericValues(table, column));
}

/** Apply one region pattern to a table (used by generation and by P4 [tool modify]). */
export function applyRegion(table: Table, c: RegionConstraint, spec: DatasetSpec): Table {
  const { x, y, bounds } = c;
  const { x0, x1, y0, y1 } = normBounds(bounds);
  const w = x1 - x0;
  const h = y1 - y0;
  if (!(w > 0 && h > 0)) return table;
  const rand = rng(c.seed);
  const rows = table.rows.map((r) => ({ ...r }));
  const [xr0, xr1] = axisRange(table, spec, x);
  const [yr0, yr1] = axisRange(table, spec, y);
  const sx = xr1 - xr0 || 1;
  const sy = yr1 - yr0 || 1;

  if (c.pattern === 'empty') {
    for (const row of rows) {
      const vx = Number(row[x]);
      const vy = Number(row[y]);
      if (!(vx >= x0 && vx <= x1 && vy >= y0 && vy <= y1)) continue;
      // push to the nearest edge that stays inside the axis range
      const options = [
        { d: vx - x0, ok: x0 - 0.01 * sx >= xr0, apply: () => (row[x] = r2(x0 - (0.01 + 0.03 * rand()) * sx)) },
        { d: x1 - vx, ok: x1 + 0.01 * sx <= xr1, apply: () => (row[x] = r2(x1 + (0.01 + 0.03 * rand()) * sx)) },
        { d: vy - y0, ok: y0 - 0.01 * sy >= yr0, apply: () => (row[y] = r2(y0 - (0.01 + 0.03 * rand()) * sy)) },
        { d: y1 - vy, ok: y1 + 0.01 * sy <= yr1, apply: () => (row[y] = r2(y1 + (0.01 + 0.03 * rand()) * sy)) },
      ]
        .filter((o) => o.ok)
        .sort((a, b) => a.d - b.d);
      options[0]?.apply();
    }
    return { columns: table.columns, rows };
  }

  const k = Math.min(rows.length, Math.max(1, Math.round(c.fraction * rows.length)));
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  // rows nearest the region centre (normalised) are moved, so the change stays local
  const order = rows
    .map((row, i) => ({ i, d: ((Number(row[x]) - cx) / sx) ** 2 + ((Number(row[y]) - cy) / sy) ** 2 }))
    .filter((o) => Number.isFinite(o.d))
    .sort((a, b) => a.d - b.d)
    .slice(0, k);
  const clampX = (v: number) => Math.min(x1, Math.max(x0, v));
  const clampY = (v: number) => Math.min(y1, Math.max(y0, v));
  for (const { i } of order) {
    const row = rows[i];
    const t = rand();
    switch (c.pattern) {
      case 'cluster':
        row[x] = r2(clampX(cx + (normal(rand) * w) / 6));
        row[y] = r2(clampY(cy + (normal(rand) * h) / 6));
        break;
      case 'trend-up':
        row[x] = r2(x0 + t * w);
        row[y] = r2(clampY(y0 + t * h + normal(rand) * h * 0.05));
        break;
      case 'trend-down':
        row[x] = r2(x0 + t * w);
        row[y] = r2(clampY(y1 - t * h + normal(rand) * h * 0.05));
        break;
      case 'uniform':
        row[x] = r2(x0 + t * w);
        row[y] = r2(y0 + rand() * h);
        break;
    }
  }
  return { columns: table.columns, rows };
}

export function normBounds(b: Bounds): Bounds {
  return { x0: Math.min(b.x0, b.x1), x1: Math.max(b.x0, b.x1), y0: Math.min(b.y0, b.y1), y1: Math.max(b.y0, b.y1) };
}

/** Enforce pinned cells, numeric bounds and categorical domains (P5 [tool modify]; also last step of generation). */
export function applyConstraints(table: Table, constraints: Constraint[], spec: DatasetSpec): Table {
  const rows = table.rows.map((r) => ({ ...r }));
  for (const c of constraints) {
    if (c.kind === 'pin' && c.row >= 0 && c.row < rows.length) rows[c.row][c.column] = c.value;
  }
  for (const row of rows) for (const col of spec.columns) row[col.name] = conform(row[col.name], col);
  return { columns: table.columns, rows };
}

function conform(v: Cell, col: ColumnSpec): Cell {
  if (col.type === 'numeric') {
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isFinite(n)) return r2((col.min + col.max) / 2);
    return col.max > col.min ? Math.min(col.max, Math.max(col.min, n)) : n;
  }
  const s = String(v);
  if (col.categories.includes(s)) return s;
  const ci = col.categories.find((c) => c.toLowerCase() === s.trim().toLowerCase());
  return ci ?? col.categories[0] ?? s;
}

/** P4 [tool generate]: r7 + r9 → r10*. One preview per pattern applied inside the selected region. */
export function generatePatternCandidates(table: Table, sel: RegionSelection, spec: DatasetSpec, seed: number): PatternCandidate[] {
  return PATTERNS.map(({ pattern, fraction }) => ({
    pattern,
    fraction,
    preview: applyRegion(table, { ...regionFrom(sel, pattern, fraction, seed), id: 'preview' }, spec),
  }));
}

function regionFrom(sel: RegionSelection, pattern: Pattern, fraction: number, seed: number): RegionConstraint {
  return { id: newId('region'), source: 'region', kind: 'region', x: sel.x, y: sel.y, bounds: normBounds(sel.bounds), pattern, fraction, seed };
}

/** P4 [tool translate]: r9 + r11 → r2_3. The chosen pattern becomes a region constraint record. */
export function patternToConstraint(sel: RegionSelection, cand: PatternCandidate, seed: number): RegionConstraint {
  const c = regionFrom(sel, cand.pattern, cand.fraction, seed);
  c.bounds = { x0: r2(c.bounds.x0), x1: r2(c.bounds.x1), y0: r2(c.bounds.y0), y1: r2(c.bounds.y1) };
  return c;
}

/** P5 [tool translate]: (r7 before edit, r7_3 after edit) → r2_4. Each changed cell becomes a pin;
 *  an existing pin on the same cell is replaced. */
export function editsToConstraints(before: Table, after: Table, constraints: Constraint[], spec: DatasetSpec): Constraint[] {
  const next = [...constraints];
  const n = Math.min(before.rows.length, after.rows.length);
  for (let i = 0; i < n; i++) {
    for (const col of spec.columns) {
      const a = before.rows[i][col.name];
      const b = after.rows[i][col.name];
      if (a === b) continue;
      const value: Cell = col.type === 'numeric' ? r2(Number(b)) : String(b);
      if (col.type === 'numeric' && !Number.isFinite(value as number)) continue;
      const idx = next.findIndex((c) => c.kind === 'pin' && c.row === i && c.column === col.name);
      const pin: PinConstraint = { id: idx >= 0 ? next[idx].id : newId('pin'), source: 'edit', kind: 'pin', row: i, column: col.name, value };
      if (idx >= 0) next[idx] = pin;
      else next.push(pin);
    }
  }
  return next;
}

export function describeConstraint(c: Constraint): string {
  switch (c.kind) {
    case 'distribution':
      return `${c.column} ~ ${c.shape}(mean ${c.mean}, sd ${c.sd})`;
    case 'correlation':
      return `r(${c.a}, ${c.b}) = ${c.r}`;
    case 'categorical':
      return `${c.column} weights ${Object.entries(c.weights).map(([k, v]) => `${k}:${v}`).join(', ')}`;
    case 'region':
      return `${c.pattern} in ${c.x} ${c.bounds.x0}–${c.bounds.x1}, ${c.y} ${c.bounds.y0}–${c.bounds.y1}${c.pattern === 'empty' ? '' : ` (${Math.round(c.fraction * 100)}% of rows)`}`;
    case 'pin':
      return `row ${c.row + 1}: ${c.column} = ${c.value}`;
  }
}

