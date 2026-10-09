// [tool_2 extract] (segment_count via eigengap) and [tool_2 decompose] (spectral clustering into segments).
import { EigenvalueDecomposition, Matrix } from 'ml-matrix';
import { DualEdge, Mesh, MinHeap, dualEdges, faceCount, faceGeometry, rng } from './geometry.ts';

export const MIN_SEGMENTS = 2;
export const MAX_SEGMENTS = 16;

/** Over-segmentation into patches + patch affinity graph + its spectrum. Computed once per mesh_2. */
export interface SpectralBasis {
  facePatch: Int32Array;
  patchCount: number;
  patchArea: Float64Array;
  eigenvalues: number[]; // ascending
  eigenvectors: number[][]; // eigenvectors[i] = i-th eigenvector over patches
  components: number;
  edges: DualEdge[];
  areas: Float64Array;
}

export function buildSpectralBasis(mesh: Mesh, patchTarget = 500): SpectralBasis {
  const geo = faceGeometry(mesh);
  const nf = faceCount(mesh);
  const edges = dualEdges(mesh, geo);

  // Dual graph adjacency.
  const adjStart = new Int32Array(nf + 1);
  for (const e of edges) {
    adjStart[e.f + 1]++;
    adjStart[e.g + 1]++;
  }
  for (let i = 0; i < nf; i++) adjStart[i + 1] += adjStart[i];
  const fill = adjStart.slice(0, nf);
  const adjFace = new Int32Array(edges.length * 2);
  const adjEdge = new Int32Array(edges.length * 2);
  edges.forEach((e, i) => {
    adjFace[fill[e.f]] = e.g;
    adjEdge[fill[e.f]++] = i;
    adjFace[fill[e.g]] = e.f;
    adjEdge[fill[e.g]++] = i;
  });

  // Angular cost: concave creases are strong boundaries (minima rule), convex ones weak.
  const angCost = edges.map((e) => (1 - Math.cos(e.angle)) * (e.concave ? 1 : 0.2));
  // Fixed angular scale: a 90° convex crease keeps ~45% affinity, a 90° concave crease ~2%.
  const meanAng = 0.05;

  // Patches: farthest-point seeds grown with multi-source Dijkstra on the dual graph.
  const c = geo.centroids;
  const target = Math.min(patchTarget, nf);
  const dist = new Float64Array(nf).fill(Infinity);
  const facePatch = new Int32Array(nf).fill(-1);
  const seeds: number[] = [];
  const minEuclid = new Float64Array(nf).fill(Infinity);
  let next = 0;
  const addSeed = (f: number) => {
    seeds.push(f);
    for (let g = 0; g < nf; g++) {
      const d = (c[3 * g] - c[3 * f]) ** 2 + (c[3 * g + 1] - c[3 * f + 1]) ** 2 + (c[3 * g + 2] - c[3 * f + 2]) ** 2;
      if (d < minEuclid[g]) minEuclid[g] = d;
    }
    let best = 0;
    for (let g = 0; g < nf; g++) if (minEuclid[g] > minEuclid[best]) best = g;
    next = best;
  };
  addSeed(0);
  while (seeds.length < target) addSeed(next);

  const grow = (startSeeds: number[]) => {
    const heap = new MinHeap();
    for (const s of startSeeds) {
      if (facePatch[s] !== -1 && dist[s] === 0) continue;
      dist[s] = 0;
      facePatch[s] = seeds.indexOf(s);
      heap.push(0, s);
    }
    while (heap.size) {
      const [d, f] = heap.pop();
      if (d > dist[f]) continue;
      for (let j = adjStart[f]; j < adjStart[f + 1]; j++) {
        const g = adjFace[j];
        const step = Math.hypot(c[3 * g] - c[3 * f], c[3 * g + 1] - c[3 * f + 1], c[3 * g + 2] - c[3 * f + 2]) * (1 + (4 * angCost[adjEdge[j]]) / meanAng);
        if (d + step < dist[g]) {
          dist[g] = d + step;
          facePatch[g] = facePatch[f];
          heap.push(dist[g], g);
        }
      }
    }
  };
  // seeds may collide (identical index) — dedupe
  const uniq = [...new Set(seeds)];
  seeds.length = 0;
  seeds.push(...uniq);
  grow(seeds);
  // Components without a seed get their own.
  for (let f = 0; f < nf; f++) {
    if (facePatch[f] === -1) {
      seeds.push(f);
      grow([f]);
    }
  }
  // Compact patch ids (some seeds may have been swallowed).
  const remap = new Map<number, number>();
  for (let f = 0; f < nf; f++) {
    let id = remap.get(facePatch[f]);
    if (id === undefined) {
      id = remap.size;
      remap.set(facePatch[f], id);
    }
    facePatch[f] = id;
  }
  const P = remap.size;
  const patchArea = new Float64Array(P);
  for (let f = 0; f < nf; f++) patchArea[facePatch[f]] += geo.areas[f];

  // Patch affinity.
  const W = Matrix.zeros(P, P);
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    const a = facePatch[e.f], b = facePatch[e.g];
    if (a === b) continue;
    const w = e.length * Math.exp(-angCost[i] / meanAng);
    W.set(a, b, W.get(a, b) + w);
    W.set(b, a, W.get(b, a) + w);
  }
  const deg = new Float64Array(P);
  for (let i = 0; i < P; i++) {
    let s = 0;
    for (let j = 0; j < P; j++) s += W.get(i, j);
    deg[i] = s || 1e-12;
  }
  const L = Matrix.zeros(P, P);
  for (let i = 0; i < P; i++) {
    for (let j = 0; j < P; j++) {
      const v = (i === j ? 1 : 0) - W.get(i, j) / Math.sqrt(deg[i] * deg[j]);
      L.set(i, j, v);
    }
  }
  const evd = new EigenvalueDecomposition(L, { assumeSymmetric: true });
  const vals = evd.realEigenvalues;
  const V = evd.eigenvectorMatrix;
  const order = vals.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const keep = Math.min(P, MAX_SEGMENTS + 2);
  const eigenvalues = order.slice(0, keep).map(([v]) => Math.max(0, v));
  const eigenvectors = order.slice(0, keep).map(([, i]) => V.getColumn(i).map((x, r) => x / Math.sqrt(deg[r])));
  const components = eigenvalues.filter((v) => v < 1e-8).length || 1;
  return { facePatch, patchCount: P, patchArea, eigenvalues, eigenvectors, components, edges, areas: geo.areas };
}

/** [tool_2 extract]: segment_count from the largest eigengap of the normalised Laplacian. */
export function estimateSegmentCount(b: SpectralBasis): number {
  const lo = Math.max(MIN_SEGMENTS, Math.min(b.components, MAX_SEGMENTS));
  const hi = Math.max(lo, Math.min(8, b.eigenvalues.length - 1));
  let best = lo;
  let bestGap = -Infinity;
  for (let k = lo; k <= hi; k++) {
    const gap = b.eigenvalues[k] - b.eigenvalues[k - 1];
    if (gap > bestGap) {
      bestGap = gap;
      best = k;
    }
  }
  return best;
}

/** [tool_2 decompose]: spectral clustering of the patch graph into k segments; returns per-face segment ids. */
export function decompose(mesh: Mesh, b: SpectralBasis, k: number): { faceSegments: Int32Array; count: number } {
  k = Math.max(MIN_SEGMENTS, Math.min(MAX_SEGMENTS, Math.round(k), b.patchCount));
  const P = b.patchCount;
  // Embedding: first k eigenvectors, rows normalised (Ng–Jordan–Weiss).
  const X: number[][] = [];
  for (let p = 0; p < P; p++) {
    const row = Array.from({ length: k }, (_, i) => b.eigenvectors[i][p]);
    const n = Math.hypot(...row) || 1;
    X.push(row.map((x) => x / n));
  }
  const assign = kmeans(X, Array.from(b.patchArea), k, 12);

  // Per face, then merge tiny disconnected fragments into the neighbour sharing the longest boundary.
  const nf = faceCount(mesh);
  let seg: Int32Array = Int32Array.from({ length: nf }, (_, f) => assign[b.facePatch[f]]);
  seg = cleanupFragments(seg, b.edges, b.areas, 0.004);
  // compact
  const remap = new Map<number, number>();
  const sorted = [...new Set(seg)].sort((a, c) => a - c);
  sorted.forEach((s, i) => remap.set(s, i));
  for (let f = 0; f < nf; f++) seg[f] = remap.get(seg[f])!;
  return { faceSegments: seg, count: remap.size };
}

function kmeans(X: number[][], weights: number[], k: number, restarts: number): number[] {
  const n = X.length;
  const d = X[0].length;
  const rand = rng(1234);
  let bestAssign: number[] = [];
  let bestCost = Infinity;
  for (let r = 0; r < restarts; r++) {
    // k-means++ init
    const centers: number[][] = [X[Math.floor(rand() * n)].slice()];
    const dmin = new Float64Array(n).fill(Infinity);
    while (centers.length < k) {
      const last = centers[centers.length - 1];
      let total = 0;
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let j = 0; j < d; j++) s += (X[i][j] - last[j]) ** 2;
        dmin[i] = Math.min(dmin[i], s);
        total += dmin[i] * weights[i];
      }
      let t = rand() * total;
      let pick = n - 1;
      for (let i = 0; i < n; i++) {
        t -= dmin[i] * weights[i];
        if (t <= 0) {
          pick = i;
          break;
        }
      }
      centers.push(X[pick].slice());
    }
    const assign = new Array(n).fill(0);
    let cost = Infinity;
    for (let it = 0; it < 60; it++) {
      let changed = false;
      cost = 0;
      for (let i = 0; i < n; i++) {
        let bi = 0, bd = Infinity;
        for (let c = 0; c < k; c++) {
          let s = 0;
          for (let j = 0; j < d; j++) s += (X[i][j] - centers[c][j]) ** 2;
          if (s < bd) {
            bd = s;
            bi = c;
          }
        }
        if (assign[i] !== bi) changed = true;
        assign[i] = bi;
        cost += bd * weights[i];
      }
      const sums = Array.from({ length: k }, () => new Array(d).fill(0));
      const ws = new Array(k).fill(0);
      for (let i = 0; i < n; i++) {
        ws[assign[i]] += weights[i];
        for (let j = 0; j < d; j++) sums[assign[i]][j] += X[i][j] * weights[i];
      }
      for (let c = 0; c < k; c++) if (ws[c] > 0) centers[c] = sums[c].map((s) => s / ws[c]);
      if (!changed && it > 0) break;
    }
    if (cost < bestCost) {
      bestCost = cost;
      bestAssign = assign.slice();
    }
  }
  return bestAssign;
}

function cleanupFragments(seg: Int32Array, edges: DualEdge[], areas: Float64Array, minFrac: number): Int32Array {
  const nf = seg.length;
  const total = areas.reduce((a, b) => a + b, 0);
  const adj: number[][] = Array.from({ length: nf }, () => []);
  const elen: number[][] = Array.from({ length: nf }, () => []);
  for (const e of edges) {
    adj[e.f].push(e.g);
    elen[e.f].push(e.length);
    adj[e.g].push(e.f);
    elen[e.g].push(e.length);
  }
  for (let pass = 0; pass < 4; pass++) {
    const comp = new Int32Array(nf).fill(-1);
    const comps: { faces: number[]; area: number; seg: number }[] = [];
    for (let f = 0; f < nf; f++) {
      if (comp[f] !== -1) continue;
      const id = comps.length;
      const stack = [f];
      comp[f] = id;
      const faces: number[] = [];
      let area = 0;
      while (stack.length) {
        const x = stack.pop()!;
        faces.push(x);
        area += areas[x];
        for (const y of adj[x]) if (comp[y] === -1 && seg[y] === seg[f]) {
          comp[y] = id;
          stack.push(y);
        }
      }
      comps.push({ faces, area, seg: seg[f] });
    }
    // Keep each segment's largest component; merge small others.
    const largest = new Map<number, number>();
    comps.forEach((c, i) => {
      const cur = largest.get(c.seg);
      if (cur === undefined || comps[cur].area < c.area) largest.set(c.seg, i);
    });
    let changed = false;
    comps.forEach((c, i) => {
      if (largest.get(c.seg) === i || c.area / total >= minFrac) return;
      const border = new Map<number, number>();
      for (const x of c.faces) adj[x].forEach((y, j) => {
        if (comp[y] !== i) border.set(seg[y], (border.get(seg[y]) ?? 0) + elen[x][j]);
      });
      let best = -1, bl = -1;
      for (const [s, l] of border) if (l > bl) {
        bl = l;
        best = s;
      }
      if (best >= 0 && best !== c.seg) {
        for (const x of c.faces) seg[x] = best;
        changed = true;
      }
    });
    if (!changed) break;
  }
  return seg;
}
