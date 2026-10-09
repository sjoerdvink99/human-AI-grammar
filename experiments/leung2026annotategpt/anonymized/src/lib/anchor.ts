// Process 3: [tool match]  r15* + r4* -> r16*  — anchor model quotes to word records
import type { AIAnnotation, FoundPassage, MarkLabel, Purpose, WordRecord } from '../types';
import { uid } from '../types';
import { lineRects } from './ink';

export const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');

/** Find the word span best matching the quote. Exact token match first, then fuzzy (>= minScore). */
export function locateQuote(quote: string, words: WordRecord[], pageHint = 0, minScore = 0.75): number[] | null {
  const q = quote.split(/\s+/).map(norm).filter(Boolean);
  if (!q.length) return null;
  const W = words.map((w) => norm(w.text));
  const n = q.length;
  let best: { start: number; len: number; score: number } | null = null;
  for (let s = 0; s + n <= W.length; s++) {
    if (W[s] !== q[0] && W[s + n - 1] !== q[n - 1] && W[s + 1] !== q[1]) continue; // cheap prefilter
    let hits = 0;
    for (let k = 0; k < n; k++) if (W[s + k] === q[k]) hits++;
    let score = hits / n;
    if (pageHint && words[s].page === pageHint) score += 0.001; // prefer the stated page on ties
    if (!best || score > best.score) best = { start: s, len: n, score };
    if (hits === n && (!pageHint || words[s].page === pageHint)) break;
  }
  if (!best || best.score < minScore) return null;
  return Array.from({ length: best.len }, (_, k) => best!.start + k);
}

export function anchorPassages(
  passages: FoundPassage[],
  words: WordRecord[],
  purpose: Purpose,
  existing: AIAnnotation[],
  excludeIdx: number[],
): { anns: AIAnnotation[]; unmatched: number } {
  const taken = new Set<number>(excludeIdx);
  for (const a of existing) if (a.purposeId === purpose.id && a.status !== 'rejected') a.wordIdx.forEach((i) => taken.add(i));
  const anns: AIAnnotation[] = [];
  let unmatched = 0;
  for (const p of passages) {
    const idx = locateQuote(p.quote, words, p.page);
    if (!idx) {
      unmatched++;
      continue;
    }
    const overlap = idx.filter((i) => taken.has(i)).length;
    if (overlap > idx.length / 2) continue; // the source mark itself or a duplicate
    idx.forEach((i) => taken.add(i));
    const page = words[idx[0]].page;
    anns.push({
      id: uid('ai'),
      purposeId: purpose.id,
      quote: idx.map((i) => words[i].text).join(' '),
      reason: p.reason,
      page,
      wordIdx: idx,
      rects: lineRects(idx.filter((i) => words[i].page === page), words),
      markType: purpose.markType as MarkLabel,
      status: 'pending',
    });
  }
  return { anns, unmatched };
}
