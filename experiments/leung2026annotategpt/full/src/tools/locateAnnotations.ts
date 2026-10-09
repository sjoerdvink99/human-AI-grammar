// Process 3, [tool match]: suggested_annotations* + document_text + word_positions* -> located_annotations*
// Exact token match first, then fuzzy (token edit distance over sliding windows).
import type { LocatedAnnotation, SuggestedAnnotation, WordPosition } from '../types';

export const FUZZY_THRESHOLD = 0.72;

export const norm = (s: string) =>
  s.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[^\p{L}\p{N}']+/gu, '');

const tokenize = (s: string) => s.split(/\s+/).map(norm).filter(Boolean);

function editDistance(a: string[], b: string[]): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

export interface SpanMatch { start: number; length: number; score: number; exact: boolean }

/** Find a token sequence inside `doc` (positions are indices into doc). */
export function findSpan(doc: string[], query: string[], from = 0, to = doc.length): SpanMatch | null {
  const n = query.length;
  if (!n) return null;
  for (let i = from; i + n <= to; i++) {
    let ok = true;
    for (let k = 0; k < n && ok; k++) ok = doc[i + k] === query[k];
    if (ok) return { start: i, length: n, score: 1, exact: true };
  }
  let best: SpanMatch | null = null;
  const slack = Math.max(1, Math.round(n * 0.2));
  for (let len = Math.max(1, n - slack); len <= n + slack; len++) {
    for (let i = from; i + len <= to; i++) {
      const score = 1 - editDistance(doc.slice(i, i + len), query) / Math.max(len, n);
      if (!best || score > best.score) best = { start: i, length: len, score, exact: false };
    }
  }
  return best && best.score >= FUZZY_THRESHOLD ? best : null;
}

export interface LocateResult {
  located: LocatedAnnotation[];
  notFound: SuggestedAnnotation[];
}

export function locateAnnotations(
  suggestions: SuggestedAnnotation[],
  words: WordPosition[],
  context: { purpose: string; sourceClusterId: string; excludeWordIndices: number[]; idPrefix: string },
): LocateResult {
  const docTokens = words.map((w) => norm(w.text));
  const excluded = new Set(context.excludeWordIndices);
  const located: LocatedAnnotation[] = [];
  const notFound: SuggestedAnnotation[] = [];

  suggestions.forEach((s, i) => {
    const span = findSpan(docTokens, tokenize(s.sentence));
    if (!span) { notFound.push(s); return; }
    const sentenceIdx = Array.from({ length: span.length }, (_, k) => span.start + k);
    // The reviewer's own annotated passage already carries this feedback.
    if (excluded.size && sentenceIdx.some((k) => excluded.has(k))) return;
    // Two suggestions for the same sentence: keep the first.
    if (located.some((l) => l.sentenceWordIndices[0] === sentenceIdx[0] && !s.target_words)) return;

    let highlightIdx = sentenceIdx;
    if (s.target_words) {
      const t = findSpan(docTokens, tokenize(s.target_words), span.start, span.start + span.length);
      if (t) highlightIdx = Array.from({ length: t.length }, (_, k) => t.start + k);
    }
    located.push({
      id: `${context.idPrefix}_${i}`,
      sentence: s.sentence,
      targetWords: s.target_words,
      feedback: s.feedback,
      sentenceWordIndices: sentenceIdx,
      highlightWordIndices: highlightIdx,
      page: words[highlightIdx[0]].page,
      match: span.exact ? 'exact' : 'fuzzy',
      matchScore: span.score,
      purpose: context.purpose,
      sourceClusterId: context.sourceClusterId,
      replies: [],
    });
  });
  return { located, notFound };
}
