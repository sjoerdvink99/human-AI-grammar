// Process 2 — Pairwise comparison and criteria refinement.
import { callModel, parseJsonObject, withRetry } from './model.js';
import { JUDGE_SYSTEM, pairAssessmentPrompt, extractExplanationPrompt, pairScorePrompt } from './prompts.js';
import { pool, normalizeScores, CONCURRENCY } from './util.js';

export const MAX_PAIRWISE_RESPONSES = 8;

export function validatePairwiseSetup({ responses, criteria, evaluator, expectedRanks }) {
  const filled = (responses || []).filter((r) => String(r).trim());
  if (filled.length < 2) throw new Error('Add at least two responses to compare.');
  if (filled.length > MAX_PAIRWISE_RESPONSES) throw new Error(`At most ${MAX_PAIRWISE_RESPONSES} responses (pair count grows quadratically).`);
  if (!criteria || !String(criteria.name || '').trim()) throw new Error('The criterion needs a name.');
  if (!String(criteria.description || '').trim()) throw new Error('The criterion needs a description.');
  if (expectedRanks) for (const r of expectedRanks) if (r != null && r !== '' && !(Number.isInteger(Number(r)) && Number(r) >= 1)) throw new Error('Expected ranks must be positive integers.');
  if (!evaluator) throw new Error('Select an evaluator.');
}

/** [tool compose]: responses + context + criteria -> pairwise_requests* (every unordered pair) */
export function composePairRequests({ responses, context, criteria }) {
  const crit = { name: criteria.name.trim(), description: criteria.description.trim() };
  const items = responses.map((text, index) => ({ index, text: String(text) })).filter((r) => r.text.trim());
  const reqs = [];
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++)
      reqs.push({ pairIndex: reqs.length, criteria: crit, context: context || {}, a: items[i], b: items[j] });
  return reqs;
}

/** [tool modify]: pairwise_requests -> pairwise_reversed_requests (A and B swapped) */
export function swapPairs(requests) {
  return requests.map((r) => ({ ...r, a: r.b, b: r.a }));
}

/** [tool select]: preference strengths -> winning response index (tie -> lower index, deterministic) */
export function selectWinner(req, scores) {
  if (scores.A === scores.B) return Math.min(req.a.index, req.b.index);
  return scores.A > scores.B ? req.a.index : req.b.index;
}

async function scorePair(req, assessment, model) {
  return withRetry(async () =>
    normalizeScores(parseJsonObject(await callModel({ system: JUDGE_SYSTEM, prompt: pairScorePrompt(req, assessment), model })), ['A', 'B'])
  );
}

/** [tool evaluate]: winners + reversed winners + expected ranks -> pairwise_results (table) */
export function buildPairwiseResults({ requests, explanations, scores, winners, reversedScores, reversedWinners, expectedRanks, assessments, reversedAssessments }) {
  const pairs = requests.map((r, k) => ({
    pair_index: k,
    a_index: r.a.index,
    b_index: r.b.index,
    winner: winners[k],
    explanation: explanations[k],
    strength_a: scores[k].A,
    strength_b: scores[k].B,
    reversed_winner: reversedWinners[k],
    // reversed request has a/b swapped, so its "A" is the original b
    reversed_strength_a: reversedScores[k].B,
    reversed_strength_b: reversedScores[k].A,
    order_sensitive: winners[k] !== reversedWinners[k],
    assessment: assessments?.[k],
    reversed_assessment: reversedAssessments?.[k],
  }));
  const indices = [...new Set(requests.flatMap((r) => [r.a.index, r.b.index]))].sort((x, y) => x - y);
  const stats = indices.map((idx) => {
    const mine = pairs.filter((p) => p.a_index === idx || p.b_index === idx);
    const wins = mine.filter((p) => p.winner === idx).length;
    return {
      response_index: idx,
      response: (requests.find((r) => r.a.index === idx)?.a || requests.find((r) => r.b.index === idx).b).text,
      wins,
      comparisons: mine.length,
      win_rate: mine.length ? wins / mine.length : 0,
      order_sensitive_pairs: mine.filter((p) => p.order_sensitive).length,
    };
  });
  // Standard competition ranking by win rate (1 = best).
  for (const s of stats) s.rank = 1 + stats.filter((o) => o.win_rate > s.win_rate).length;
  const exp = (i) => { const v = expectedRanks?.[i]; return v == null || v === '' ? null : Number(v); };
  for (const s of stats) {
    s.expected_rank = exp(s.response_index);
    s.rank_agreement = s.expected_rank == null ? null : s.expected_rank === s.rank;
  }
  // Pair-level agreement with the expected ranking (only pairs where both have distinct expected ranks).
  const judged = pairs.filter((p) => exp(p.a_index) != null && exp(p.b_index) != null && exp(p.a_index) !== exp(p.b_index));
  const agreeing = judged.filter((p) => p.winner === (exp(p.a_index) < exp(p.b_index) ? p.a_index : p.b_index));
  return {
    rows: stats.sort((x, y) => x.rank - y.rank || x.response_index - y.response_index),
    pairs,
    summary: {
      n: stats.length,
      pairs: pairs.length,
      order_sensitive_count: pairs.filter((p) => p.order_sensitive).length,
      pair_agreement_rate: judged.length ? agreeing.length / judged.length : null,
      labelled_pairs: judged.length,
    },
  };
}

export async function runPairwise(setup, onProgress = () => {}) {
  validatePairwiseSetup(setup);
  const model = setup.evaluator;
  const requests = composePairRequests(setup);
  const n = requests.length;
  const step = (name) => { let done = 0; onProgress({ step: name, done, total: n }); return () => onProgress({ step: name, done: ++done, total: n }); };

  let tick = step('Comparing pairs');
  const assessments = await pool(requests, CONCURRENCY, async (r) => { const a = await callModel({ system: JUDGE_SYSTEM, prompt: pairAssessmentPrompt(r), model }); tick(); return a; });

  tick = step('Extracting explanations');
  const explanations = await pool(assessments, CONCURRENCY, async (a) => {
    const e = await withRetry(async () => {
      const obj = parseJsonObject(await callModel({ system: JUDGE_SYSTEM, prompt: extractExplanationPrompt(a, requests[0].criteria.name), model }));
      if (typeof obj.explanation !== 'string' || !obj.explanation.trim()) throw new Error('Empty explanation');
      return obj.explanation.trim();
    });
    tick();
    return e;
  });

  tick = step('Scoring preference strength');
  const scores = await pool(requests, CONCURRENCY, async (r, i) => { const s = await scorePair(r, assessments[i], model); tick(); return s; });
  const winners = requests.map((r, i) => selectWinner(r, scores[i]));

  const reversedRequests = swapPairs(requests);
  tick = step('Comparing swapped pairs');
  const reversedAssessments = await pool(reversedRequests, CONCURRENCY, async (r) => { const a = await callModel({ system: JUDGE_SYSTEM, prompt: pairAssessmentPrompt(r), model }); tick(); return a; });

  tick = step('Scoring swapped pairs');
  const reversedScores = await pool(reversedRequests, CONCURRENCY, async (r, i) => { const s = await scorePair(r, reversedAssessments[i], model); tick(); return s; });
  const reversedWinners = reversedRequests.map((r, i) => selectWinner(r, reversedScores[i]));

  return {
    mode: 'pairwise',
    evaluator: model,
    criteria: setup.criteria,
    created_at: new Date().toISOString(),
    ...buildPairwiseResults({ requests, explanations, scores, winners, reversedScores, reversedWinners, expectedRanks: setup.expectedRanks, assessments, reversedAssessments }),
  };
}
