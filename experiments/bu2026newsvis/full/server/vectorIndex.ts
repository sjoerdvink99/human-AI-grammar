// tool_1: vector database and semantic search.
// Local TF-IDF vectors with cosine similarity (no embedding model is available offline).
import type { KnowledgeEntry } from '../shared/types.ts';

const STOP = new Set(
  'the a an and or of to in on for by with from at as is are was were be been it its this that than into over per their his her our year quarter company said'.split(
    ' ',
  ),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9%$ ]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map((t) => t.replace(/(ings|ing|ed|es|s)$/, ''));
}

export class VectorIndex {
  private idf = new Map<string, number>();
  private vectors: { entry: KnowledgeEntry; vec: Map<string, number>; norm: number }[] = [];

  constructor(entries: KnowledgeEntry[]) {
    const docs = entries.map((e) => tokenize(`${e.name} ${e.name} ${e.definition} ${e.examples.join(' ')}`));
    const df = new Map<string, number>();
    for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
    for (const [t, n] of df) this.idf.set(t, Math.log((1 + docs.length) / (1 + n)) + 1);
    this.vectors = entries.map((entry, i) => {
      const vec = this.embed(docs[i]);
      return { entry, vec, norm: norm(vec) };
    });
  }

  private embed(tokens: string[]): Map<string, number> {
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    const v = new Map<string, number>();
    for (const [t, n] of tf) v.set(t, n * (this.idf.get(t) ?? 0));
    return v;
  }

  search(text: string, k = 3) {
    const q = this.embed(tokenize(text));
    const qn = norm(q) || 1;
    return this.vectors
      .map(({ entry, vec, norm: n }) => {
        let dot = 0;
        for (const [t, w] of q) dot += w * (vec.get(t) ?? 0);
        return { entry, score: dot / (qn * (n || 1)) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }
}

function norm(v: Map<string, number>) {
  let s = 0;
  for (const w of v.values()) s += w * w;
  return Math.sqrt(s);
}
