// tool_2: vector similarity search. A flat (exact) inner-product index over normalized vectors.
import { dot } from './vectorize.js';

export class FlatIndex {
  private ids: string[] = [];
  private vecs: Float32Array[] = [];

  add(id: string, v: Float32Array) {
    this.ids.push(id);
    this.vecs.push(v);
  }

  get size() {
    return this.ids.length;
  }

  /** Exact k-nearest-neighbour search by cosine similarity (vectors are unit length). */
  search(q: Float32Array, k = this.ids.length): { id: string; score: number }[] {
    return this.ids
      .map((id, i) => ({ id, score: dot(q, this.vecs[i]) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }
}
