// [tool evaluate] and [tool rank] — deterministic, shared by P1 (server) and P2 (client).
import type { InsightScores, InsightText, R10RankSpec } from "./types";
import { DEFAULT_RANK_SPEC } from "./types";

const words = (t: string) => t.toLowerCase().match(/[a-z0-9%.]+/g) ?? [];

function syllables(word: string): number {
  const w = word.replace(/[^a-z]/g, "");
  if (!w) return 1;
  const m = w.replace(/e$/, "").match(/[aeiouy]+/g);
  return Math.max(1, m ? m.length : 1);
}

/** Conciseness: 1 near 12–30 words, decays outside. */
export function conciseness(text: string): number {
  const n = words(text).length;
  if (n === 0) return 0;
  if (n >= 12 && n <= 30) return 1;
  if (n < 12) return n / 12;
  return Math.max(0, 1 - (n - 30) / 40);
}

/** Readability: Flesch reading ease mapped to 0..1. */
export function readability(text: string): number {
  const ws = words(text).filter((w) => /[a-z]/.test(w));
  if (ws.length === 0) return 0;
  const sentences = Math.max(1, (text.match(/[.!?]+(\s|$)/g) ?? []).length);
  const syl = ws.reduce((s, w) => s + syllables(w), 0);
  const fre = 206.835 - 1.015 * (ws.length / sentences) - 84.6 * (syl / ws.length);
  return Math.min(1, Math.max(0, fre / 100));
}

/** Specificity: concrete numbers and comparisons. */
export function specificity(text: string): number {
  const nums = (text.match(/\d+(\.\d+)?%?/g) ?? []).length;
  const comparisons = (text.match(/\b(more|less|higher|lower|than|times|twice|half|vs\.?|versus|most|least)\b/gi) ?? []).length;
  return Math.min(1, nums * 0.25 + comparisons * 0.15);
}

const jaccard = (a: Set<string>, b: Set<string>) => {
  if (a.size === 0 && b.size === 0) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
};

/** Novelty: 1 − max word-overlap with any other insight in the set. */
export function novelty(text: string, others: string[]): number {
  const a = new Set(words(text).filter((w) => w.length > 3));
  let max = 0;
  for (const o of others) max = Math.max(max, jaccard(a, new Set(words(o).filter((w) => w.length > 3))));
  return 1 - max;
}

export function evaluateInsights(items: InsightText[], spec: R10RankSpec = DEFAULT_RANK_SPEC): InsightScores[] {
  const kw = spec.keyword.trim().toLowerCase();
  const w = spec.weights;
  const wsum = w.conciseness + w.readability + w.specificity + w.novelty || 1;
  return items.map((it) => {
    const others = items.filter((o) => o.id !== it.id).map((o) => o.text);
    const s = {
      id: it.id,
      conciseness: conciseness(it.text),
      readability: readability(it.text),
      specificity: specificity(it.text),
      novelty: novelty(it.text, others),
      keyword: kw ? (it.text.toLowerCase().includes(kw) ? 1 : 0) : 1,
      total: 0,
    };
    const base = (w.conciseness * s.conciseness + w.readability * s.readability + w.specificity * s.specificity + w.novelty * s.novelty) / wsum;
    // A requested keyword acts as a strong preference: missing it halves the score.
    s.total = base * (kw ? 0.5 + 0.5 * s.keyword : 1);
    return s;
  });
}

export function rankInsights(items: InsightText[], scores: InsightScores[]): InsightText[] {
  const by = new Map(scores.map((s) => [s.id, s.total]));
  return [...items].sort((a, b) => (by.get(b.id) ?? 0) - (by.get(a.id) ?? 0));
}
