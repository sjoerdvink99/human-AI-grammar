// tool_1 deterministic steps on the server: similarity computation and database retrieval.
import type { DbEntry } from "../shared/types";

export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Centre 0..1 axis ratings so cosine distance separates styles instead of all being near 1. */
const centre = (v: number[]) => v.map((x) => x - 0.5);

/**
 * tool_1 match (process 3): the three most similar and three most dissimilar popular modifiers to the
 * selected modifier, by cosine distance between model_2 embeddings.
 */
export function matchSimilarDissimilar(
  selected: string,
  selectedEmbedding: number[],
  modifierEmbeddings: Record<string, number[]>,
  k = 3,
) {
  const scored = Object.entries(modifierEmbeddings)
    .filter(([m]) => m.toLowerCase() !== selected.toLowerCase())
    .map(([modifier, e]) => ({ modifier, distance: 1 - cosine(centre(selectedEmbedding), centre(e)) }))
    .sort((a, b) => a.distance - b.distance);
  return {
    similar: scored.slice(0, k),
    dissimilar: scored.slice(-k).reverse(),
  };
}

const wordBoundaryIncludes = (text: string, phrase: string) => {
  const esc = phrase.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}($|[^\\p{L}\\p{N}])`, "u").test(text.toLowerCase());
};

/**
 * tool_1 match (process 4): DiffusionDB entries whose prompts contain the style query modifiers,
 * ranked by how many of them they contain.
 */
export function matchExamples(entries: DbEntry[], query: string[], limit = 6): (DbEntry & { matched: string[] })[] {
  const q = query.map((s) => s.trim()).filter(Boolean);
  if (!q.length) return [];
  return entries
    .map((e) => ({ ...e, matched: q.filter((m) => wordBoundaryIncludes(e.prompt, m)) }))
    .filter((e) => e.matched.length > 0)
    .sort((a, b) => b.matched.length - a.matched.length || a.prompt.length - b.prompt.length || a.id.localeCompare(b.id))
    .slice(0, limit);
}
