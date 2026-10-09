// tool_1 match: deterministic BM25 retrieval of documentation passages for each plan step.
import { CORPUS, type CorpusEntry } from './corpus.js';
import type { Doc } from '../shared/types.js';

const STOP = new Set(
  'a an the and or of to in on for with by is are be as at it this that from use using how what why do does i my me can not no should into chart vega lite vegalite'.split(
    ' ',
  ),
);

export function tokenize(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

interface Indexed {
  entry: CorpusEntry;
  tf: Map<string, number>;
  len: number;
}

const INDEX: Indexed[] = CORPUS.map((entry) => {
  const toks = tokenize(`${entry.title} ${entry.title} ${entry.section} ${entry.text}`);
  const tf = new Map<string, number>();
  for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
  return { entry, tf, len: toks.length };
});
const AVG = INDEX.reduce((s, d) => s + d.len, 0) / INDEX.length;
const DF = new Map<string, number>();
for (const d of INDEX) for (const t of d.tf.keys()) DF.set(t, (DF.get(t) ?? 0) + 1);

function bm25(query: string[], d: Indexed, k1 = 1.2, b = 0.75): number {
  let s = 0;
  for (const q of new Set(query)) {
    const f = d.tf.get(q);
    if (!f) continue;
    const n = DF.get(q) ?? 0;
    const idf = Math.log(1 + (INDEX.length - n + 0.5) / (n + 0.5));
    s += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / AVG));
  }
  return s;
}

export function search(query: string, k = 3): { entry: CorpusEntry; score: number }[] {
  const q = tokenize(query);
  return INDEX.map((d) => ({ entry: d.entry, score: bm25(q, d) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** For each plan step retrieve top-k passages; deduplicate keeping the best score. */
export function matchDocuments(plans: string[], k = 3, max = 8): Doc[] {
  const best = new Map<string, Doc>();
  for (const plan of plans) {
    for (const { entry, score } of search(plan, k)) {
      const prev = best.get(entry.id);
      if (!prev || prev.score < score) {
        best.set(entry.id, { ...entry, score: Math.round(score * 100) / 100, plan });
      }
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, max);
}
