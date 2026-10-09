/** tool_4 assign: k-means on 2-D canvas positions, k chosen by silhouette when not given. */
type P = [number, number];

const d2 = (a: P, b: P) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

export function kmeans(points: P[], k: number, iters = 50): number[] {
  const n = points.length;
  if (k <= 1 || n <= 1) return points.map(() => 0);
  // k-means++ style deterministic init: farthest-point
  const centers: P[] = [points[0]];
  while (centers.length < k) {
    let best = 0;
    let bestD = -1;
    points.forEach((p, i) => {
      const dd = Math.min(...centers.map((c) => d2(p, c)));
      if (dd > bestD) {
        bestD = dd;
        best = i;
      }
    });
    centers.push(points[best]);
  }
  let assign = new Array(n).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = points.map((p) => {
      let bi = 0;
      centers.forEach((c, ci) => {
        if (d2(p, c) < d2(p, centers[bi])) bi = ci;
      });
      return bi;
    });
    const changed = next.some((a, i) => a !== assign[i]);
    assign = next;
    for (let c = 0; c < k; c++) {
      const members = points.filter((_, i) => assign[i] === c);
      if (members.length) {
        centers[c] = [
          members.reduce((s, p) => s + p[0], 0) / members.length,
          members.reduce((s, p) => s + p[1], 0) / members.length,
        ];
      }
    }
    if (!changed && it > 0) break;
  }
  return assign;
}

export function silhouette(points: P[], assign: number[]): number {
  const n = points.length;
  const ks = [...new Set(assign)];
  if (ks.length < 2) return -1;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const meanDist = (c: number) => {
      const m = points.filter((_, j) => j !== i && assign[j] === c);
      return m.length ? m.reduce((s, p) => s + Math.sqrt(d2(points[i], p)), 0) / m.length : 0;
    };
    const a = meanDist(assign[i]);
    const b = Math.min(...ks.filter((c) => c !== assign[i]).map(meanDist));
    total += Math.max(a, b) === 0 ? 0 : (b - a) / Math.max(a, b);
  }
  return total / n;
}

export function clusterPositions(points: P[], k?: number): { assign: number[]; k: number } {
  if (points.length < 3) return { assign: points.map(() => 0), k: 1 };
  if (k) return { assign: kmeans(points, Math.min(k, points.length)), k: Math.min(k, points.length) };
  let best = { assign: kmeans(points, 2), k: 2, s: -Infinity };
  for (let kk = 2; kk <= Math.min(8, Math.max(2, Math.floor(points.length / 2))); kk++) {
    const a = kmeans(points, kk);
    const s = silhouette(points, a);
    if (s > best.s) best = { assign: a, k: kk, s };
  }
  return { assign: best.assign, k: best.k };
}
