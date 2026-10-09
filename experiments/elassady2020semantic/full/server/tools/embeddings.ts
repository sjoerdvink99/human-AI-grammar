// word_embeddings_1: pretrained word vectors.
// If EMBEDDINGS_PATH points to a GloVe/word2vec text file, those vectors are loaded.
// Otherwise vectors are trained on the corpus itself (PPMI co-occurrence + truncated SVD), since no
// network access or external service is assumed.
import fs from 'node:fs';
import { randomizedSymmetricEigen, normalize, type Vec } from './linalg.ts';
import type { TextIndex } from './text.ts';

export type Embeddings = Map<string, Vec>;

export function loadTextEmbeddings(path: string, vocabulary: Set<string>): Embeddings {
  const out: Embeddings = new Map();
  const lines = fs.readFileSync(path, 'utf8').split('\n');
  for (const line of lines) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 10) continue;
    const w = parts[0].toLowerCase();
    if (!vocabulary.has(w) || out.has(w)) continue;
    out.set(w, normalize(Float64Array.from(parts.slice(1).map(Number))));
  }
  return out;
}

export function trainCorpusEmbeddings(index: TextIndex, dim = 48, window = 5, maxVocab = 2000): Embeddings {
  // vocabulary: words occurring at least twice, most frequent first
  const freq = new Map<string, number>();
  for (const toks of index.docTokens.values()) for (const t of toks) freq.set(t, (freq.get(t) ?? 0) + 1);
  const vocab = [...freq.entries()]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, maxVocab)
    .map(([w]) => w);
  const id = new Map(vocab.map((w, i) => [w, i]));
  const n = vocab.length;
  const C: Float64Array[] = Array.from({ length: n }, () => new Float64Array(n));
  for (const toks of index.docTokens.values()) {
    const ids = toks.map((t) => id.get(t));
    for (let i = 0; i < ids.length; i++) {
      const a = ids[i];
      if (a === undefined) continue;
      for (let j = i + 1; j <= Math.min(ids.length - 1, i + window); j++) {
        const b = ids[j];
        if (b === undefined || a === b) continue;
        const w = 1 / (j - i);
        C[a][b] += w;
        C[b][a] += w;
      }
    }
    // document-level co-occurrence (topical similarity), lightly weighted
    const uniq = [...new Set(ids.filter((x): x is number => x !== undefined))];
    const dw = 0.5 / Math.max(1, Math.sqrt(uniq.length));
    for (let i = 0; i < uniq.length; i++)
      for (let j = i + 1; j < uniq.length; j++) {
        C[uniq[i]][uniq[j]] += dw;
        C[uniq[j]][uniq[i]] += dw;
      }
  }
  // PPMI with context-distribution smoothing (alpha = 0.75)
  const row = C.map((r) => r.reduce((s, x) => s + x, 0));
  const total = row.reduce((s, x) => s + x, 0) || 1;
  const ctx = row.map((r) => Math.pow(r, 0.75));
  const ctxTotal = ctx.reduce((s, x) => s + x, 0) || 1;
  const M: Float64Array[] = C.map((r, i) => {
    const out = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      if (r[j] <= 0) continue;
      const pmi = Math.log((r[j] / total) / ((row[i] / total) * (ctx[j] / ctxTotal)));
      out[j] = Math.max(0, pmi);
    }
    return out;
  });
  const k = Math.min(dim, Math.max(2, n - 1));
  const { values, vectors } = randomizedSymmetricEigen(M, k);
  const emb: Embeddings = new Map();
  for (let i = 0; i < n; i++) {
    const v = new Float64Array(values.length);
    for (let c = 0; c < values.length; c++) v[c] = vectors[c][i] * Math.sqrt(Math.abs(values[c]));
    emb.set(vocab[i], normalize(v));
  }
  return emb;
}

export function buildEmbeddings(index: TextIndex): { embeddings: Embeddings; source: string } {
  const path = process.env.EMBEDDINGS_PATH;
  if (path && fs.existsSync(path)) {
    const vocab = new Set<string>();
    for (const toks of index.docTokens.values()) for (const t of toks) vocab.add(t);
    const e = loadTextEmbeddings(path, vocab);
    if (e.size > 50) return { embeddings: e, source: `pretrained:${path}` };
  }
  return { embeddings: trainCorpusEmbeddings(index), source: 'corpus-trained PPMI-SVD' };
}

export function serializeEmbeddings(e: Embeddings): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const [w, v] of e) out[w] = Array.from(v, (x) => Math.round(x * 1e5) / 1e5);
  return out;
}

export function deserializeEmbeddings(o: Record<string, number[]>): Embeddings {
  return new Map(Object.entries(o).map(([w, v]) => [w, Float64Array.from(v)]));
}
