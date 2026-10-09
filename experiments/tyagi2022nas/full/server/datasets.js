// datasets_1: the available training datasets (tabular rows: features + class label).
import { makeRng } from './rng.js';

const GENERATORS = {
  moons: {
    name: 'Two moons',
    description: 'Two interleaving half circles with noise (2 features, 2 classes).',
    template: { cells: 2, nodes: 3 },
    make(rng, n) {
      const rows = [];
      for (let i = 0; i < n; i++) {
        const c = i % 2;
        const t = rng() * Math.PI;
        const x = c === 0 ? Math.cos(t) : 1 - Math.cos(t);
        const y = c === 0 ? Math.sin(t) : 0.5 - Math.sin(t);
        rows.push({ x: [x + rng.normal() * 0.15, y + rng.normal() * 0.15], y: c });
      }
      return rows;
    },
  },
  circles: {
    name: 'Concentric circles',
    description: 'An inner disc surrounded by a ring (2 features, 2 classes).',
    template: { cells: 2, nodes: 3 },
    make(rng, n) {
      const rows = [];
      for (let i = 0; i < n; i++) {
        const c = i % 2;
        const r = (c === 0 ? 0.4 : 1.0) + rng.normal() * 0.1;
        const t = rng() * 2 * Math.PI;
        rows.push({ x: [r * Math.cos(t), r * Math.sin(t)], y: c });
      }
      return rows;
    },
  },
  spirals: {
    name: 'Three spirals',
    description: 'Three interleaved spiral arms (2 features, 3 classes). Hardest.',
    template: { cells: 3, nodes: 3 },
    make(rng, n) {
      const rows = [];
      for (let i = 0; i < n; i++) {
        const c = i % 3;
        const t = rng();
        const r = t;
        const a = c * (2 * Math.PI / 3) + t * 4 + rng.normal() * 0.2;
        rows.push({ x: [r * Math.sin(a), r * Math.cos(a)], y: c });
      }
      return rows;
    },
  },
  blobs: {
    name: 'Gaussian blobs (8-D)',
    description: 'Four overlapping Gaussian clusters in 8 dimensions (8 features, 4 classes).',
    template: { cells: 1, nodes: 3 },
    make(rng, n) {
      const centers = Array.from({ length: 4 }, () => Array.from({ length: 8 }, () => rng.normal() * 1.2));
      const rows = [];
      for (let i = 0; i < n; i++) {
        const c = i % 4;
        rows.push({ x: centers[c].map((m) => m + rng.normal()), y: c });
      }
      return rows;
    },
  },
  xor: {
    name: 'XOR checkerboard',
    description: '3x3 checkerboard pattern (2 features, 2 classes).',
    template: { cells: 2, nodes: 4 },
    make(rng, n) {
      const rows = [];
      for (let i = 0; i < n; i++) {
        const x = rng() * 3, y = rng() * 3;
        const c = (Math.floor(x) + Math.floor(y)) % 2;
        rows.push({ x: [x - 1.5, y - 1.5], y: c });
      }
      return rows;
    },
  },
};

const N_ROWS = 900;

export function listDatasets() {
  return Object.entries(GENERATORS).map(([id, g]) => {
    const d = loadDataset(id);
    return {
      id, name: g.name, description: g.description,
      rows: d.rows.length, features: d.features, classes: d.classes,
      preview: d.rows.slice(0, 120).map((r) => [r.x[0], r.x[1], r.y]),
      head: d.rows.slice(0, 6),
    };
  });
}

const cache = new Map();

// dataset_1: rows with a fixed 60/20/20 train/val/test split, features standardised.
export function loadDataset(id) {
  if (cache.has(id)) return cache.get(id);
  const g = GENERATORS[id];
  if (!g) throw new Error(`Unknown dataset ${id}`);
  const rng = makeRng(id.length * 7919 + id.charCodeAt(0));
  const rows = rng.shuffle(g.make(rng, N_ROWS));
  const features = rows[0].x.length;
  const mean = Array(features).fill(0), sd = Array(features).fill(0);
  for (const r of rows) r.x.forEach((v, j) => (mean[j] += v / rows.length));
  for (const r of rows) r.x.forEach((v, j) => (sd[j] += (v - mean[j]) ** 2 / rows.length));
  for (const r of rows) r.x = r.x.map((v, j) => (v - mean[j]) / (Math.sqrt(sd[j]) || 1));
  const classes = new Set(rows.map((r) => r.y)).size;
  const a = Math.floor(rows.length * 0.6), b = Math.floor(rows.length * 0.8);
  const d = {
    id, name: g.name, features, classes, rows,
    train: rows.slice(0, a), val: rows.slice(a, b), test: rows.slice(b),
    templateDefaults: g.template,
  };
  cache.set(id, d);
  return d;
}
