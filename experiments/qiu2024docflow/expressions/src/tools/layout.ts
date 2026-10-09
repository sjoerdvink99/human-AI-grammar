import { UMAP } from 'umap-js';
import { mulberry32 } from './vec';

/** tool_4 translate: document_embeddings -> map_layout (2-D UMAP, scaled to [0,1]). */
export function umapLayout(vectors: number[][], nNeighbors: number, minDist: number): [number, number][] {
  const n = vectors.length;
  if (n === 0) return [];
  if (n < 4) return vectors.map((_, i) => [(i + 1) / (n + 1), 0.5]);
  const umap = new UMAP({
    nComponents: 2,
    nNeighbors: Math.max(2, Math.min(nNeighbors, n - 1)),
    minDist,
    random: mulberry32(42),
  });
  // jitter identical vectors very slightly so UMAP does not collapse them
  const rand = mulberry32(7);
  const data = vectors.map((v) => v.map((x) => x + (rand() - 0.5) * 1e-4));
  const emb = umap.fit(data);
  const xs = emb.map((p) => p[0]);
  const ys = emb.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return emb.map(([x, y]) => [(x - x0) / (x1 - x0 || 1), (y - y0) / (y1 - y0 || 1)]);
}
