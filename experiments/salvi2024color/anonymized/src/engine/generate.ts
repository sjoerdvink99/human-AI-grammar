import { normal, phi, rng } from './random';
import { applyConstraints, applyRegion } from './constraints';
import type {
  CategoricalColumnSpec,
  Constraint,
  DatasetSpec,
  DistributionConstraint,
  NumericColumnSpec,
  Row,
  Shape,
  Table,
  Variant,
} from './types';

const SKEW_K = 0.75;
const SKEW_MEAN = Math.exp((SKEW_K * SKEW_K) / 2);
const SKEW_SD = Math.sqrt((Math.exp(SKEW_K * SKEW_K) - 1) * Math.exp(SKEW_K * SKEW_K));
// Standard deviation of the bimodal transform below for z ~ N(0,1) (0.54·sign(z) + 0.45·z).
const BIMODAL_SD = 0.939;

/** Monotone transform of a standard normal draw into the requested shape (standardised). */
function shapeTransform(shape: Shape, z: number): number {
  switch (shape) {
    case 'normal':
      return z;
    case 'uniform':
      return Math.sqrt(3) * (2 * phi(z) - 1);
    case 'skewed':
      return (Math.exp(SKEW_K * z) - SKEW_MEAN) / SKEW_SD;
    case 'bimodal':
      return (z < 0 ? -0.9 + 0.45 * (z + 0.8) : 0.9 + 0.45 * (z - 0.8)) / BIMODAL_SD;
  }
}

export function defaultDistribution(col: NumericColumnSpec): Omit<DistributionConstraint, 'id' | 'source'> {
  return {
    kind: 'distribution',
    column: col.name,
    shape: 'normal',
    mean: round((col.min + col.max) / 2),
    sd: round((col.max - col.min) / 6),
  };
}

/** Cholesky factor; shrinks off-diagonal entries until the matrix is positive definite. */
export function cholesky(input: number[][]): number[][] {
  const n = input.length;
  let m = input.map((r) => [...r]);
  for (let attempt = 0; attempt < 60; attempt++) {
    const L = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    let ok = true;
    for (let i = 0; i < n && ok; i++) {
      for (let j = 0; j <= i; j++) {
        let s = m[i][j];
        for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
        if (i === j) {
          if (s <= 1e-9) {
            ok = false;
            break;
          }
          L[i][i] = Math.sqrt(s);
        } else {
          L[i][j] = s / L[j][j];
        }
      }
    }
    if (ok) return L;
    m = m.map((r, i) => r.map((v, j) => (i === j ? v : v * 0.9)));
  }
  return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
}

export function round(v: number, d = 2): number {
  const f = 10 ** d;
  return Math.round(v * f) / f;
}

/** P1 [tool generate]: r1 + r2* → r3. Gaussian copula over numeric columns, weighted categories,
 *  then region patterns and pinned cells. Also used by P2 [tool modify] to regenerate. */
export function generateDataset(spec: DatasetSpec, constraints: Constraint[]): Table {
  const rand = rng(spec.seed);
  const numeric = spec.columns.filter((c): c is NumericColumnSpec => c.type === 'numeric');
  const categorical = spec.columns.filter((c): c is CategoricalColumnSpec => c.type === 'categorical');
  const n = Math.max(1, Math.floor(spec.rowCount));

  const corr: number[][] = numeric.map((_, i) => numeric.map((_, j) => (i === j ? 1 : 0)));
  for (const c of constraints) {
    if (c.kind !== 'correlation') continue;
    const i = numeric.findIndex((x) => x.name === c.a);
    const j = numeric.findIndex((x) => x.name === c.b);
    if (i < 0 || j < 0 || i === j) continue;
    const r = Math.max(-0.99, Math.min(0.99, c.r));
    corr[i][j] = r;
    corr[j][i] = r;
  }
  const L = cholesky(corr);
  const dists = numeric.map(
    (col) =>
      (constraints.find((c) => c.kind === 'distribution' && c.column === col.name) as
        | DistributionConstraint
        | undefined) ?? defaultDistribution(col),
  );

  const rows: Row[] = [];
  for (let r = 0; r < n; r++) {
    const e = numeric.map(() => normal(rand));
    const row: Row = {};
    numeric.forEach((col, i) => {
      let z = 0;
      for (let k = 0; k <= i; k++) z += L[i][k] * e[k];
      const d = dists[i];
      const v = d.mean + d.sd * shapeTransform(d.shape, z);
      row[col.name] = round(reflect(v, col.min, col.max));
    });
    for (const col of categorical) {
      const w = constraints.find((c) => c.kind === 'categorical' && c.column === col.name);
      row[col.name] = pickCategory(col.categories, w && w.kind === 'categorical' ? w.weights : undefined, rand());
    }
    rows.push(row);
  }
  let table: Table = { columns: spec.columns.map((c) => c.name), rows };
  for (const c of constraints) if (c.kind === 'region') table = applyRegion(table, c, spec);
  return applyConstraints(table, constraints, spec);
}

function reflect(v: number, lo: number, hi: number): number {
  if (!(hi > lo)) return v;
  let x = v;
  for (let i = 0; i < 4 && (x < lo || x > hi); i++) x = x < lo ? 2 * lo - x : 2 * hi - x;
  return Math.min(hi, Math.max(lo, x));
}

function pickCategory(categories: string[], weights: Record<string, number> | undefined, u: number): string {
  if (!categories.length) return '';
  const w = categories.map((c) => Math.max(0, weights?.[c] ?? 1));
  const total = w.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  for (let i = 0; i < categories.length; i++) {
    acc += w[i] / total;
    if (u < acc) return categories[i];
  }
  return categories[categories.length - 1];
}

const SHAPES: Shape[] = ['normal', 'uniform', 'skewed', 'bimodal'];

/** P3 [tool generate]: r1 → r5*. Draws k candidate datasets from the specification alone,
 *  each with randomly drawn shapes, correlations and category weights. */
export function generateVariants(spec: DatasetSpec, k = 6): Variant[] {
  const out: Variant[] = [];
  for (let v = 0; v < k; v++) {
    const rand = rng(spec.seed * 7919 + v * 104729 + 1);
    const constraints: Constraint[] = [];
    const summary: string[] = [];
    const numeric = spec.columns.filter((c): c is NumericColumnSpec => c.type === 'numeric');
    for (const col of numeric) {
      const range = col.max - col.min;
      const shape = SHAPES[Math.floor(rand() * SHAPES.length)];
      const mean = round(col.min + range * (0.3 + 0.4 * rand()));
      const sd = round(range * (0.08 + 0.12 * rand()));
      constraints.push({ id: `v${v}_${col.name}`, source: 'user', kind: 'distribution', column: col.name, shape, mean, sd });
      summary.push(`${col.name}: ${shape}`);
    }
    for (let i = 0; i < numeric.length; i++) {
      for (let j = i + 1; j < numeric.length; j++) {
        if (rand() < 0.45) continue;
        const r = round((rand() * 2 - 1) * 0.9, 2);
        constraints.push({ id: `v${v}_r${i}${j}`, source: 'user', kind: 'correlation', a: numeric[i].name, b: numeric[j].name, r });
        summary.push(`r(${numeric[i].name}, ${numeric[j].name}) = ${r}`);
      }
    }
    for (const col of spec.columns) {
      if (col.type !== 'categorical') continue;
      const weights: Record<string, number> = {};
      for (const c of col.categories) weights[c] = round(0.2 + rand(), 2);
      constraints.push({ id: `v${v}_${col.name}`, source: 'user', kind: 'categorical', column: col.name, weights });
    }
    const table = generateDataset({ ...spec, seed: spec.seed + 1000 * (v + 1) }, constraints);
    out.push({ id: `variant_${v + 1}`, table, summary });
  }
  return out;
}
