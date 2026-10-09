// One prompt per model operation. Each is built only from the representations in the preceding state.

export const JUDGE_SYSTEM =
  'You are an impartial evaluator acting as an LLM judge. You judge existing model outputs strictly ' +
  'against the criterion the user defines. You never use tools. Be concise and concrete.';

function contextBlock(context) {
  const entries = Object.entries(context || {}).filter(([k, v]) => k && String(v).trim());
  if (!entries.length) return '';
  return 'Task context:\n' + entries.map(([k, v]) => `- ${k}: ${v}`).join('\n') + '\n\n';
}

// ---- Direct assessment -------------------------------------------------------

/** [model generate]~ : direct_requests -> direct_assessments */
export function directAssessmentPrompt(req) {
  const opts = req.options.map((o) => `- "${o.name}"${o.description ? `: ${o.description}` : ''}`).join('\n');
  return (
    contextBlock(req.context) +
    `Response to evaluate:\n"""\n${req.response}\n"""\n\n` +
    `Criterion: ${req.criteria.name}\n${req.criteria.description}\n\n` +
    `Answer options:\n${opts}\n\n` +
    'Reason step by step about how well the response meets the criterion, and finish by stating ' +
    'which single answer option applies. Write plain prose (no JSON).'
  );
}

/** [model extract]~ : direct_assessments -> direct_explanations */
export function extractExplanationPrompt(assessment, criteriaName) {
  return (
    'EXTRACT_TASK\n' +
    `Below is a judge's reasoning about a response under the criterion "${criteriaName}".\n` +
    'Extract a short explanation (2-3 sentences) a person can read to understand the verdict. ' +
    'Do not add new reasoning.\n\n' +
    `Reasoning:\n"""\n${assessment}\n"""\n\n` +
    'Return only JSON: {"explanation": "..."}'
  );
}

/** [model evaluate] : direct_requests + direct_assessments -> direct_scores */
export function directScorePrompt(req, assessment) {
  const names = req.options.map((o) => o.name);
  return (
    'PROBABILITY_TASK\n' +
    directAssessmentPrompt(req).replace(/Reason step by step[\s\S]*$/, '') +
    `Judge reasoning:\n"""\n${assessment}\n"""\n\n` +
    'Given the reasoning, assign the probability that each answer option is the correct verdict. ' +
    'Probabilities must be between 0 and 1 and sum to 1.\n' +
    `OPTIONS_JSON: ${JSON.stringify(names)}\n` +
    'Return only JSON: {"probabilities": {"<option>": <number>, ...}} using exactly these option names.'
  );
}

// ---- Pairwise comparison -----------------------------------------------------

/** [model generate]~ : pairwise_requests -> pairwise_assessments */
export function pairAssessmentPrompt(req) {
  return (
    contextBlock(req.context) +
    `Criterion: ${req.criteria.name}\n${req.criteria.description}\n\n` +
    `Response A:\n"""\n${req.a.text}\n"""\n\nResponse B:\n"""\n${req.b.text}\n"""\n\n` +
    'Compare the two responses under the criterion. Reason step by step and finish by stating which ' +
    'response (A or B) is better. Write plain prose (no JSON).'
  );
}

/** [model evaluate] : pairwise_requests + pairwise_assessments -> pairwise_scores */
export function pairScorePrompt(req, assessment) {
  return (
    'PROBABILITY_TASK\n' +
    pairAssessmentPrompt(req).replace(/Compare the two responses[\s\S]*$/, '') +
    `Judge reasoning:\n"""\n${assessment}\n"""\n\n` +
    'Given the reasoning, give the preference strength for each response: the probability that it is ' +
    'the better one under the criterion. The two numbers must sum to 1.\n' +
    'OPTIONS_JSON: ["A","B"]\n' +
    'Return only JSON: {"probabilities": {"A": <number>, "B": <number>}}'
  );
}
