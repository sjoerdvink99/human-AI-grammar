// tool_4 (weighting part): derive keyword weights from the concept hierarchy to steer topic modeling.
import type { ConceptNode, WeightedKeyword } from '../../shared/types.ts';
import { rootOf, wordOwner } from './concepts.ts';
import type { Embeddings } from './embeddings.ts';
import { centroidOf } from './expand.ts';
import { cosine } from './linalg.ts';

/**
 * tool_4 modify: concept_hierarchy + descriptor scores → weighted_keywords.
 * Concept words get high weights (descriptiveness × fit to their concept); unassigned keywords are down-weighted,
 * which is how concept refinements steer the topic model. conceptId is the word's top-level concept.
 */
export function weightKeywords(
  nodes: ConceptNode[],
  words: string[],
  scores: Record<string, number>,
  emb: Embeddings,
): WeightedKeyword[] {
  const owner = wordOwner(nodes);
  const cents = new Map(nodes.map((n) => [n.id, centroidOf(n.words, emb)]));
  return words
    .map((word) => {
      const s = scores[word] ?? 0;
      const o = owner.get(word);
      if (!o) return { word, weight: round(0.15 * s), conceptId: null };
      const v = emb.get(word);
      const c = cents.get(o.id);
      const fit = v && c ? Math.max(0, cosine(v, c)) : 0.5;
      return { word, weight: round(0.35 + 0.65 * (0.5 * s + 0.5 * fit)), conceptId: rootOf(nodes, o.id)?.id ?? o.id };
    })
    .sort((a, b) => b.weight - a.weight || a.word.localeCompare(b.word));
}

const round = (x: number) => Math.round(x * 1000) / 1000;
