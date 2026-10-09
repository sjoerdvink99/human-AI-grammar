import type { Graph, MatchEmbedding, OverviewPoint } from './types';

function powerIteration(cov: number[][], exclude: number[] | null): number[] {
  const d = cov.length;
  let v = Array.from({ length: d }, (_, i) => 1 / Math.sqrt(d) + (i % 2 ? 0.01 : -0.01));
  for (let it = 0; it < 200; it++) {
    let w = cov.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));
    if (exclude) {
      const dot = w.reduce((s, x, i) => s + x * exclude[i], 0);
      w = w.map((x, i) => x - dot * exclude[i]);
    }
    const norm = Math.hypot(...w) || 1;
    v = w.map((x) => x / norm);
  }
  return v;
}

/** Two principal components of a set of vectors. */
export function pca2(vectors: number[][]): [number, number][] {
  if (vectors.length === 0) return [];
  const d = vectors[0].length;
  const mean = Array.from({ length: d }, (_, j) => vectors.reduce((s, v) => s + v[j], 0) / vectors.length);
  const X = vectors.map((v) => v.map((x, j) => x - mean[j]));
  const cov = Array.from({ length: d }, (_, a) =>
    Array.from({ length: d }, (_, b) => X.reduce((s, r) => s + r[a] * r[b], 0) / Math.max(1, X.length - 1)),
  );
  const pc1 = powerIteration(cov, null);
  const pc2 = powerIteration(cov, pc1);
  return X.map((r) => [r.reduce((s, x, j) => s + x * pc1[j], 0), r.reduce((s, x, j) => s + x * pc2[j], 0)]);
}

/** [tool translate]: match_embeddings -> (database_overview_1: artifact visual) as a 2-D scatter layout. */
export function buildDatabaseOverview(db: Graph[], embeddings: MatchEmbedding[]): OverviewPoint[] {
  const byId = new Map(embeddings.map((e) => [e.graphId, e.vector]));
  const graphs = db.filter((g) => byId.has(g.id));
  const coords = pca2(graphs.map((g) => byId.get(g.id)!));
  return graphs.map((g, i) => ({ graphId: g.id, scene: g.scene, x: coords[i][0], y: coords[i][1] }));
}
