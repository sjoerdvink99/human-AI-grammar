// tool_1: dimensionality reduction (UMAP). Fit once on the dataset embeddings;
// generated sentences are placed with umap.transform so the existing layout is kept.
import { UMAP } from 'umap-js';

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export class Projection {
  private umap: UMAP | null = null;
  private fallbackBasis: number[][] | null = null;

  fit(embeddings: number[][]): [number, number][] {
    const n = embeddings.length;
    if (n < 6) {
      // too few points for UMAP: use the first two coordinates of a fixed random basis
      const dim = embeddings[0]?.length ?? 2;
      const r = seeded(7);
      this.fallbackBasis = [0, 1].map(() => Array.from({ length: dim }, () => r() - 0.5));
      return this.transform(embeddings);
    }
    this.umap = new UMAP({ nComponents: 2, nNeighbors: Math.min(15, n - 1), minDist: 0.1, random: seeded(42) });
    return this.umap.fit(embeddings) as [number, number][];
  }

  transform(embeddings: number[][]): [number, number][] {
    if (embeddings.length === 0) return [];
    if (this.umap) return this.umap.transform(embeddings) as [number, number][];
    const B = this.fallbackBasis!;
    return embeddings.map((e) => [0, 1].map((k) => e.reduce((s, x, i) => s + x * B[k][i], 0) * 10) as [number, number]);
  }
}
