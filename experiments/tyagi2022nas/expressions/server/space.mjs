// Processes 3, 4, 5 — architecture space projection, region-based generation, path frequency.
import { OP_KINDS, enabledOps } from './supernet.mjs';
import { archFromOps, opsToMask, masksToArchs } from './search.mjs';

// [tool generate] template_2 -> sampled_architectures_1*: unique uniform samples plus the
// current population (so evaluated members can be coloured by their validation score).
export function sampleArchitectures(template, n, rng, include = []) {
  const seen = new Map();
  for (const a of include) if (!seen.has(a.key)) seen.set(a.key, a);
  const total = template.layers.reduce((p, _, l) => p * enabledOps(template, l).length, 1);
  const target = Math.min(seen.size + n, total);
  let guard = 0;
  while (seen.size < target && guard++ < n * 50) {
    const a = archFromOps(template.layers.map((_, l) => { const e = enabledOps(template, l); return e[rng.int(e.length)]; }));
    if (!seen.has(a.key)) seen.set(a.key, a);
  }
  return [...seen.values()];
}

// [tool match] sampled_architectures -> distance_matrix_1: Hamming distance between paths.
export function distanceMatrix(archs) {
  const n = archs.length;
  const D = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      let d = 0;
      for (let l = 0; l < archs[i].ops.length; l++) if (archs[i].ops[l] !== archs[j].ops[l]) d++;
      D[i][j] = D[j][i] = d;
    }
  return D;
}

// [tool translate] distance_matrix -> search_positions_1: classical MDS to 2-D, scaled to [0,1].
// A tiny deterministic jitter separates points that share coordinates.
export function classicalMDS(D, rng) {
  const n = D.length;
  if (n === 0) return [];
  const B = Array.from({ length: n }, () => new Float64Array(n));
  const rowMean = new Float64Array(n);
  let all = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const s = D[i][j] ** 2; rowMean[i] += s / n; all += s / (n * n); }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) B[i][j] = -0.5 * (D[i][j] ** 2 - rowMean[i] - rowMean[j] + all);
  const vecs = [];
  for (let c = 0; c < 2; c++) {
    let v = Float64Array.from({ length: n }, () => rng() - 0.5), lambda = 0;
    for (let it = 0; it < 200; it++) {
      const w = new Float64Array(n);
      for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < n; j++) s += B[i][j] * v[j]; w[i] = s; }
      for (const u of vecs) { const dot = w.reduce((s, x, i) => s + x * u.v[i], 0); for (let i = 0; i < n; i++) w[i] -= dot * u.v[i]; }
      const norm = Math.hypot(...w) || 1;
      lambda = norm;
      v = w.map((x) => x / norm);
    }
    vecs.push({ v, lambda });
  }
  const pts = Array.from({ length: n }, (_, i) => vecs.map((u) => u.v[i] * Math.sqrt(Math.max(u.lambda, 0))));
  const span = [0, 1].map((k) => { const xs = pts.map((p) => p[k]); return [Math.min(...xs), Math.max(...xs)]; });
  return pts.map((p) => p.map((x, k) => {
    const [lo, hi] = span[k];
    const t = hi > lo ? (x - lo) / (hi - lo) : 0.5;
    return Math.min(1, Math.max(0, 0.04 + 0.92 * t + (rng() - 0.5) * 0.025));
  }));
}

// [tool select] search_region_1 -> region_candidates_1*: indices of points inside the rectangle.
export function pointsInRegion(positions, region) {
  const x0 = Math.min(region.x0, region.x1), x1 = Math.max(region.x0, region.x1);
  const y0 = Math.min(region.y0, region.y1), y1 = Math.max(region.y0, region.y1);
  return positions.map((p, i) => [p, i]).filter(([p]) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1).map(([, i]) => i);
}

// [tool generate] region_candidates -> candidate_masks_2*: new masks drawn from the per-layer
// op distribution of the region (lightly smoothed), preferring paths not already in the region.
export function generateFromRegion(regionArchs, template, n, rng) {
  const L = template.layers.length;
  const dist = Array.from({ length: L }, (_, l) => {
    const e = enabledOps(template, l);
    return e.map((kind) => ({ kind, w: 0.1 + regionArchs.filter((a) => a.ops[l] === kind).length }));
  });
  const existing = new Set(regionArchs.map((a) => a.key)), seen = new Set();
  const masks = [];
  for (let tries = 0; masks.length < n && tries < n * 40; tries++) {
    const ops = dist.map((d) => {
      let r = rng() * d.reduce((s, o) => s + o.w, 0);
      for (const o of d) { r -= o.w; if (r <= 0) return o.kind; }
      return d[d.length - 1].kind;
    });
    const key = archFromOps(ops).key;
    if (seen.has(key) || (existing.has(key) && tries < n * 20)) continue;
    seen.add(key);
    masks.push(opsToMask(ops));
  }
  return masks;
}

export { masksToArchs };

// [tool extract] population + path_fitness -> path_frequency_1: share of the population using each
// op per layer, plus mean fitness of members using it.
export function pathFrequency(template, population, fitness) {
  return template.layers.map((_, l) => OP_KINDS.map((kind) => {
    const idx = population.map((a, i) => (a.ops[l] === kind ? i : -1)).filter((i) => i >= 0);
    return {
      kind,
      frequency: population.length ? idx.length / population.length : 0,
      meanFitness: idx.length ? idx.reduce((s, i) => s + fitness[i], 0) / idx.length : null,
    };
  }));
}

// [human modify] template_2 + selected_paths -> template_3: prune or keep only the selected ops.
export function pruneTemplate(template, selectedPaths, mode) {
  const sel = new Set(selectedPaths.map((p) => `${p.layer}:${p.op}`));
  const touched = new Set(selectedPaths.map((p) => p.layer));
  const layers = template.layers.map((layer, l) => {
    const ops = layer.ops.map((o) => {
      const s = sel.has(`${l}:${o.kind}`);
      if (mode === 'keep') return { ...o, enabled: touched.has(l) ? o.enabled && s : o.enabled };
      return { ...o, enabled: o.enabled && !s };
    });
    if (!ops.some((o) => o.enabled)) throw new Error(`layer ${l + 1} would have no enabled op left`);
    return { ops };
  });
  return { ...template, layers };
}
