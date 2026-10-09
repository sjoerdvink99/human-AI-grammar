// Process 3 (visualize search space) and process 4 (steer search through spatial selection).
import { randomMask, maskToArch, OPS } from './template.js';
import { newCandidate } from './evolution.js';

// [tool match]: graph edit distance between two architectures of the same template.
// Nodes correspond by position, so the edit distance is the number of edge edits:
// an op substitution costs 1, inserting/deleting an edge (op <-> zero) costs 1.
export function graphEditDistance(a, b) {
  const ma = new Map(a.cells.flat().map((e) => [e.key, e.op]));
  const mb = new Map(b.cells.flat().map((e) => [e.key, e.op]));
  let d = 0;
  for (const k of new Set([...ma.keys(), ...mb.keys()])) {
    const x = ma.get(k) ?? 'zero', y = mb.get(k) ?? 'zero';
    if (x !== y) d++;
  }
  return d;
}

export function distanceMatrix(archs) {
  const n = archs.length;
  const D = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    D[i][j] = D[j][i] = graphEditDistance(archs[i], archs[j]);
  }
  return D;
}

// [tool translate]: exact t-SNE on a precomputed distance matrix -> 2D positions in [0,1].
export function tsne(D, rng, { perplexity = 20, iterations = 400 } = {}) {
  const n = D.length;
  if (n === 0) return [];
  if (n < 4) return D.map((_, i) => [0.5 + 0.3 * Math.cos(i * 2), 0.5 + 0.3 * Math.sin(i * 2)]);
  const perp = Math.min(perplexity, (n - 1) / 3);
  const P = Array.from({ length: n }, () => new Float64Array(n));
  const target = Math.log(perp);
  for (let i = 0; i < n; i++) {
    let beta = 1, lo = -Infinity, hi = Infinity;
    for (let it = 0; it < 50; it++) {
      let sum = 0, H = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) { P[i][j] = 0; continue; }
        const d2 = D[i][j] * D[i][j];
        P[i][j] = Math.exp(-d2 * beta);
        sum += P[i][j];
      }
      sum = sum || 1e-12;
      for (let j = 0; j < n; j++) {
        P[i][j] /= sum;
        if (P[i][j] > 1e-12) H -= P[i][j] * Math.log(P[i][j]);
      }
      if (Math.abs(H - target) < 1e-4) break;
      if (H > target) { lo = beta; beta = hi === Infinity ? beta * 2 : (beta + hi) / 2; }
      else { hi = beta; beta = lo === -Infinity ? beta / 2 : (beta + lo) / 2; }
    }
  }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const v = Math.max((P[i][j] + P[j][i]) / (2 * n), 1e-12);
    P[i][j] = P[j][i] = v;
  }
  const Y = Array.from({ length: n }, () => [rng.normal() * 1e-2, rng.normal() * 1e-2]);
  const gains = Array.from({ length: n }, () => [1, 1]);
  const vel = Array.from({ length: n }, () => [0, 0]);
  const Q = Array.from({ length: n }, () => new Float64Array(n));
  const eta = 100;
  for (let it = 0; it < iterations; it++) {
    const exag = it < 100 ? 4 : 1;
    const mom = it < 100 ? 0.5 : 0.8;
    let qsum = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = Y[i][0] - Y[j][0], dy = Y[i][1] - Y[j][1];
      const q = 1 / (1 + dx * dx + dy * dy);
      Q[i][j] = Q[j][i] = q;
      qsum += 2 * q;
    }
    // Compute every gradient from the same positions before moving any point.
    const G = Y.map((yi, i) => {
      let gx = 0, gy = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const q = Q[i][j];
        const m = (exag * P[i][j] - q / qsum) * q;
        gx += 4 * m * (yi[0] - Y[j][0]);
        gy += 4 * m * (yi[1] - Y[j][1]);
      }
      return [gx, gy];
    });
    for (let i = 0; i < n; i++) {
      const g = G[i];
      for (let d = 0; d < 2; d++) {
        gains[i][d] = Math.sign(g[d]) === Math.sign(vel[i][d]) ? gains[i][d] * 0.8 : gains[i][d] + 0.2;
        gains[i][d] = Math.max(gains[i][d], 0.01);
        vel[i][d] = mom * vel[i][d] - eta * gains[i][d] * g[d];
        Y[i][d] += vel[i][d];
      }
    }
  }
  const xs = Y.map((p) => p[0]), ys = Y.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return Y.map(([x, y]) => [(x - x0) / (x1 - x0 || 1), (y - y0) / (y1 - y0 || 1)]);
}

// Process 3: [tool generate] sampled_architectures_1, [tool match] distance_matrix_1,
// [tool translate] search_positions_1, [tool compose] search_view_1 (points + accuracy colors).
export function computeOverview(template, search, rng, { samples = 150, maxEvaluated = 200 } = {}) {
  const evaluated = [...search.archive.values()]
    .sort((a, b) => b.generation - a.generation || b.acc - a.acc)
    .slice(0, maxEvaluated);
  const seen = new Set();
  const sampled = [];
  for (const e of evaluated) if (!seen.has(e.sig)) { seen.add(e.sig); sampled.push({ ...e, evaluated: true }); }
  for (let i = 0; i < samples * 3 && sampled.length < evaluated.length + samples; i++) {
    const arch = maskToArch(template, randomMask(template, rng));
    if (seen.has(arch.sig)) continue;
    seen.add(arch.sig);
    sampled.push({ id: `s${i}`, sig: arch.sig, cells: arch.cells, acc: null, evaluated: false });
  }
  const D = distanceMatrix(sampled);
  const pos = tsne(D, rng);
  const inPop = new Set(search.population.map((a) => a.sig));
  return {
    templateVersion: template.version,
    generation: search.generation,
    points: sampled.map((s, i) => ({
      id: s.id, sig: s.sig, cells: s.cells, acc: s.acc, evaluated: s.evaluated,
      inPopulation: inPop.has(s.sig), x: pos[i][0], y: pos[i][1],
    })),
  };
}

// Process 4: [tool select] region_candidates_1, [tool generate] candidate_masks_2,
// [tool translate] focused_candidates_1. The region also restricts later sampling/mutation.
export function steerToRegion(overview, region, template, search, rng, count = 10) {
  const { x0, x1, y0, y1 } = region;
  const regionCandidates = overview.points.filter((p) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1);
  if (regionCandidates.length === 0) throw new Error('No architectures in the selected region');
  const restrict = {};
  for (const p of regionCandidates) for (const e of p.cells.flat()) {
    (restrict[e.key] ||= new Set()).add(e.op);
  }
  for (const k of Object.keys(restrict)) restrict[k] = OPS.filter((o) => restrict[k].has(o));
  search.restrict = restrict;
  const masks = Array.from({ length: count }, () => randomMask(template, rng, restrict));
  const focused = masks.map((m) => newCandidate(template, m, 'region'));
  search.injected = focused;
  return { regionCandidates: regionCandidates.map((p) => p.id), restrict, focused };
}
