// datasets_1 (artifact tabular)* — built-in synthetic tabular datasets plus uploaded CSVs.
import { makeRng } from './rng.mjs';

function moons(rng, n = 600, noise = 0.18) {
  const X = [], y = [];
  for (let i = 0; i < n; i++) {
    const c = i % 2, t = rng() * Math.PI;
    const x = c === 0 ? [Math.cos(t), Math.sin(t)] : [1 - Math.cos(t), 0.5 - Math.sin(t)];
    X.push([x[0] + noise * rng.normal(), x[1] + noise * rng.normal()]);
    y.push(c);
  }
  return { X, y, features: ['x1', 'x2'], classes: ['upper', 'lower'] };
}

function circles(rng, n = 600, noise = 0.1) {
  const X = [], y = [];
  for (let i = 0; i < n; i++) {
    const c = i % 2, t = rng() * 2 * Math.PI, r = c === 0 ? 1 : 0.45;
    X.push([r * Math.cos(t) + noise * rng.normal(), r * Math.sin(t) + noise * rng.normal()]);
    y.push(c);
  }
  return { X, y, features: ['x1', 'x2'], classes: ['outer', 'inner'] };
}

function spirals(rng, n = 750, k = 3, noise = 0.25) {
  const X = [], y = [];
  for (let i = 0; i < n; i++) {
    const c = i % k, r = rng() * 1.0 + 0.05;
    const t = c * (2 * Math.PI / k) + r * 4 + noise * rng.normal() * 0.5;
    X.push([r * Math.sin(t), r * Math.cos(t)]);
    y.push(c);
  }
  return { X, y, features: ['x1', 'x2'], classes: ['arm A', 'arm B', 'arm C'] };
}

function blobs(rng, n = 800, k = 4, d = 6) {
  const centers = Array.from({ length: k }, () => Array.from({ length: d }, () => rng.normal() * 1.6));
  const X = [], y = [];
  for (let i = 0; i < n; i++) {
    const c = i % k;
    X.push(centers[c].map((m) => m + rng.normal() * 1.3));
    y.push(c);
  }
  return { X, y, features: Array.from({ length: d }, (_, i) => `f${i + 1}`), classes: ['c0', 'c1', 'c2', 'c3'] };
}

function checkerboard(rng, n = 800) {
  const X = [], y = [];
  for (let i = 0; i < n; i++) {
    const a = rng() * 4 - 2, b = rng() * 4 - 2, n1 = rng.normal() * 0.5;
    X.push([a, b, n1]);
    y.push((Math.floor(a + 2) + Math.floor(b + 2)) % 2);
  }
  return { X, y, features: ['x1', 'x2', 'noise'], classes: ['black', 'white'] };
}

const BUILTINS = [
  { id: 'moons', name: 'Two moons', description: 'Two interleaving half circles, 2 features, 2 classes.', make: moons },
  { id: 'circles', name: 'Concentric circles', description: 'Inner vs outer ring, 2 features, 2 classes.', make: circles },
  { id: 'spirals', name: 'Three spirals', description: 'Three interleaved spiral arms, 2 features, 3 classes.', make: spirals },
  { id: 'blobs', name: 'Gaussian blobs', description: 'Four overlapping clusters in 6 dimensions, 4 classes.', make: blobs },
  { id: 'checkerboard', name: 'Checkerboard', description: '4×4 checkerboard with one noise feature, 2 classes.', make: checkerboard },
];

function finalize(meta, raw, seed = 7) {
  const rng = makeRng(seed);
  const n = raw.X.length, d = raw.features.length;
  // standardize features
  const mean = Array(d).fill(0), sd = Array(d).fill(0);
  for (const r of raw.X) r.forEach((v, j) => (mean[j] += v / n));
  for (const r of raw.X) r.forEach((v, j) => (sd[j] += (v - mean[j]) ** 2 / n));
  const Xs = raw.X.map((r) => r.map((v, j) => (v - mean[j]) / (Math.sqrt(sd[j]) || 1)));
  const idx = rng.shuffle([...Array(n).keys()]);
  const nTr = Math.round(n * 0.6), nVa = Math.round(n * 0.2);
  const pick = (ids) => ({ X: ids.map((i) => Xs[i]), y: ids.map((i) => raw.y[i]) });
  return {
    ...meta,
    features: raw.features,
    classes: raw.classes,
    rows: n,
    raw: raw.X,
    labels: raw.y,
    split: { train: pick(idx.slice(0, nTr)), val: pick(idx.slice(nTr, nTr + nVa)), test: pick(idx.slice(nTr + nVa)) },
  };
}

export function builtinDatasets() {
  return BUILTINS.map((b, i) => finalize({ id: b.id, name: b.name, description: b.description, source: 'built-in' }, b.make(makeRng(100 + i))));
}

// Parse a CSV whose last column is the class label; all other columns must be numeric.
export function datasetFromCsv(name, csv) {
  const lines = csv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 12) throw new Error('CSV needs a header and at least 11 rows');
  const header = lines[0].split(',').map((s) => s.trim());
  if (header.length < 2) throw new Error('CSV needs at least one feature column and one label column');
  const X = [], labels = [];
  for (const [i, line] of lines.slice(1).entries()) {
    const cells = line.split(',').map((s) => s.trim());
    if (cells.length !== header.length) throw new Error(`row ${i + 2} has ${cells.length} cells, expected ${header.length}`);
    const feats = cells.slice(0, -1).map(Number);
    if (feats.some((v) => !Number.isFinite(v))) throw new Error(`row ${i + 2} has a non-numeric feature`);
    X.push(feats);
    labels.push(cells[cells.length - 1]);
  }
  const classes = [...new Set(labels)].sort();
  if (classes.length < 2) throw new Error('label column needs at least two classes');
  if (classes.length > 20) throw new Error('label column has more than 20 classes');
  const y = labels.map((l) => classes.indexOf(l));
  const id = 'csv_' + name.replace(/[^a-z0-9]+/gi, '_').toLowerCase() + '_' + Date.now().toString(36);
  return finalize({ id, name, description: `Uploaded CSV, ${header.length - 1} features, ${classes.length} classes.`, source: 'upload' },
    { X, y, features: header.slice(0, -1), classes });
}

export function datasetSummary(ds) {
  const counts = ds.classes.map((_, c) => ds.labels.filter((v) => v === c).length);
  return {
    id: ds.id, name: ds.name, description: ds.description, source: ds.source,
    features: ds.features, classes: ds.classes, rows: ds.rows, classCounts: counts,
    preview: ds.raw.slice(0, 8).map((r, i) => [...r.map((v) => +v.toFixed(3)), ds.classes[ds.labels[i]]]),
    scatter: ds.raw.slice(0, 300).map((r, i) => [r[0], r[1] ?? 0, ds.labels[i]]),
    split: { train: ds.split.train.y.length, val: ds.split.val.y.length, test: ds.split.test.y.length },
  };
}
