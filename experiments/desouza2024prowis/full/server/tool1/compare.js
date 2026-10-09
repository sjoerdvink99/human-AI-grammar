// tool_1 — process 5: precip_features (nine statistics per run) and PCA → run_coordinates.
import { extractFieldData } from './extract.js';

export const FEATURE_NAMES = [
  'mean accumulated (mm)', 'max accumulated (mm)', 'std of accumulated (mm)',
  'max hourly rate (mm/h)', 'mean hourly domain rate (mm/h)', 'area fraction acc ≥ 1 mm',
  'area fraction acc ≥ 10 mm', 'peak hour (domain mean)', 'rainy hours (domain mean ≥ 0.1)',
];

// [tool_1 extract] simulation_outputs → precip_features. Uses the outermost domain (d01).
export function precipFeatures(dataDir, runId) {
  const fd = extractFieldData(dataDir, runId, 'd01', 'PRECIP');
  if (fd.values.length < 2) return null;
  const cells = fd.values[0].length;
  const acc = new Array(cells).fill(0);
  let maxRate = 0;
  const domainMean = fd.values.map((v) => {
    let s = 0;
    for (let c = 0; c < cells; c++) { acc[c] += v[c]; s += v[c]; if (v[c] > maxRate) maxRate = v[c]; }
    return s / cells;
  });
  const mean = acc.reduce((s, x) => s + x, 0) / cells;
  const std = Math.sqrt(acc.reduce((s, x) => s + (x - mean) ** 2, 0) / cells);
  const peak = domainMean.indexOf(Math.max(...domainMean));
  return {
    hours: fd.values.length,
    values: [
      mean, Math.max(...acc), std, maxRate, domainMean.reduce((s, x) => s + x, 0) / domainMean.length,
      acc.filter((x) => x >= 1).length / cells, acc.filter((x) => x >= 10).length / cells,
      fd.hours[peak], domainMean.filter((x) => x >= 0.1).length,
    ].map((x) => Math.round(x * 1000) / 1000),
  };
}

// Power iteration for the top-k eigenvectors of a symmetric matrix.
function topEigen(C, k) {
  const n = C.length;
  const vecs = [], vals = [];
  const M = C.map((r) => [...r]);
  for (let e = 0; e < k; e++) {
    let v = Array.from({ length: n }, (_, i) => 1 / Math.sqrt(n) + (i === e ? 0.5 : 0));
    let lambda = 0;
    for (let it = 0; it < 300; it++) {
      const w = M.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));
      const norm = Math.sqrt(w.reduce((s, x) => s + x * x, 0)) || 1;
      lambda = norm;
      v = w.map((x) => x / norm);
    }
    vecs.push(v); vals.push(lambda);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) M[i][j] -= lambda * v[i] * v[j];
  }
  return { vecs, vals };
}

// [tool_1 translate] precip_features → run_coordinates (standardised features, 2-component PCA)
export function pca2d(rows) {
  const m = rows.length;
  if (m === 0) return { coords: [], explained: [0, 0] };
  const d = rows[0].length;
  const mu = Array.from({ length: d }, (_, j) => rows.reduce((s, r) => s + r[j], 0) / m);
  const sd = Array.from({ length: d }, (_, j) => Math.sqrt(rows.reduce((s, r) => s + (r[j] - mu[j]) ** 2, 0) / m) || 1);
  const Z = rows.map((r) => r.map((x, j) => (x - mu[j]) / sd[j]));
  if (m === 1) return { coords: [[0, 0]], explained: [0, 0] };
  const C = Array.from({ length: d }, (_, a) => Array.from({ length: d }, (_, b) => Z.reduce((s, r) => s + r[a] * r[b], 0) / (m - 1)));
  const { vecs, vals } = topEigen(C, 2);
  const total = C.reduce((s, r, i) => s + r[i], 0) || 1;
  const coords = Z.map((r) => vecs.map((v) => Math.round(r.reduce((s, x, j) => s + x * v[j], 0) * 1000) / 1000));
  return { coords, explained: vals.map((v) => Math.round((v / total) * 1000) / 1000), loadings: vecs };
}

export function compareRuns(store) {
  const items = [];
  for (const r of store.runs()) {
    const f = precipFeatures(store.dataDir, r.config.id);
    if (f) items.push({ runId: r.config.id, name: r.config.name, status: r.status, settings: r.config.settings, parentId: r.config.parentId, features: f.values, hours: f.hours });
  }
  const { coords, explained, loadings } = pca2d(items.map((x) => x.features));
  items.forEach((x, i) => { x.coord = coords[i]; });
  return { featureNames: FEATURE_NAMES, runs: items, explained, loadings };
}
