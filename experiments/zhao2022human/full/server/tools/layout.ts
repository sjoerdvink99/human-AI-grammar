// tool_2 translate: embeddings → t-SNE → non-overlapping grid layout.

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Exact t-SNE (fine for a few thousand points). Returns 2-D coordinates. */
export function tsne(X: number[][], perplexity = 30, iterations = 600, seed = 1): [number, number][] {
  const n = X.length;
  if (n === 0) return [];
  if (n === 1) return [[0, 0]];
  const rand = seeded(seed);
  const D = new Float64Array(n * n);
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      let d = 0;
      for (let k = 0; k < X[i].length; k++) d += (X[i][k] - X[j][k]) ** 2;
      D[i * n + j] = D[j * n + i] = d;
    }
  // conditional probabilities by binary search on beta
  const P = new Float64Array(n * n);
  const target = Math.log(Math.min(perplexity, (n - 1) / 3));
  for (let i = 0; i < n; i++) {
    let beta = 1, lo = -Infinity, hi = Infinity;
    for (let t = 0; t < 50; t++) {
      let sum = 0, H = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const p = Math.exp(-D[i * n + j] * beta);
        P[i * n + j] = p;
        sum += p;
      }
      sum = sum || 1e-12;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const p = P[i * n + j] / sum;
        P[i * n + j] = p;
        if (p > 1e-12) H -= p * Math.log(p);
      }
      if (Math.abs(H - target) < 1e-4) break;
      if (H > target) { lo = beta; beta = hi === Infinity ? beta * 2 : (beta + hi) / 2; }
      else { hi = beta; beta = lo === -Infinity ? beta / 2 : (beta + lo) / 2; }
    }
  }
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const p = Math.max((P[i * n + j] + P[j * n + i]) / (2 * n), 1e-12);
      P[i * n + j] = P[j * n + i] = p;
    }
  const Y = Array.from({ length: n }, () => [(rand() - 0.5) * 1e-2, (rand() - 0.5) * 1e-2]);
  const gains = Array.from({ length: n }, () => [1, 1]);
  const vel = Array.from({ length: n }, () => [0, 0]);
  const Q = new Float64Array(n * n);
  for (let it = 0; it < iterations; it++) {
    const exag = it < 100 ? 4 : 1;
    const mom = it < 250 ? 0.5 : 0.8;
    let qsum = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const q = 1 / (1 + (Y[i][0] - Y[j][0]) ** 2 + (Y[i][1] - Y[j][1]) ** 2);
        Q[i * n + j] = Q[j * n + i] = q;
        qsum += 2 * q;
      }
    for (let i = 0; i < n; i++) {
      let gx = 0, gy = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const q = Q[i * n + j];
        const m = (exag * P[i * n + j] - q / qsum) * q;
        gx += 4 * m * (Y[i][0] - Y[j][0]);
        gy += 4 * m * (Y[i][1] - Y[j][1]);
      }
      const g = [gx, gy];
      for (let d = 0; d < 2; d++) {
        gains[i][d] = Math.sign(g[d]) !== Math.sign(vel[i][d]) ? gains[i][d] + 0.2 : Math.max(0.01, gains[i][d] * 0.8);
        vel[i][d] = mom * vel[i][d] - 200 * gains[i][d] * g[d];
        Y[i][d] += vel[i][d];
      }
    }
  }
  return Y.map((y) => [y[0], y[1]] as [number, number]);
}

/** Snap 2-D points onto a non-overlapping grid: each point takes the nearest free cell. */
export function gridLayout(points: [number, number][]): { cells: { x: number; y: number }[]; cols: number; rows: number } {
  const n = points.length;
  const cols = Math.max(1, Math.ceil(Math.sqrt(n * 1.15 * 1.6))); // landscape-ish grid with ~15% slack
  const rows = Math.max(1, Math.ceil((n * 1.15) / cols));
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const norm = points.map(([x, y]) => [((x - x0) / (x1 - x0 || 1)) * (cols - 1), ((y - y0) / (y1 - y0 || 1)) * (rows - 1)]);
  const taken = new Uint8Array(cols * rows);
  const cells: { x: number; y: number }[] = new Array(n);
  // place points far from the centre first so the outline is preserved
  const order = [...norm.keys()].sort((a, b) => {
    const da = (norm[a][0] - cols / 2) ** 2 + (norm[a][1] - rows / 2) ** 2;
    const db = (norm[b][0] - cols / 2) ** 2 + (norm[b][1] - rows / 2) ** 2;
    return db - da;
  });
  for (const i of order) {
    const [px, py] = norm[i];
    let best = -1, bestD = Infinity;
    for (let c = 0; c < cols * rows; c++) {
      if (taken[c]) continue;
      const d = (c % cols - px) ** 2 + (Math.floor(c / cols) - py) ** 2;
      if (d < bestD) { bestD = d; best = c; }
    }
    taken[best] = 1;
    cells[i] = { x: best % cols, y: Math.floor(best / cols) };
  }
  return { cells, cols, rows };
}
