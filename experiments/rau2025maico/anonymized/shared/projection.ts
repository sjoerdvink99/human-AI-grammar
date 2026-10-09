// P2 [tool translate] r5 -> r6: classical MDS of (1 - similarity) into 2D positions.
import type { MatchTable, Point } from './types.ts';
import { simMatrix } from './similarity.ts';

export function project(ids: string[], table: MatchTable): Point[] {
  const n = ids.length;
  if (n === 0) return [];
  if (n === 1) return [{ id: ids[0], x: 0, y: 0 }];
  const S = simMatrix(ids, table);
  // squared distances, double centring
  const D2 = S.map((row) => row.map((s) => (1 - s) ** 2));
  const rowMean = D2.map((r) => r.reduce((a, b) => a + b, 0) / n);
  const total = rowMean.reduce((a, b) => a + b, 0) / n;
  const B = D2.map((r, i) => r.map((d, j) => -0.5 * (d - rowMean[i] - rowMean[j] + total)));
  const vecs: number[][] = [];
  const vals: number[] = [];
  for (let k = 0; k < 2; k++) {
    let v = ids.map((_, i) => Math.sin(i * 1.7 + k * 2.3 + 1));
    let lambda = 0;
    for (let it = 0; it < 200; it++) {
      const w = B.map((r) => r.reduce((a, b, j) => a + b * v[j], 0));
      // deflate already-found components
      vecs.forEach((u, c) => {
        const dot = u.reduce((a, b, j) => a + b * v[j], 0);
        for (let j = 0; j < n; j++) w[j] -= vals[c] * dot * u[j];
      });
      const norm = Math.hypot(...w) || 1;
      lambda = norm;
      v = w.map((x) => x / norm);
    }
    vecs.push(v);
    vals.push(lambda);
  }
  return ids.map((id, i) => ({ id, x: vecs[0][i] * Math.sqrt(vals[0]), y: vecs[1][i] * Math.sqrt(vals[1]) }));
}
