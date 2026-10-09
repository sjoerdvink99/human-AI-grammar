// Model and tool transformations of processes 1, 3, 4, 5, and 9.
import { callModel } from './model.js';
import { tool2_executeCodeAssertions, compileAssertion, runAssertion } from './executor.js';

const MAX_PAIRS_IN_CONTEXT = 25;
const GRADE_BATCH = 12;
const CONCURRENCY = Number(process.env.MODEL_CONCURRENCY || 4);

let seq = Date.now();
export const newId = prefix => `${prefix}_${(seq++).toString(36)}`;
const clip = (s, n = 1500) => (String(s ?? '').length > n ? String(s).slice(0, n) + ' …[truncated]' : String(s ?? ''));

function formatPairs(pairs, grades = {}) {
  return pairs.slice(0, MAX_PAIRS_IN_CONTEXT).map(p => {
    const g = grades[p.id];
    return `<pair id="${p.id}"${g ? ` human_grade="${g.grade}"` : ''}>\n<input>${clip(p.input)}</input>\n<output>${clip(p.output)}</output>${g?.note ? `\n<grader_note>${clip(g.note, 300)}</grader_note>` : ''}\n</pair>`;
  }).join('\n');
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

// ---------- validation of representations ----------
export function validateCriterion(c) {
  const name = String(c?.name ?? '').trim();
  const description = String(c?.description ?? '').trim();
  if (!name) throw new Error('criterion needs a name');
  if (!description) throw new Error(`criterion "${name}" needs a description`);
  const implementation = c.implementation === 'code' ? 'code' : c.implementation === 'llm' ? 'llm' : null;
  if (!implementation) throw new Error(`criterion "${name}" must be implemented as "code" or "llm"`);
  return { id: c.id || newId('crit'), name: name.slice(0, 80), description, implementation };
}

export function validatePairs(pairs) {
  if (!Array.isArray(pairs) || !pairs.length) throw new Error('need a non-empty list of input/output pairs');
  const seen = new Set();
  return pairs.map((p, i) => {
    if (p == null || p.output == null) throw new Error(`pair ${i + 1} has no output`);
    let id = String(p.id ?? `p${i + 1}`);
    if (seen.has(id)) id = `${id}_${i + 1}`;
    seen.add(id);
    const str = v => (typeof v === 'string' ? v : JSON.stringify(v));
    return { id, input: str(p.input ?? ''), output: str(p.output) };
  });
}

// ---------- process 1: [model_1 generate]~ → criteria_1* ----------
const CRITERIA_SCHEMA = {
  type: 'object', required: ['criteria'],
  properties: { criteria: { type: 'array', items: { type: 'object', required: ['name', 'description', 'implementation'], properties: {
    name: { type: 'string' }, description: { type: 'string' }, implementation: { type: 'string', enum: ['code', 'llm'] },
  } } } },
};

export async function model1_generateCriteria({ prompt, pipeline_pairs, preliminary_grades }) {
  const system = 'You help developers write evaluation criteria for the outputs of an LLM pipeline. Respond only through the required JSON structure.';
  const user = `The LLM pipeline uses this prompt template:
<prompt>
${prompt || '(no prompt given)'}
</prompt>

Example input/output pairs from the pipeline (some carry a human grade, good or bad, and an optional note):
${formatPairs(pipeline_pairs, preliminary_grades)}

Suggest 4 to 8 evaluation criteria that a good output of this pipeline must meet. Base them on the instructions in the prompt and on what separates the outputs graded bad from those graded good.
For each criterion give:
- name: 2-5 words
- description: one sentence that says exactly what a passing output does
- implementation: "code" if a short deterministic JavaScript function over the input and output text can check it (length, format, presence of keywords, valid JSON, …), otherwise "llm" if it needs judgement by a language model.`;
  const res = await callModel({ system, prompt: user, schema: CRITERIA_SCHEMA, label: 'model_1 generate' });
  const out = [];
  for (const c of res?.criteria || []) { try { out.push(validateCriterion(c)); } catch { /* drop invalid */ } }
  if (!out.length) throw new Error('model returned no valid criteria; try again');
  return out; // criteria_1*
}

// ---------- processes 4 and 5: [tool_2 select] ----------
export function tool2_selectCriteria(criteria, implementation) {
  return criteria.filter(c => c.implementation === implementation);
}

// ---------- process 4: [model_2 generate]~ → code_assertions_1* ----------
const CODE_SCHEMA = {
  type: 'object', required: ['assertions'],
  properties: { assertions: { type: 'array', items: { type: 'object', required: ['criterionId', 'name', 'code'], properties: {
    criterionId: { type: 'string' }, name: { type: 'string' }, code: { type: 'string' },
  } } } },
};

export async function model2_generateCodeAssertions({ code_criteria, pipeline_pairs, prompt, variants = 2 }) {
  if (!code_criteria.length) return [];
  const system = 'You write small, deterministic JavaScript assertion functions that check LLM outputs. Respond only through the required JSON structure.';
  const user = `Pipeline prompt template:
<prompt>
${prompt || '(none)'}
</prompt>

Example pairs:
${formatPairs(pipeline_pairs.slice(0, 6))}

Criteria to implement:
${code_criteria.map(c => `- criterionId "${c.id}": ${c.name}: ${c.description}`).join('\n')}

For EACH criterion write ${variants} different candidate implementations (e.g. one strict, one lenient, or different heuristics).
Each "code" must be plain JavaScript (no imports, no require, no network, no Node APIs) that defines:
  function assert(input, output, prompt) { ... return true or false; }
where input and output are strings, and true means the output PASSES the criterion. Use only built-ins such as String, RegExp, JSON, Math, Array.
"name" is a short label for the variant, such as "word count ≤ 80".`;
  const res = await callModel({ system, prompt: user, schema: CODE_SCHEMA, label: 'model_2 generate code' });
  const ids = new Set(code_criteria.map(c => c.id));
  const out = [];
  for (const a of res?.assertions || []) {
    if (!ids.has(a.criterionId) || typeof a.code !== 'string') continue;
    if (/\brequire\s*\(|\bimport\b|\bprocess\./.test(a.code)) continue;
    try { compileAssertion(a.code); } catch { continue; } // must define assert()
    out.push({ id: newId('code'), criterionId: a.criterionId, kind: 'code', name: String(a.name || 'variant').slice(0, 80), code: a.code });
  }
  if (!out.length) throw new Error('model returned no valid code assertions; try again');
  return out;
}

export { tool2_executeCodeAssertions };

// ---------- process 5: [model_2 generate]~ → grader_prompts_1* ----------
const PROMPTS_SCHEMA = {
  type: 'object', required: ['graders'],
  properties: { graders: { type: 'array', items: { type: 'object', required: ['criterionId', 'name', 'prompt'], properties: {
    criterionId: { type: 'string' }, name: { type: 'string' }, prompt: { type: 'string' },
  } } } },
};

export async function model2_generateGraderPrompts({ llm_criteria, pipeline_pairs, prompt, variants = 2 }) {
  if (!llm_criteria.length) return [];
  const system = 'You write grading instructions for an LLM judge that checks outputs of another LLM pipeline. Respond only through the required JSON structure.';
  const user = `Pipeline prompt template:
<prompt>
${prompt || '(none)'}
</prompt>

Example pairs:
${formatPairs(pipeline_pairs.slice(0, 6))}

Criteria to implement as LLM graders:
${llm_criteria.map(c => `- criterionId "${c.id}": ${c.name}: ${c.description}`).join('\n')}

For EACH criterion write ${variants} different candidate grader prompts (e.g. different wording or strictness).
Each "prompt" is an instruction to a judge that will be shown the pipeline input and output and must answer PASS or FAIL.
Say precisely what counts as PASS and what counts as FAIL. Do not include the input or output yourself.
"name" is a short label for the variant.`;
  const res = await callModel({ system, prompt: user, schema: PROMPTS_SCHEMA, label: 'model_2 generate prompts' });
  const ids = new Set(llm_criteria.map(c => c.id));
  const out = (res?.graders || [])
    .filter(g => ids.has(g.criterionId) && String(g.prompt || '').trim().length > 10)
    .map(g => ({ id: newId('llm'), criterionId: g.criterionId, kind: 'llm', name: String(g.name || 'variant').slice(0, 80), prompt: g.prompt.trim() }));
  if (!out.length) throw new Error('model returned no valid grader prompts; try again');
  return out;
}

// ---------- process 5 (and 9): [model_3 evaluate] ----------
const VERDICT_SCHEMA = {
  type: 'object', required: ['verdicts'],
  properties: { verdicts: { type: 'array', items: { type: 'object', required: ['pairId', 'verdict', 'reason'], properties: {
    pairId: { type: 'string' }, verdict: { type: 'string', enum: ['PASS', 'FAIL'] }, reason: { type: 'string' },
  } } } },
};

async function gradeBatch(grader, batch) {
  const system = 'You are a strict evaluator of LLM outputs. Apply the grading instruction to each pair independently. Respond only through the required JSON structure.';
  const user = `Grading instruction:
<instruction>
${grader.prompt}
</instruction>

Grade each of these pairs. Return one verdict (PASS or FAIL) per pair id with a one-sentence reason.
${batch.map(p => `<pair id="${p.id}">\n<input>${clip(p.input, 3000)}</input>\n<output>${clip(p.output, 3000)}</output>\n</pair>`).join('\n')}`;
  const res = await callModel({ system, prompt: user, schema: VERDICT_SCHEMA, label: 'model_3 evaluate' });
  const byId = new Map((res?.verdicts || []).map(v => [String(v.pairId), v]));
  return batch.map(p => {
    const v = byId.get(p.id);
    if (!v) return { assertionId: grader.id, pairId: p.id, pass: false, detail: 'error: no verdict returned' };
    return { assertionId: grader.id, pairId: p.id, pass: v.verdict === 'PASS', detail: String(v.reason || '') };
  });
}

export async function model3_evaluate(graderPrompts, pairs) {
  const jobs = [];
  for (const g of graderPrompts) for (let i = 0; i < pairs.length; i += GRADE_BATCH) jobs.push([g, pairs.slice(i, i + GRADE_BATCH)]);
  const results = await mapLimit(jobs, CONCURRENCY, async ([g, batch]) => {
    try { return await gradeBatch(g, batch); }
    catch (e) { return batch.map(p => ({ assertionId: g.id, pairId: p.id, pass: false, detail: `error: ${e.message}` })); }
  });
  return results.flat(); // llm_results_1
}

// ---------- process 9 ----------
export function pairsForRunRequest(run_request, pipeline_pairs, human_grades) {
  if (run_request === 'graded') return pipeline_pairs.filter(p => human_grades[p.id]);
  if (run_request === 'ungraded') return pipeline_pairs.filter(p => !human_grades[p.id]);
  return pipeline_pairs;
}

// [tool_3 execute]: runs the selected assertions (code in the VM, LLM graders through model_3).
export async function tool3_executeSelected({ selected_assertions, pairs, prompt }) {
  const rows = [];
  for (const s of selected_assertions.filter(s => s.kind === 'code')) {
    for (const p of pairs) rows.push({ assertionId: s.assertionId, pairId: p.id, ...runAssertion(s.code, p, prompt) });
  }
  const graders = selected_assertions.filter(s => s.kind === 'llm').map(s => ({ id: s.assertionId, prompt: s.prompt }));
  rows.push(...(await model3_evaluate(graders, pairs)));
  return rows; // evaluation_results_1
}

// [tool_3 compose]: evaluation_results → evaluation_table (one row per pair).
export function tool3_composeTable({ selected_assertions, evaluation_results, pairs, human_grades }) {
  const columns = selected_assertions.map(s => ({ assertionId: s.assertionId, label: `${s.criterionName}`, kind: s.kind }));
  const cell = new Map(evaluation_results.map(r => [`${r.assertionId}|${r.pairId}`, r]));
  const rows = pairs.map(p => {
    const cells = columns.map(c => cell.get(`${c.assertionId}|${p.id}`) || null);
    const failed = cells.filter(c => c && !c.pass).length;
    return {
      pairId: p.id, input: p.input, output: p.output,
      human_grade: human_grades[p.id]?.grade || null,
      cells: cells.map(c => (c ? { pass: c.pass, detail: c.detail } : null)),
      failed, overall: failed === 0 ? 'pass' : 'fail',
    };
  });
  const passRate = rows.length ? rows.filter(r => r.overall === 'pass').length / rows.length : null;
  return { columns, rows, summary: { pairs: rows.length, passRate, createdAt: new Date().toISOString() } };
}
