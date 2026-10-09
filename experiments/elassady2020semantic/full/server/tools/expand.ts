// tool_2: word-embedding service for concept expansion.
import type { ConceptVector, Keyword, SeedConcept } from '../../shared/types.ts';
import { cosine, mean, type Vec } from './linalg.ts';
import type { Embeddings } from './embeddings.ts';

export function centroidOf(words: string[], emb: Embeddings): Vec | null {
  const vs = words.map((w) => emb.get(w)).filter((v): v is Vec => !!v);
  return vs.length ? mean(vs) : null;
}

/**
 * tool_2 expand: seed_concepts_1 + corpus_keywords_1 + word_embeddings_1 → concept_vectors_1.
 * Every corpus keyword is attached to at most one concept: the one whose seed centroid it is most similar to,
 * if the similarity clears `minSim`; each concept keeps at most `perConcept` expansion words.
 */
export function expandConcepts(
  seeds: SeedConcept[],
  keywords: Keyword[],
  emb: Embeddings,
  { perConcept = 22, minSim = 0.3 } = {},
): ConceptVector[] {
  const centroids = seeds.map((s) => centroidOf(s.seeds, emb));
  const seedSet = new Set(seeds.flatMap((s) => s.seeds));
  const candidates: { word: string; concept: number; sim: number }[] = [];
  for (const k of keywords) {
    if (seedSet.has(k.word)) continue;
    const v = emb.get(k.word);
    if (!v) continue;
    let best = -1;
    let bs = -Infinity;
    let second = -Infinity;
    centroids.forEach((c, i) => {
      if (!c) return;
      const s = cosine(v, c);
      if (s > bs) {
        second = bs;
        bs = s;
        best = i;
      } else if (s > second) second = s;
    });
    if (best >= 0 && bs >= minSim && bs - Math.max(second, 0) > 0.02) candidates.push({ word: k.word, concept: best, sim: bs });
  }
  return seeds.map((s, i) => {
    const c = centroids[i];
    const seedWords = s.seeds.map((w) => ({ word: w, sim: c && emb.get(w) ? cosine(emb.get(w)!, c) : 1 }));
    const extra = candidates
      .filter((x) => x.concept === i)
      .sort((a, b) => b.sim - a.sim || a.word.localeCompare(b.word))
      .slice(0, perConcept)
      .map(({ word, sim }) => ({ word, sim }));
    return { name: s.name, seeds: s.seeds, words: [...seedWords, ...extra] };
  });
}
