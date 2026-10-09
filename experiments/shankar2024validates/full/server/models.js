// One prompt per model operation in the design. Each function builds its prompt only from
// the representations present in the state before the step, and validates the output.
import { callModel, parseJSONReply } from './llm.js';

const EVALUATORS = new Set(['code', 'llm']);

function pairForPrompt(p, maxLen = 1500) {
  const clip = (s) => (String(s).length > maxLen ? String(s).slice(0, maxLen) + ' …[truncated]' : String(s));
  return { id: p.id, inputs: Object.fromEntries(Object.entries(p.vars || {}).map(([k, v]) => [k, clip(v)])), output: clip(p.output) };
}

function sample(arr, n) {
  if (arr.length <= n) return arr;
  const step = arr.length / n;
  return Array.from({ length: n }, (_, i) => arr[Math.floor(i * step)]);
}

/**
 * Process 1 — [model_1 generate]~
 * (prompt_1 + pipeline_pairs_1* + preliminary_grades_1*) -> criteria_1*
 */
export async function inferCriteria({ prompt, pipeline_pairs, preliminary_grades }) {
  const pairsById = new Map(pipeline_pairs.map((p) => [p.id, p]));
  const graded = preliminary_grades.map((g) => ({ ...pairForPrompt(pairsById.get(g.pair_id) || { id: g.pair_id, output: '' }, 600), grade: g.grade, explanation: g.explanation || '' }));
  const examples = sample(pipeline_pairs, 6).map((p) => pairForPrompt(p, 600));
  const system = 'You help developers evaluate outputs of LLM pipelines. You propose evaluation criteria and reply only with JSON.';
  const user = `A developer runs this prompt template in an LLM pipeline:
<prompt_template>
${prompt}
</prompt_template>

Example input/output pairs from the pipeline:
${JSON.stringify(examples, null, 1)}

${graded.length ? `The developer has already graded some outputs (good/bad, with optional explanations for bad ones). Use these grades to find what the developer cares about:\n${JSON.stringify(graded, null, 1)}\n` : ''}
Propose 3 to 7 binary evaluation criteria that an output of this pipeline should satisfy. Each criterion must be checkable on a single output (with its inputs).
For each criterion recommend an implementation:
- "code" when a Python function can check it reliably (format, length, presence of strings, JSON validity, …),
- "llm" when it needs judgement (tone, faithfulness, relevance, …).

Reply with JSON only:
{"criteria": [{"name": "short name", "description": "one sentence stating what a passing output does", "evaluator": "code" | "llm"}]}`;
  const reply = await callModel({ role: 'model_1', system, prompt: user });
  const parsed = parseJSONReply(reply);
  const list = Array.isArray(parsed) ? parsed : parsed.criteria;
  if (!Array.isArray(list) || !list.length) throw new Error('model returned no criteria');
  return list
    .filter((c) => c && typeof c.name === 'string' && c.name.trim())
    .slice(0, 10)
    .map((c) => ({
      name: c.name.trim().slice(0, 80),
      description: String(c.description || '').trim().slice(0, 500),
      evaluator: EVALUATORS.has(c.evaluator) ? c.evaluator : 'llm',
      selected: true,
    }));
}

/**
 * Process 4 — [model_2 generate]~  (code_criteria_1* + pipeline_pairs_1*) -> code_assertions_1*
 * Returns candidate Python source strings for one criterion.
 */
export async function generateCodeAssertions({ criterion, pipeline_pairs, n = 3 }) {
  const examples = sample(pipeline_pairs, 3).map((p) => pairForPrompt(p, 500));
  const system = 'You write small, deterministic Python evaluation functions. Reply only with JSON.';
  const user = `Write ${n} different candidate Python implementations of an assertion that checks this criterion on an LLM output.

Criterion: ${criterion.name}
Description: ${criterion.description}

Example pipeline pairs (inputs are the prompt template variables):
${JSON.stringify(examples, null, 1)}

Rules:
- Each candidate defines exactly: def assertion(output: str, inputs: dict) -> bool
- Return True when the output PASSES the criterion, False when it fails.
- Use only the Python standard library (import inside the function is fine). No network, no file access.
- Make the candidates genuinely different strategies or strictness levels.

Reply with JSON only: {"candidates": ["<python source>", ...]}`;
  const reply = await callModel({ role: 'model_2', system, prompt: user });
  const parsed = parseJSONReply(reply);
  const list = Array.isArray(parsed) ? parsed : parsed.candidates;
  if (!Array.isArray(list)) throw new Error('model returned no code candidates');
  return list.map((c) => (typeof c === 'string' ? c : c?.code)).filter((c) => typeof c === 'string' && /def\s+assertion\s*\(/.test(c)).slice(0, n);
}

/**
 * Process 5 — [model_2 generate]~  (llm_criteria_1* + pipeline_pairs_1*) -> grader_prompts_1*
 */
export async function generateGraderPrompts({ criterion, pipeline_pairs, n = 2 }) {
  const examples = sample(pipeline_pairs, 3).map((p) => pairForPrompt(p, 500));
  const system = 'You write grader prompts for an evaluator LLM. Reply only with JSON.';
  const user = `Write ${n} different candidate grader prompts. An evaluator LLM will read one grader prompt plus an LLM output (and its inputs) and answer yes (pass) or no (fail).

Criterion: ${criterion.name}
Description: ${criterion.description}

Example pipeline pairs:
${JSON.stringify(examples, null, 1)}

Each grader prompt must be a self-contained yes/no question or instruction where "yes" means the output passes. Vary wording and strictness.

Reply with JSON only: {"candidates": ["<grader prompt>", ...]}`;
  const reply = await callModel({ role: 'model_2', system, prompt: user });
  const parsed = parseJSONReply(reply);
  const list = Array.isArray(parsed) ? parsed : parsed.candidates;
  if (!Array.isArray(list)) throw new Error('model returned no grader prompts');
  return list.map((c) => (typeof c === 'string' ? c : c?.prompt)).filter((c) => typeof c === 'string' && c.trim()).map((c) => c.trim()).slice(0, n);
}

/**
 * Process 5 — [model_3 evaluate]  grader_prompt + pipeline_pairs -> binary verdicts.
 * Also used by tool_3 in process 9 for LLM-based evaluators. Batches pairs per call.
 * @returns {Promise<Map<string, boolean|null>>}
 */
export async function gradeWithPrompt({ graderPrompt, pairs }) {
  const items = pairs.map((p) => pairForPrompt(p, 2000));
  const system = 'You are a strict evaluator of LLM outputs. For each item you answer whether the output passes the grader prompt. Reply only with JSON.';
  const user = `Grader prompt (answer "yes" = pass, "no" = fail):
<grader_prompt>
${graderPrompt}
</grader_prompt>

Items to grade:
${items.map((it) => JSON.stringify(it)).join('\n')}

Reply with JSON only: {"verdicts": [{"id": "<item id>", "pass": true | false}]} with one verdict per item.`;
  const reply = await callModel({ role: 'model_3', system, prompt: user });
  const parsed = parseJSONReply(reply);
  const verdicts = Array.isArray(parsed) ? parsed : parsed.verdicts;
  const out = new Map(pairs.map((p) => [p.id, null]));
  for (const v of verdicts || []) {
    if (v && out.has(String(v.id))) {
      const pass = typeof v.pass === 'boolean' ? v.pass : /^(yes|true|pass)$/i.test(String(v.pass ?? v.answer ?? ''));
      out.set(String(v.id), pass);
    }
  }
  return out;
}
