// tool_1 translate: embeddings -> 2-D positions.
// fit() lays out the dataset with UMAP; transform() places new embeddings into the same
// map by similarity-weighted averaging of their nearest dataset neighbours' positions,
// so the base map never moves when outputs are added (processes 8–10).
import { UMAP } from 'umap-js';
import { rng, topK } from './vec.ts';

export type Pos = [number, number];

export class Projector {
  private embeddings: number[][] = [];
  positions: Pos[] = [];

  fit(embeddings: number[][]): Pos[] {
    this.embeddings = embeddings;
    const n = embeddings.length;
    if (n < 4) {
      this.positions = embeddings.map((_, i) => [Math.cos(i), Math.sin(i)] as Pos);
      return this.positions;
    }
    const umap = new UMAP({
      nComponents: 2,
      nNeighbors: Math.max(2, Math.min(15, n - 1)),
      minDist: 0.1,
      random: rng(7),
      distanceFn: (a: number[], b: number[]) => {
        let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i];
        return 1 - s; // cosine distance for unit vectors
      },
    });
    const raw = umap.fit(embeddings) as number[][];
    // normalise to [-1, 1]
    const xs = raw.map((p) => p[0]), ys = raw.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    this.positions = raw.map(([x, y]) => [((x - x0) / (x1 - x0 || 1)) * 2 - 1, ((y - y0) / (y1 - y0 || 1)) * 2 - 1]);
    return this.positions;
  }

  transform(newEmbeddings: number[][], k = 5): Pos[] {
    return newEmbeddings.map((q) => {
      const nn = topK(q, this.embeddings, k);
      const w = nn.map((n) => Math.exp(n.score * 10));
      const W = w.reduce((a, b) => a + b, 0);
      let x = 0, y = 0;
      nn.forEach((n, i) => { x += (w[i] / W) * this.positions[n.index][0]; y += (w[i] / W) * this.positions[n.index][1]; });
      return [x, y] as Pos;
    });
  }
}
