import { promptKeywords } from "./keywords";

export type Idf = Map<string, number>;

/** Inverse document frequency over a corpus of prompts (one prompt = one document). */
export function buildIdf(prompts: string[]): Idf {
  const df = new Map<string, number>();
  for (const p of prompts) for (const k of new Set(promptKeywords(p))) df.set(k, (df.get(k) ?? 0) + 1);
  const N = prompts.length;
  const idf: Idf = new Map();
  for (const [k, v] of df) idf.set(k, Math.log((N + 1) / (v + 1)) + 1);
  return idf;
}

/**
 * [tool extract] prompts of a group -> candidate_keywords* + keyword_importance*
 * TF = share of the group's prompts containing the keyword; importance = TF * IDF.
 */
export function groupKeywords(
  prompts: string[],
  idf: Idf,
  top = 8,
  weight: (keyword: string) => number = () => 1,
  minCount = prompts.length < 3 ? 1 : 2,
): { keyword: string; importance: number }[] {
  const tf = new Map<string, number>();
  for (const p of prompts) for (const k of new Set(promptKeywords(p))) tf.set(k, (tf.get(k) ?? 0) + 1);
  const maxIdf = Math.max(1, ...idf.values());
  return [...tf.entries()]
    .filter(([, c]) => c >= minCount) // by default a keyword must recur in the group
    .map(([keyword, c]) => ({ keyword, importance: (c / prompts.length) * (idf.get(keyword) ?? maxIdf) * weight(keyword) }))
    .sort((a, b) => b.importance - a.importance || a.keyword.localeCompare(b.keyword))
    .slice(0, top);
}

/**
 * Modifier phrases: short comma-separated chunks (style, lighting, quality terms).
 * Used to favour reusable prompt modifiers over subject nouns when recommending.
 */
export function modifierPhrases(prompts: string[]): Set<string> {
  const out = new Set<string>();
  for (const p of prompts)
    for (const raw of p.toLowerCase().split(/[,;|\n]+/).slice(1)) {
      const words = raw.trim().split(/\s+/);
      if (words.length <= 3) promptKeywords(raw).forEach((k) => out.add(k));
    }
  return out;
}
