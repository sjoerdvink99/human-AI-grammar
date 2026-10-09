// Deterministic validation applied to generative outputs where they are produced (the `~` steps).
import type { Criterion, Draft, FinalScore, Score } from "./schemas";

/** Give every item a unique id with the given prefix (models sometimes repeat or omit ids). */
export function uniqueIds<T extends { id: string }>(items: T[], prefix: string): T[] {
  const seen = new Set<string>();
  return items.map((it, i) => {
    let id = it.id?.trim() || `${prefix}${i + 1}`;
    while (seen.has(id)) id = `${id}_${i + 1}`;
    seen.add(id);
    return { ...it, id };
  });
}

/** Keep only references that point at existing ids. */
export function keepKnown(refs: string[], known: Set<string>): string[] {
  return [...new Set(refs.filter((r) => known.has(r)))];
}

/** Scores must cover every draft × criterion pair exactly once; returns the missing pairs. */
export function missingPairs(
  scores: Pick<Score, "draft_id" | "criterion_id">[],
  drafts: Pick<Draft, "id">[],
  criteria: Pick<Criterion, "id">[],
): string[] {
  const have = new Set(scores.map((s) => `${s.draft_id}|${s.criterion_id}`));
  const missing: string[] = [];
  for (const d of drafts) for (const c of criteria) if (!have.has(`${d.id}|${c.id}`)) missing.push(`${d.id}|${c.id}`);
  return missing;
}

/** Drop scores about unknown drafts/criteria and duplicates (first wins). */
export function cleanScores<T extends Score | FinalScore>(
  scores: T[],
  draftIds: Set<string>,
  criterionIds: Set<string>,
): T[] {
  const seen = new Set<string>();
  return scores.filter((s) => {
    const k = `${s.draft_id}|${s.criterion_id}`;
    if (!draftIds.has(s.draft_id) || !criterionIds.has(s.criterion_id) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Mean score per draft, for display. */
export function meanByDraft(scores: Pick<Score, "draft_id" | "score">[]): Record<string, number> {
  const acc: Record<string, { s: number; n: number }> = {};
  for (const s of scores) {
    acc[s.draft_id] ??= { s: 0, n: 0 };
    acc[s.draft_id].s += s.score;
    acc[s.draft_id].n += 1;
  }
  return Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, v.s / v.n]));
}
