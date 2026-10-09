// Process 1 — Direct assessment and criteria refinement.
import { callModel, parseJsonObject, withRetry } from './model.js';
import { JUDGE_SYSTEM, directAssessmentPrompt, extractExplanationPrompt, directScorePrompt } from './prompts.js';
import { pool, normalizeScores, argmax, CONCURRENCY } from './util.js';

export function validateDirectSetup({ responses, criteria, evaluator, expected }) {
  if (!Array.isArray(responses) || !responses.filter((r) => String(r).trim()).length) throw new Error('Add at least one response.');
  if (!criteria || !String(criteria.name || '').trim()) throw new Error('The criterion needs a name.');
  if (!String(criteria.description || '').trim()) throw new Error('The criterion needs a description.');
  const opts = (criteria.options || []).filter((o) => String(o.name || '').trim());
  if (opts.length < 2) throw new Error('A rubric needs at least two answer options.');
  const names = opts.map((o) => o.name.trim());
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw new Error('Answer option names must be unique.');
  if (expected) for (const e of expected) if (e && !names.includes(e)) throw new Error(`Expected label "${e}" is not an answer option.`);
  if (!evaluator) throw new Error('Select an evaluator.');
}

/** [tool compose]: responses + context + criteria -> direct_requests* */
export function composeDirectRequests({ responses, context, criteria }) {
  const options = criteria.options
    .filter((o) => String(o.name || '').trim())
    .map((o) => ({ name: o.name.trim(), description: (o.description || '').trim() }));
  const crit = { name: criteria.name.trim(), description: criteria.description.trim() };
  return responses
    .map((response, responseIndex) => ({ responseIndex, criteria: crit, context: context || {}, response: String(response), options }))
    .filter((r) => r.response.trim());
}

/** [tool modify]: direct_requests -> direct_reordered_requests (answer options reversed) */
export function reorderRequests(requests) {
  return requests.map((r) => ({ ...r, options: [...r.options].reverse() }));
}

async function generateAssessment(req, model) {
  return callModel({ system: JUDGE_SYSTEM, prompt: directAssessmentPrompt(req), model });
}

async function extractExplanation(assessment, criteriaName, model) {
  return withRetry(async () => {
    const obj = parseJsonObject(await callModel({ system: JUDGE_SYSTEM, prompt: extractExplanationPrompt(assessment, criteriaName), model }));
    if (typeof obj.explanation !== 'string' || !obj.explanation.trim()) throw new Error('Empty explanation');
    return obj.explanation.trim();
  });
}

async function scoreOptions(req, assessment, model) {
  const keys = req.options.map((o) => o.name);
  return withRetry(async () =>
    normalizeScores(parseJsonObject(await callModel({ system: JUDGE_SYSTEM, prompt: directScorePrompt(req, assessment), model })), keys)
  );
}

/** [tool evaluate]: judgments + reordered judgments + scores + expected -> direct_results (table) */
export function buildDirectResults({ requests, explanations, scores, judgments, reorderedScores, reorderedJudgments, expected, assessments, reorderedAssessments }) {
  const rows = requests.map((req, i) => {
    const exp = expected?.[req.responseIndex] || null;
    const judgment = judgments[i];
    const reordered = reorderedJudgments[i];
    const positionalBias = judgment !== reordered;
    // Confidence: probability of the chosen option, averaged across both option orders.
    const confidence = (scores[i][judgment] + reorderedScores[i][judgment]) / 2;
    return {
      response_index: req.responseIndex,
      response: req.response,
      judgment,
      explanation: explanations[i],
      expected: exp,
      agreement: exp ? exp === judgment : null,
      confidence,
      scores: scores[i],
      reordered_judgment: reordered,
      reordered_scores: reorderedScores[i],
      positional_bias: positionalBias,
      assessment: assessments?.[i],
      reordered_assessment: reorderedAssessments?.[i],
    };
  });
  const labelled = rows.filter((r) => r.agreement !== null);
  return {
    rows,
    summary: {
      n: rows.length,
      agreement_rate: labelled.length ? labelled.filter((r) => r.agreement).length / labelled.length : null,
      labelled: labelled.length,
      positional_bias_count: rows.filter((r) => r.positional_bias).length,
      mean_confidence: rows.reduce((s, r) => s + r.confidence, 0) / (rows.length || 1),
    },
  };
}

export async function runDirect(setup, onProgress = () => {}) {
  validateDirectSetup(setup);
  const model = setup.evaluator;
  const requests = composeDirectRequests(setup);
  const n = requests.length;
  const step = (name) => { let done = 0; onProgress({ step: name, done, total: n }); return () => onProgress({ step: name, done: ++done, total: n }); };

  let tick = step('Generating assessments');
  const assessments = await pool(requests, CONCURRENCY, async (r) => { const a = await generateAssessment(r, model); tick(); return a; });

  tick = step('Extracting explanations');
  const explanations = await pool(assessments, CONCURRENCY, async (a) => { const e = await extractExplanation(a, requests[0].criteria.name, model); tick(); return e; });

  tick = step('Scoring answer options');
  const scores = await pool(requests, CONCURRENCY, async (r, i) => { const s = await scoreOptions(r, assessments[i], model); tick(); return s; });
  const canonical = requests[0].options.map((o) => o.name);
  const judgments = scores.map((s) => argmax(s, canonical));

  const reorderedRequests = reorderRequests(requests);
  tick = step('Re-assessing with reversed option order');
  const reorderedAssessments = await pool(reorderedRequests, CONCURRENCY, async (r) => { const a = await generateAssessment(r, model); tick(); return a; });

  tick = step('Scoring reversed order');
  const reorderedScores = await pool(reorderedRequests, CONCURRENCY, async (r, i) => { const s = await scoreOptions(r, reorderedAssessments[i], model); tick(); return s; });
  const reorderedJudgments = reorderedScores.map((s) => argmax(s, canonical));

  return {
    mode: 'direct',
    evaluator: model,
    criteria: setup.criteria,
    created_at: new Date().toISOString(),
    ...buildDirectResults({ requests, explanations, scores, judgments, reorderedScores, reorderedJudgments, expected: setup.expected, assessments, reorderedAssessments }),
  };
}
