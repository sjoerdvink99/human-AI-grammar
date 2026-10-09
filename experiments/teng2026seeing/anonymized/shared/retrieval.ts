import type { KnowledgeRecord, QueryVector, Retrieval } from './types.ts';

const STOP = new Set(
  'a an and are as at be by for from has have if in into is it its of on or that the then this to was were will with you your not no do does can should use using up out off over under when while after before'.split(
    ' ',
  ),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2 && !STOP.has(t))
    .map(stem);
}

/** Minimal suffix stripping so "filters" and "filter" share a dimension. */
function stem(t: string): string {
  if (t.length > 4 && t.endsWith('ies')) return t.slice(0, -3) + 'y';
  if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0, -1);
  return t;
}

function recordText(r: KnowledgeRecord): string {
  return [r.title, r.title, r.text, ...r.steps].join(' ');
}

/** Fixed vocabulary for r9: the highest-weighted TF-IDF terms of r4. */
export function buildVocabulary(records: KnowledgeRecord[], size = 80): string[] {
  const df = new Map<string, number>();
  const tf = new Map<string, number>();
  for (const r of records) {
    const toks = tokenize(recordText(r));
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of new Set(toks)) df.set(t, (df.get(t) ?? 0) + 1);
  }
  const n = Math.max(records.length, 1);
  return [...tf.entries()]
    .map(([t, f]) => [t, f * Math.log(1 + n / (df.get(t) ?? 1))] as const)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, size)
    .map(([t]) => t)
    .sort();
}

/** TF-IDF vector of one record over the vocabulary. */
export function recordVector(r: KnowledgeRecord, vocabulary: string[], records: KnowledgeRecord[]): number[] {
  const toks = tokenize(recordText(r));
  const n = Math.max(records.length, 1);
  return vocabulary.map((term) => {
    const f = toks.filter((t) => t === term).length;
    if (f === 0) return 0;
    const df = records.filter((x) => tokenize(recordText(x)).includes(term)).length;
    return (1 + Math.log(f)) * Math.log(1 + n / Math.max(df, 1));
  });
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

/** [tool_3 match]: r9 queryVector + r4 knowledge* -> r10 retrieved. */
export function matchKnowledge(query: QueryVector, records: KnowledgeRecord[], k = 3, minScore = 0.05): Retrieval {
  const scored = records
    .map((r) => ({ r, score: cosine(query.values, recordVector(r, query.vocabulary, records)) }))
    .sort((a, b) => b.score - a.score);
  const top = scored.filter((s) => s.score >= minScore).slice(0, k);
  return {
    matches: top.map(({ r, score }) => ({ id: r.id, title: r.title, score: Math.round(score * 1000) / 1000 })),
    records: top.map(({ r }) => r),
  };
}
