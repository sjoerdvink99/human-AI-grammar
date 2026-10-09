// P2 tool match: annotated_text_1 + stroke_types_1* + annotation_history_1* -> history_matches_1*
import type { HistoryEntry, StrokeType } from '../types';

const STOP = new Set('the a an and or of to in on for is are was were be by with as at that this it from'.split(' '));

export function tokens(text: string): Set<string> {
  return new Set(
    text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((t) => t.length > 2 && !STOP.has(t)),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Score = stroke-type overlap (how the reader marks) + text similarity (what they mark). */
export function matchHistory(text: string, types: StrokeType[], history: HistoryEntry[], k = 3): HistoryEntry[] {
  const tt = tokens(text);
  const ty = new Set(types);
  return history
    .map((h) => {
      const typeOverlap = h.strokeTypes.filter((t) => ty.has(t)).length / Math.max(1, new Set(h.strokeTypes).size);
      return { h, score: 0.5 * typeOverlap + jaccard(tt, tokens(h.text)) };
    })
    .filter((s) => s.score > 0.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((s) => s.h);
}
