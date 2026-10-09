import { normaliseModifier, splitModifiers } from "../../shared/prompt.ts";
import type { DbEntry, ScoredModifier } from "../../shared/types.ts";

export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] ** 2; nb += b[i] ** 2; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** tool_1 match (process 3): most similar and most dissimilar popular modifiers by embedding cosine. */
export function matchModifiers(
  selected: string,
  selectedEmbedding: number[],
  modifierEmbeddings: Record<string, number[]>,
  k = 6,
): { similar: ScoredModifier[]; dissimilar: ScoredModifier[] } {
  const sel = normaliseModifier(selected);
  const scored = Object.entries(modifierEmbeddings)
    .filter(([m]) => m !== sel)
    .map(([modifier, v]) => ({ modifier, score: cosine(selectedEmbedding, v) }))
    .sort((a, b) => b.score - a.score);
  return { similar: scored.slice(0, k), dissimilar: scored.slice(-k).reverse() };
}

/** tool_1 match (process 4): gallery entries containing the queried modifiers, best coverage first. */
export function matchEntries(entries: DbEntry[], query: string[], limit = 24): DbEntry[] {
  const q = query.map(normaliseModifier).filter(Boolean);
  if (!q.length) return [];
  return entries
    .map((e) => {
      const mods = splitModifiers(e.prompt);
      const hits = q.filter((m) => mods.some((x) => x === m || x.includes(m))).length;
      return { e, hits };
    })
    .filter((x) => x.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, limit)
    .map((x) => x.e);
}
