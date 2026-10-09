// P3 tool match: suggested_annotations_1* + document_text_1 + word_positions_1* -> located_annotations_1*
import type { LocatedAnnotation, Rect, SuggestedAnnotation, Word } from '../types';

export const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Find the word range in the document that best matches the quote. Exact first, then fuzzy. */
export function findQuote(quote: string, words: Word[]): { start: number; end: number; score: number } | null {
  const q = quote.split(/\s+/).map(norm).filter(Boolean);
  if (!q.length) return null;
  const dw = words.map((w) => norm(w.text));
  // exact sequence
  outer: for (let s = 0; s + q.length <= dw.length; s++) {
    for (let k = 0; k < q.length; k++) if (dw[s + k] !== q[k]) continue outer;
    return { start: s, end: s + q.length - 1, score: 1 };
  }
  // fuzzy: sliding window of the same length, fraction of quote tokens present in order-insensitive bag
  const need = new Map<string, number>();
  q.forEach((t) => need.set(t, (need.get(t) ?? 0) + 1));
  let best = { start: -1, end: -1, score: 0 };
  for (let s = 0; s + q.length <= dw.length; s++) {
    const bag = new Map(need);
    let hit = 0;
    for (let k = 0; k < q.length; k++) {
      const c = bag.get(dw[s + k]);
      if (c) { hit++; bag.set(dw[s + k], c - 1); }
    }
    const score = hit / q.length;
    if (score > best.score) best = { start: s, end: s + q.length - 1, score };
  }
  return best.score >= 0.7 ? best : null;
}

/** One rect per line segment covered by the word range. */
export function rectsForRange(words: Word[], start: number, end: number): (Rect & { page: number })[] {
  const out: (Rect & { page: number })[] = [];
  let cur: (Rect & { page: number; line: number }) | null = null;
  for (let i = start; i <= end; i++) {
    const w = words[i];
    if (cur && cur.line === w.line && cur.page === w.page) {
      const right = w.x + w.w;
      cur.y = Math.min(cur.y, w.y);
      cur.h = Math.max(cur.h, w.h);
      cur.w = right - cur.x;
    } else {
      if (cur) out.push(cur);
      cur = { x: w.x, y: w.y, w: w.w, h: w.h, page: w.page, line: w.line };
    }
  }
  if (cur) out.push(cur);
  return out.map(({ x, y, w, h, page }) => ({ x, y, w, h, page }));
}

export function locateSuggestions(
  suggestions: SuggestedAnnotation[],
  words: Word[],
  purposeId: string,
  newId: () => string,
): { located: LocatedAnnotation[]; unmatched: SuggestedAnnotation[] } {
  const located: LocatedAnnotation[] = [];
  const unmatched: SuggestedAnnotation[] = [];
  const used: [number, number][] = [];
  for (const s of suggestions) {
    const m = findQuote(s.quote, words);
    if (!m || used.some(([a, b]) => m.start <= b && m.end >= a)) {
      unmatched.push(s);
      continue;
    }
    used.push([m.start, m.end]);
    const rects = rectsForRange(words, m.start, m.end);
    located.push({
      id: newId(),
      purposeId,
      quote: words.slice(m.start, m.end + 1).map((w) => w.text).join(' '),
      explanation: s.explanation,
      wordStart: m.start,
      wordEnd: m.end,
      page: words[m.start].page,
      rects,
      thread: [{ author: 'ai', text: s.explanation, at: new Date().toISOString() }],
    });
  }
  located.sort((a, b) => a.wordStart - b.wordStart);
  return { located, unmatched };
}
