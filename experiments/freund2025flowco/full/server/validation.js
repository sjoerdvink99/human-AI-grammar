// Processes 7 (assertion checks), 8 (unit tests), 9 (qualitative plot assertions).
import { callModel } from './llm.js';
import { runPython, graphJob, plotPath } from './executor.js';
import { datasetContext, graphContext, valueSummaryText, executeWithRepair, OUTPUT_KINDS } from './pipeline.js';
import { state, log, save, getNode, parentsOf, funcName, varName, snapshot, bumpGraph } from './state.js';

const stripFence = c => c.replace(/^```(?:python)?\s*/i, '').replace(/```\s*$/, '').trim();

function nodeContext(n) {
  const ps = parentsOf(n.id).map(getNode);
  return `Node ${n.id} "${n.label}" (kind ${n.kind})
inputs: ${ps.length ? ps.map(p => `${varName(p)} from "${p.label}": ${valueSummaryText(p, 400)}`).join('\n  ') : 'data_path (path to the dataset CSV)'}
requirement: ${n.requirement}
output type: ${n.outputType ? `${n.outputType.kind} — ${n.outputType.spec}` : 'unknown'}
current output: ${valueSummaryText(n, 900)}
code:
\`\`\`python
${n.code}
\`\`\``;
}

/** Replace a node's list of checks or tests while keeping generated code for unchanged items. */
export function setItems(nodeId, field, texts) {
  const n = getNode(nodeId);
  if (!n) throw new Error('unknown node');
  const old = new Map(n[field].map(x => [x.text, x]));
  n[field] = texts.map(t => t.trim()).filter(Boolean).map(text => old.get(text) || { text, source: 'analyst' });
  save();
  return n[field];
}

const LIST_SCHEMA = { type: 'object', properties: { items: { type: 'array', items: { type: 'string' } } }, required: ['items'] };

// ---------- process 7 ----------

/** [model expand]: checks_1 -> checks_2 (analyst checks plus model suggestions). */
export async function suggestChecks(nodeId) {
  const n = getNode(nodeId);
  log(`model: suggesting checks for ${n.label}`);
  const prompt = `Suggest additional checks for the output of one step of a data analysis. A check is a short natural-language statement that the step's output should satisfy (e.g. "no missing values in revenue", "dates are sorted ascending", "every region appears once"). Suggest 2-4 useful checks that are not already covered, testable from the output and its inputs.

${datasetContext()}

${nodeContext(n)}

Existing checks:
${n.checks.map(c => `- ${c.text}`).join('\n') || '(none)'}`;
  const out = await callModel({ prompt, schema: LIST_SCHEMA, label: 'suggest checks' });
  const existing = new Set(n.checks.map(c => c.text));
  for (const text of out.items || []) if (text.trim() && !existing.has(text.trim())) n.checks.push({ text: text.trim(), source: 'model' });
  save();
  return n.checks;
}

/** [model translate]: checks -> check_codes. */
async function translateChecks(pending) {
  log(`model: translating ${pending.length} check(s) into assertions`);
  const byNode = {};
  for (const p of pending) (byNode[p.nodeId] ||= []).push(p);
  const sections = Object.entries(byNode).map(([nid, items]) => `${nodeContext(getNode(nid))}
Checks to translate:
${items.map(p => `- [${nid}#${p.index}] ${p.text}`).join('\n')}`).join('\n\n');
  const prompt = `Translate natural-language checks on data-analysis step outputs into executable Python assertions.
For each check write:
def check(output, inputs):
    assert <condition>, "<message explaining the failure with the offending values>"
where output is the step's return value and inputs is the list of the step's input values in order (empty for source steps). pd, np, plt are available. Keep each check self-contained and faithful to the statement; for Figures inspect output.axes.

${sections}

Return one entry per check with its nodeId, index and code.`;
  const schema = {
    type: 'object',
    properties: { checks: { type: 'array', items: { type: 'object', properties: { nodeId: { type: 'string' }, index: { type: 'integer' }, code: { type: 'string' } }, required: ['nodeId', 'index', 'code'] } } },
    required: ['checks'],
  };
  const out = await callModel({ prompt, schema, label: 'translate checks' });
  for (const c of out.checks || []) {
    const item = getNode(c.nodeId)?.checks[c.index];
    if (item && c.code.includes('def check(')) item.code = stripFence(c.code);
  }
  const missing = pending.filter(p => !getNode(p.nodeId).checks[p.index]?.code);
  if (missing.length) throw new Error(`could not translate ${missing.length} check(s)`);
  save();
}

/** [tool_1 execute]: check_codes -> check_results (translating untranslated checks first). */
export async function runChecks({ translate = true } = {}) {
  const all = state.graph.nodes.flatMap(n => n.checks.map((c, index) => ({ nodeId: n.id, index, text: c.text, code: c.code })));
  if (!all.length) throw new Error('No checks written yet.');
  const pending = all.filter(c => !c.code);
  if (pending.length && translate) await translateChecks(pending);
  log('tool: running the analysis and assertion checks');
  const job = {
    ...graphJob(), mode: 'checks',
    checks: state.graph.nodes.flatMap(n => n.checks.map((c, index) => ({ nodeId: n.id, index, code: c.code }))),
  };
  const res = await runPython(job);
  for (const r of res.checkResults) Object.assign(getNode(r.nodeId).checks[r.index], { passed: r.passed, message: r.message, t: new Date().toISOString() });
  const failed = res.checkResults.filter(r => !r.passed).length;
  log(`check_results: ${res.checkResults.length - failed} passed, ${failed} failed`, failed ? 'warn' : 'success');
  save();
  return res.checkResults;
}

/** fix_request -> [model modify] requirements + code -> [tool_1 execute] graph -> [tool_1 execute] checks. */
export async function fixFailingChecks() {
  const failing = state.graph.nodes.filter(n => n.checks.some(c => c.passed === false));
  if (!failing.length) throw new Error('No failing checks to fix.');
  log(`model: adjusting requirements and code of ${failing.map(n => n.label).join(', ')} to satisfy checks`);
  const prompt = `Some assertion checks on steps of a data analysis fail. The analyst chose "Fix": for each listed step, adjust its requirement, output type and Python code so that all its checks pass.
The checks express the analyst's intent: when a check conflicts with the current requirement (e.g. a different sort order), the check wins — rewrite the requirement to agree with the checks and change the code accordingly. Keep the same function signature (def ${'node_<id>'}(...)), return the value, never call plt.show(), never mutate inputs.

${datasetContext()}

Whole graph:
${graphContext()}

${failing.map(n => `${nodeContext(n)}
Checks:
${n.checks.map(c => `- ${c.passed === false ? 'FAILED' : 'passed'}: ${c.text}${c.passed === false ? ` — ${c.message}` : ''}`).join('\n')}`).join('\n\n')}`;
  const schema = {
    type: 'object',
    properties: {
      nodes: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' }, requirement: { type: 'string' }, code: { type: 'string' },
            outputType: { type: 'object', properties: { kind: { type: 'string', enum: OUTPUT_KINDS }, spec: { type: 'string' }, columns: { type: 'array', items: { type: 'string' } } }, required: ['kind', 'spec', 'columns'] },
          },
          required: ['id', 'requirement', 'code', 'outputType'],
        },
      },
    },
    required: ['nodes'],
  };
  const out = await callModel({ prompt, schema, label: 'fix failing checks' });
  let count = 0;
  for (const x of out.nodes || []) {
    const n = getNode(x.id);
    if (!n || !failing.includes(n) || !x.code.includes(`def ${funcName(n)}(`)) continue;
    snapshot(n, 'fix failing checks');
    n.requirement = x.requirement.trim();
    n.code = stripFence(x.code);
    n.outputType = { ...x.outputType, columns: x.outputType.kind === 'DataFrame' ? x.outputType.columns : [] };
    count++;
  }
  if (!count) throw new Error('model returned no valid fixes');
  bumpGraph(`fixed ${count} node(s) for failing checks`);
  save();
  await executeWithRepair();
  return runChecks({ translate: false });
}

// ---------- process 8 ----------

/** [model expand]: test_cases_1 -> test_cases_2. */
export async function suggestTests(nodeId) {
  const n = getNode(nodeId);
  log(`model: suggesting unit tests for ${n.label}`);
  const prompt = `Suggest additional unit tests for one step of a data analysis. A test case is one sentence giving an input scenario and the expected outcome, e.g. "Given rows with missing prices, those rows are dropped and the rest are kept". Suggest 2-4 cases (edge cases included) not already covered.

${nodeContext(n)}

Existing test cases:
${n.tests.map(t => `- ${t.text}`).join('\n') || '(none)'}`;
  const out = await callModel({ prompt, schema: LIST_SCHEMA, label: 'suggest tests' });
  const existing = new Set(n.tests.map(t => t.text));
  for (const text of out.items || []) if (text.trim() && !existing.has(text.trim())) n.tests.push({ text: text.trim(), source: 'model' });
  save();
  return n.tests;
}

/** [model generate]: test_cases -> test_codes. */
async function generateTestCodes(n, pending) {
  log(`model: writing ${pending.length} unit test(s) for ${n.label}`);
  const prompt = `Write Python unit tests for one step of a data analysis. The step's function ${funcName(n)} is already defined in the test's namespace, together with pd, np, plt and data_path (path to the real dataset CSV).
For each test case write:
def test():
    # build small, explicit input data for the scenario (or use data_path for a source step)
    result = ${funcName(n)}(...)
    assert <expected outcome>, "<helpful failure message>"

${nodeContext(n)}

Test cases:
${pending.map(t => `- [#${t.index}] ${t.text}`).join('\n')}

Return one entry per case with its index and code.`;
  const schema = { type: 'object', properties: { tests: { type: 'array', items: { type: 'object', properties: { index: { type: 'integer' }, code: { type: 'string' } }, required: ['index', 'code'] } } }, required: ['tests'] };
  const out = await callModel({ prompt, schema, label: 'generate tests' });
  for (const t of out.tests || []) if (n.tests[t.index] && t.code.includes('def test(')) n.tests[t.index].code = stripFence(t.code);
  save();
}

/** [tool_1 execute]: test_codes -> test_results. */
export async function runTests(nodeId) {
  const n = getNode(nodeId);
  if (!n.tests.length) throw new Error('No test cases written yet.');
  if (!n.code) throw new Error('Build the node first.');
  const pending = n.tests.map((t, index) => ({ ...t, index })).filter(t => !t.code || t.codeFor !== n.code);
  if (pending.length) {
    await generateTestCodes(n, pending);
    for (const p of pending) if (n.tests[p.index].code) n.tests[p.index].codeFor = n.code;
  }
  log(`tool: running unit tests of ${n.label}`);
  const tests = n.tests.map((t, index) => ({ nodeId: n.id, index, code: t.code || 'def test():\n    raise RuntimeError("no test code generated")', nodeCode: n.code }));
  const res = await runPython({ mode: 'tests', dataset_path: state.dataset.path, tests });
  for (const r of res.testResults) Object.assign(n.tests[r.index], { passed: r.passed, message: r.message, t: new Date().toISOString() });
  const failed = res.testResults.filter(r => !r.passed).length;
  log(`test_results for ${n.label}: ${res.testResults.length - failed} passed, ${failed} failed`, failed ? 'warn' : 'success');
  save();
  return res.testResults;
}

// ---------- process 9 ----------

export const VISUAL_VERDICTS = ['holds', 'does_not_hold', 'unclear'];

/** [model evaluate]: node_plots + visual_check -> visual_check_result. */
export async function evaluateVisualCheck(nodeId, statement) {
  const n = getNode(nodeId);
  const p = plotPath(nodeId);
  if (!p || n.result?.status !== 'ok' || !n.result.plot) throw new Error('This node has no plot yet. Build & run first.');
  log(`model: judging plot of ${n.label}: "${statement}"`);
  const prompt = `Look at the attached plot produced by the analysis step "${n.label}" and judge whether this statement about it holds:
"${statement}"
Answer with verdict "holds", "does_not_hold", or "unclear" (only if the image cannot settle it).`;
  const schema = { type: 'object', properties: { verdict: { type: 'string', enum: VISUAL_VERDICTS } }, required: ['verdict'] };
  const out = await callModel({ prompt, schema, images: [p], label: 'visual check' });
  if (!VISUAL_VERDICTS.includes(out.verdict)) throw new Error('invalid verdict from model');
  n.visualChecks.push({ text: statement, verdict: out.verdict, t: new Date().toISOString(), plotHash: n.result.plotHash });
  save();
  return out.verdict;
}
