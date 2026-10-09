/** tool_2: vector store database (JSON-persisted, cosine similarity). */
import fs from 'node:fs';
import path from 'node:path';

export interface Ranked {
  id: number;
  /** cosine distance (0 = identical) */
  distance: number;
}

export class VectorStore {
  private vectors = new Map<number, number[]>();
  constructor(private file?: string) {
    if (file && fs.existsSync(file)) {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, number[]>;
      for (const [k, v] of Object.entries(raw)) this.vectors.set(Number(k), v);
    }
  }

  /** tool_2 compose: add or replace an embedding. */
  upsert(id: number, vector: number[]) {
    this.vectors.set(id, vector);
    this.persist();
  }

  remove(id: number) {
    this.vectors.delete(id);
    this.persist();
  }

  has(id: number) {
    return this.vectors.has(id);
  }

  get size() {
    return this.vectors.size;
  }

  /** tool_2 match: every stored video ranked by cosine distance to the query. */
  match(query: number[]): Ranked[] {
    return [...this.vectors.entries()]
      .map(([id, v]) => ({ id, distance: 1 - cosine(query, v) }))
      .sort((a, b) => a.distance - b.distance);
  }

  private persist() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(Object.fromEntries(this.vectors)));
  }
}

export function cosine(a: number[], b: number[]) {
  let dot = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
