import type { Bookmark, Feature, Reading, Site, Terrain, ViewSpec } from '../design/types';

// Deterministic PRNG so the dataset is the same on every load.
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function valueNoise(w: number, h: number, rand: () => number, cell: number): Float32Array {
  const gw = Math.ceil(w / cell) + 2;
  const gh = Math.ceil(h / cell) + 2;
  const grid = new Float32Array(gw * gh).map(() => rand());
  const out = new Float32Array(w * h);
  const s = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx = x / cell;
      const gy = y / cell;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      const fx = s(gx - ix);
      const fy = s(gy - iy);
      const a = grid[iy * gw + ix];
      const b = grid[iy * gw + ix + 1];
      const c = grid[(iy + 1) * gw + ix];
      const d = grid[(iy + 1) * gw + ix + 1];
      out[y * w + x] = a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    }
  }
  return out;
}

/** Build r1: a synthetic terrain with a few named sites. */
export function makeTerrain(width = 256, height = 192, seed = 7): Terrain {
  const rand = mulberry32(seed);
  const elevation = new Float32Array(width * height);
  const octaves = [
    { cell: 64, amp: 1 },
    { cell: 32, amp: 0.5 },
    { cell: 16, amp: 0.25 },
    { cell: 8, amp: 0.12 },
    { cell: 4, amp: 0.06 },
  ];
  for (const o of octaves) {
    const n = valueNoise(width, height, rand, o.cell);
    for (let i = 0; i < n.length; i++) elevation[i] += n[i] * o.amp;
  }
  let min = Infinity;
  let max = -Infinity;
  for (const v of elevation) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  // Scale to metres: -200 .. 2400
  for (let i = 0; i < elevation.length; i++) {
    const t = (elevation[i] - min) / (max - min);
    elevation[i] = -200 + Math.pow(t, 1.3) * 2600;
  }
  min = Infinity;
  max = -Infinity;
  for (const v of elevation) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const names = ['Ashford', 'Brimley', 'Cold Spring', 'Dunmore', 'Eastwatch', 'Fallow', 'Greyhaven', 'Harrow', 'Ivydale', 'Juniper'];
  const sites: Site[] = names.map((name, i) => ({
    id: `s${i + 1}`,
    name,
    x: Math.round(12 + rand() * (width - 24)),
    y: Math.round(12 + rand() * (height - 24)),
  }));
  return { width, height, elevation, minElev: min, maxElev: max, cellSize: 30, sites };
}

export function elevAt(t: Terrain, x: number, y: number): number {
  const xi = Math.max(0, Math.min(t.width - 1, Math.round(x)));
  const yi = Math.max(0, Math.min(t.height - 1, Math.round(y)));
  return t.elevation[yi * t.width + xi];
}

/** r12: per-site sensor readings (e.g. snow depth, cm). Derived from elevation plus noise. */
export function makeReadings(t: Terrain, seed = 11): Reading[] {
  const rand = mulberry32(seed);
  return t.sites.map((s) => ({
    siteId: s.id,
    value: Math.round(Math.max(0, elevAt(t, s.x, s.y) / 15 + (rand() - 0.5) * 60)),
  }));
}

/** r14: initial view bookmarks. */
export function makeBookmarks(t: Terrain): Bookmark[] {
  return [
    { id: 'b1', name: 'Whole region', cx: t.width / 2, cy: t.height / 2, zoom: 1 },
    { id: 'b2', name: 'North-west', cx: t.width * 0.25, cy: t.height * 0.25, zoom: 2 },
    { id: 'b3', name: 'North-east', cx: t.width * 0.75, cy: t.height * 0.25, zoom: 2 },
    { id: 'b4', name: 'South-west', cx: t.width * 0.25, cy: t.height * 0.75, zoom: 2 },
    { id: 'b5', name: 'South-east', cx: t.width * 0.75, cy: t.height * 0.75, zoom: 2 },
    { id: 'b6', name: 'Centre close-up', cx: t.width / 2, cy: t.height / 2, zoom: 3 },
  ];
}

/** r15: features of interest (weighted sites). */
export function makeFeatures(t: Terrain): Feature[] {
  return t.sites.map((s, i) => ({ siteId: s.id, weight: i % 3 === 0 ? 3 : i % 3 === 1 ? 2 : 1 }));
}

export function initialViewSpec(t: Terrain): ViewSpec {
  return {
    cx: t.width / 2,
    cy: t.height / 2,
    zoom: 1,
    colormap: 'terrain',
    hillshade: true,
    contours: false,
    showSites: true,
    exaggeration: 2,
    highlight: null,
    focusSiteId: null,
    origin: 'initial',
  };
}
