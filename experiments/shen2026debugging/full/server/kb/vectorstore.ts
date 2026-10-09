// tool_1: embedding-based similarity search over a vector database.
import { readFileSync } from 'node:fs';
import type { Doc } from '../../shared/types.ts';

const DIM = 1024;
const STOP = new Set('the a an and or of to in is it for on with by as be are this that use from at not can if you your my i do does how what when which into than then there their them'.split(' '));

export function tokenize(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((t) => t.length > 1 && !STOP.has(t));
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % DIM;
}

/** Embedding function. Replace with a neural embedder to upgrade retrieval; the store API stays the same. */
export type Embedder = (text: string) => Float32Array;

export function makeTfIdfEmbedder(corpus: string[]): Embedder {
  const df = new Float32Array(DIM);
  for (const text of corpus) for (const b of new Set(tokenize(text).map(hash))) df[b]++;
  const idf = df.map((d) => Math.log((1 + corpus.length) / (1 + d)) + 1);
  return (text) => {
    const v = new Float32Array(DIM);
    const toks = tokenize(text);
    // unigrams + bigrams
    for (let i = 0; i < toks.length; i++) {
      v[hash(toks[i])] += 1;
      if (i + 1 < toks.length) v[hash(toks[i] + '_' + toks[i + 1])] += 0.5;
    }
    let n = 0;
    for (let i = 0; i < DIM; i++) { v[i] = v[i] > 0 ? (1 + Math.log(v[i])) * idf[i] : 0; n += v[i] * v[i]; }
    n = Math.sqrt(n) || 1;
    for (let i = 0; i < DIM; i++) v[i] /= n;
    return v;
  };
}

export class VectorStore {
  private vectors: Float32Array[];
  constructor(public docs: Doc[], private embed: Embedder) {
    this.vectors = docs.map((d) => embed(`${d.title} ${d.title} ${d.text}`));
  }
  search(query: string, k = 5): Doc[] {
    const q = this.embed(query);
    return this.vectors
      .map((v, i) => ({ i, s: v.reduce((acc, x, j) => acc + x * q[j], 0) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, k)
      .map(({ i, s }) => ({ ...this.docs[i], score: Number(s.toFixed(3)) }));
  }
}

let store: VectorStore | null = null;
export function getStore(): VectorStore {
  if (!store) {
    const docs: Doc[] = JSON.parse(readFileSync(new URL('./corpus.json', import.meta.url), 'utf8'));
    store = new VectorStore(docs, makeTfIdfEmbedder(docs.map((d) => `${d.title} ${d.text}`)));
  }
  return store;
}

/** [tool_1 match]: five documents per plan. */
export function retrieve(plans: { title: string; approach: string }[], contextText: string, k = 5): Doc[][] {
  const s = getStore();
  return plans.map((p) => s.search(`${p.title} ${p.approach} ${p.approach} ${contextText}`, k));
}
