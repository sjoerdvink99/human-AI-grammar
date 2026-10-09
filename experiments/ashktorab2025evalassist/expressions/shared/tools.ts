// Deterministic [tool ...] steps of the design.
import type {
  ContextVar,
  CriteriaJson,
  DirectCriteria,
  DirectRequest,
  DirectResults,
  EvaluatorId,
  OptionScores,
  PairScores,
  PairwiseCriteria,
  PairwiseRequest,
  PairwiseResults,
} from './types.ts';

// ---------- validation of human-specified inputs ----------

export function validateDirectCriteria(c: DirectCriteria): string[] {
  const errors: string[] = [];
  if (!c.name.trim()) errors.push('Criteria needs a name.');
  if (!c.description.trim()) errors.push('Criteria needs a description (the question the judge answers).');
  const names = c.options.map((o) => o.name.trim());
  if (names.length < 2) errors.push('Criteria needs at least two options.');
  if (names.some((n) => !n)) errors.push('Every option needs a name.');
  if (new Set(names).size !== names.length) errors.push('Option names must be unique.');
  return errors;
}

export function validatePairwiseCriteria(c: PairwiseCriteria): string[] {
  const errors: string[] = [];
  if (!c.name.trim()) errors.push('Criteria needs a name.');
  if (!c.description.trim()) errors.push('Criteria needs a description.');
  return errors;
}

export const cleanContext = (ctx: ContextVar[]): ContextVar[] =>
  ctx.filter((v) => v.name.trim() && v.value.trim()).map((v) => ({ name: v.name.trim(), value: v.value }));

// ---------- direct assessment ----------

/** [tool compose] responses + context + criteria + evaluator -> direct_requests* */
export function composeDirectRequests(
  responses: string[],
  context: ContextVar[],
  criteria: DirectCriteria,
  evaluator: EvaluatorId,
): DirectRequest[] {
  const ctx = cleanContext(context);
  return responses.map((response, responseIndex) => ({
    responseIndex,
    response,
    context: ctx,
    criteria,
    optionOrder: criteria.options.map((o) => o.name),
    evaluator,
  }));
}

/** [tool select] direct_scores -> direct_judgments: the option with the highest score. */
export function selectJudgment(scores: OptionScores, optionOrder: string[]): string {
  let best = optionOrder[0];
  for (const name of optionOrder) if ((scores[name] ?? 0) > (scores[best] ?? 0)) best = name;
  return best;
}

/** [tool modify] direct_requests -> direct_reordered_requests: options presented in reverse order. */
export function reorderDirectRequests(requests: DirectRequest[]): DirectRequest[] {
  return requests.map((r) => ({ ...r, optionOrder: [...r.optionOrder].reverse() }));
}

/** [tool evaluate] -> direct_results: compare judgments with expectations and the reordered run. */
export function evaluateDirect(input: {
  responses: string[];
  expected: (string | null)[];
  judgments: string[];
  reorderedJudgments: string[];
  explanations: string[];
  scores: OptionScores[];
  reorderedScores: OptionScores[];
}): DirectResults {
  const rows = input.responses.map((response, i) => {
    const expected = input.expected[i] ?? null;
    const judgment = input.judgments[i];
    const reorderedJudgment = input.reorderedJudgments[i];
    return {
      responseIndex: i,
      response,
      expected,
      judgment,
      reorderedJudgment,
      positionalBias: judgment !== reorderedJudgment,
      agreement: expected == null ? null : expected === judgment,
      explanation: input.explanations[i] ?? '',
      scores: input.scores[i] ?? {},
      reorderedScores: input.reorderedScores[i] ?? {},
    };
  });
  return { rows, summary: summarize(rows) };
}

function summarize(rows: { agreement: boolean | null; positionalBias?: boolean }[], biasCount?: number) {
  return {
    total: rows.length,
    withExpected: rows.filter((r) => r.agreement !== null).length,
    agreements: rows.filter((r) => r.agreement === true).length,
    positionalBias: biasCount ?? rows.filter((r) => r.positionalBias).length,
  };
}

// ---------- pairwise comparison ----------

export function allPairs(n: number): [number, number][] {
  const pairs: [number, number][] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairs.push([i, j]);
  return pairs;
}

/** [tool compose] -> pairwise_requests*: one request per unordered pair of responses. */
export function composePairwiseRequests(
  responses: string[],
  context: ContextVar[],
  criteria: PairwiseCriteria,
  evaluator: EvaluatorId,
): PairwiseRequest[] {
  const ctx = cleanContext(context);
  return allPairs(responses.length).map(([a, b], pairIndex) => ({
    pairIndex,
    shown: [a, b],
    responseA: responses[a],
    responseB: responses[b],
    context: ctx,
    criteria,
    evaluator,
  }));
}

/** [tool select] pairwise_scores -> winner (original response index). Ties go to A. */
export function selectPairWinner(scores: PairScores, request: PairwiseRequest): number {
  return scores.B > scores.A ? request.shown[1] : request.shown[0];
}

/** [tool modify] pairwise_requests -> pairwise_reversed_requests: A and B swapped. */
export function reversePairwiseRequests(requests: PairwiseRequest[]): PairwiseRequest[] {
  return requests.map((r) => ({
    ...r,
    shown: [r.shown[1], r.shown[0]],
    responseA: r.responseB,
    responseB: r.responseA,
  }));
}

/** Rank responses by win count (1 = best); equal wins share a rank (competition ranking). */
export function ranksFromWins(wins: number[]): number[] {
  return wins.map((w) => 1 + wins.filter((o) => o > w).length);
}

/** [tool evaluate] -> pairwise_results */
export function evaluatePairwise(input: {
  responses: string[];
  expectedRanks: (number | null)[];
  requests: PairwiseRequest[];
  winners: number[];
  reversedWinners: number[];
  explanations: string[];
  scores: PairScores[];
  reversedScores: PairScores[];
}): PairwiseResults {
  const wins = input.responses.map(() => 0);
  input.winners.forEach((w) => (wins[w] += 1));
  const ranks = ranksFromWins(wins);
  const rows = input.responses.map((response, i) => {
    const expectedRank = input.expectedRanks[i] ?? null;
    return {
      responseIndex: i,
      response,
      wins: wins[i],
      rank: ranks[i],
      expectedRank,
      agreement: expectedRank == null ? null : expectedRank === ranks[i],
    };
  });
  const pairs = input.requests.map((r, k) => ({
    pair: r.shown,
    winner: input.winners[k],
    reversedWinner: input.reversedWinners[k],
    positionalBias: input.winners[k] !== input.reversedWinners[k],
    explanation: input.explanations[k] ?? '',
    scores: input.scores[k],
    reversedScores: input.reversedScores[k],
  }));
  return { rows, pairs, summary: summarize(rows, pairs.filter((p) => p.positionalBias).length) };
}

// ---------- bulk: [tool translate] ----------

/** [tool translate] criteria -> criteria_json (canonical, portable form). */
export function translateCriteria(mode: 'direct', c: DirectCriteria): CriteriaJson;
export function translateCriteria(mode: 'pairwise', c: PairwiseCriteria): CriteriaJson;
export function translateCriteria(mode: 'direct' | 'pairwise', c: DirectCriteria | PairwiseCriteria): CriteriaJson {
  if (mode === 'direct') {
    const d = c as DirectCriteria;
    return {
      format: 'system-x-criteria',
      version: 1,
      mode,
      criteria: {
        name: d.name.trim(),
        description: d.description.trim(),
        options: d.options.map((o) => ({ name: o.name.trim(), description: o.description.trim() })),
      },
    };
  }
  return {
    format: 'system-x-criteria',
    version: 1,
    mode,
    criteria: { name: c.name.trim(), description: c.description.trim() },
  };
}

export function parseCriteriaJson(value: unknown): CriteriaJson {
  const v = value as CriteriaJson;
  if (!v || v.format !== 'system-x-criteria' || v.version !== 1) throw new Error('Not a criteria JSON (format/version).');
  if (v.mode === 'direct') {
    const errs = validateDirectCriteria(v.criteria);
    if (errs.length) throw new Error(errs.join(' '));
  } else if (v.mode === 'pairwise') {
    const errs = validatePairwiseCriteria(v.criteria);
    if (errs.length) throw new Error(errs.join(' '));
  } else throw new Error('Unknown criteria mode.');
  return v;
}

// ---------- bulk CSV row interpretation ----------

export type CsvRow = Record<string, string>;

/** Direct bulk rows: `response` column is the response; every other column is a context variable. */
export function directRowToInputs(row: CsvRow): { response: string; context: ContextVar[] } {
  if (!('response' in row)) throw new Error('CSV must have a "response" column.');
  const context = Object.entries(row)
    .filter(([k]) => k !== 'response')
    .map(([name, value]) => ({ name, value: value ?? '' }));
  return { response: row.response ?? '', context };
}

/** Pairwise bulk rows: columns starting with `response` are the responses (≥2); others are context. */
export function pairwiseRowToInputs(row: CsvRow): { responseColumns: string[]; responses: string[]; context: ContextVar[] } {
  const responseColumns = Object.keys(row).filter((k) => k.startsWith('response'));
  if (responseColumns.length < 2) throw new Error('CSV needs at least two columns starting with "response".');
  const context = Object.entries(row)
    .filter(([k]) => !k.startsWith('response'))
    .map(([name, value]) => ({ name, value: value ?? '' }));
  return { responseColumns, responses: responseColumns.map((c) => row[c] ?? ''), context };
}

// ---------- examples: [tool extract] ----------

import type { ExampleCase } from './types.ts';

/** [tool extract] selected_example -> example_criteria + example_responses* */
export function extractExample(ex: ExampleCase) {
  return ex.mode === 'direct'
    ? { mode: 'direct' as const, criteria: structuredClone(ex.criteria), responses: [...ex.responses] }
    : { mode: 'pairwise' as const, criteria: structuredClone(ex.criteria), responses: [...ex.responses] };
}
