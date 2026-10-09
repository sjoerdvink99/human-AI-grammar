// HTTP server: static frontend + JSON API. Each route names the process and step it implements.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getState, setState, resetState } from './store.js';
import * as ops from './ops.js';
import * as metrics from './metrics.js';
import { tool3_renderReport } from './report.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

// Derived representations, recomputed from stored state (tool steps are deterministic).
export function derive(s) {
  const ev = metrics.tool1_evaluate(s);                                        // process 6 tool_1 evaluate
  const sampled_pair = metrics.tool1_selectSampledPair({ ...s, ...ev });       // process 6 tool_1 select
  const preliminary_pair = metrics.tool1_selectPreliminaryPair(s);             // process 2 tool_1 select
  const am = metrics.tool1_alignmentMetrics({ ...s, human_grades: ev.human_grades }); // process 8 tool_1 evaluate
  const alignment_report = tool3_renderReport(am);                             // process 8 tool_3 translate
  return { ...ev, sampled_pair, preliminary_pair, ...am, alignment_report };
}

const routes = {
  'GET /api/state': () => ({ ...getState(), derived: derive(getState()) }),

  'POST /api/reset': () => resetState(),

  'POST /api/import': ({ prompt, pairs }) => {
    const pipeline_pairs = ops.validatePairs(pairs);
    const keep = { ...resetState() };
    return setState({ ...keep, prompt: String(prompt ?? ''), pipeline_pairs });
  },

  'POST /api/sample': () => {
    const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'sample.json'), 'utf8'));
    return routes['POST /api/import'](sample);
  },

  'POST /api/prompt': ({ prompt }) => setState({ prompt: String(prompt ?? '') }),

  // Process 2: [human evaluate] on the preliminary_pair (loop back to the start state).
  'POST /api/preliminary-grade': ({ pairId, grade, note }) => {
    const s = getState();
    if (!s.pipeline_pairs.some(p => p.id === pairId)) throw new Error('unknown pair');
    const preliminary_grades = { ...s.preliminary_grades };
    if (grade === null) delete preliminary_grades[pairId];
    else if (grade === 'good' || grade === 'bad') preliminary_grades[pairId] = { grade, note: String(note || '') };
    else throw new Error('grade must be good or bad');
    return setState({ preliminary_grades });
  },

  // Process 1: [model_1 generate]~ → criteria_1*
  'POST /api/criteria/suggest': async () => {
    const s = getState();
    if (!s.pipeline_pairs.length) throw new Error('import pipeline pairs first');
    const criteria_suggestions = await ops.model1_generateCriteria(s);
    return setState({ criteria_suggestions });
  },

  // Process 1 [human modify] → criteria_2, process 3 [human specify] → criteria_2,
  // process 10 [human modify] → criteria_3. Each commit is kept as a version.
  'POST /api/criteria': ({ items, source }) => {
    const s = getState();
    const criteria = (items || []).map(ops.validateCriterion);
    const names = new Set();
    for (const c of criteria) { if (names.has(c.name.toLowerCase())) throw new Error(`duplicate criterion "${c.name}"`); names.add(c.name.toLowerCase()); }
    const version = (s.criteria_history.at(-1)?.version || 1) + 1;
    const criteria_history = [...s.criteria_history, { version, source: String(source || 'edit'), at: new Date().toISOString(), items: criteria }];
    const patch = { criteria, criteria_history };
    if (source === 'process1-modify') patch.criteria_suggestions = [];
    return setState(patch);
  },

  // Process 4: [tool_2 select] → [model_2 generate]~ → [tool_2 execute]
  'POST /api/assertions/code': async () => {
    const s = getState();
    const code_criteria = ops.tool2_selectCriteria(s.criteria, 'code');
    if (!code_criteria.length) throw new Error('no criteria are marked for code');
    const code_assertions = await ops.model2_generateCodeAssertions({ ...s, code_criteria });
    const code_results = ops.tool2_executeCodeAssertions(code_assertions, s.pipeline_pairs, s.prompt);
    return setState({ code_assertions, code_results, selected_assertions: [] });
  },

  // Process 5: [tool_2 select] → [model_2 generate]~ → [model_3 evaluate]
  'POST /api/assertions/llm': async () => {
    const s = getState();
    const llm_criteria = ops.tool2_selectCriteria(s.criteria, 'llm');
    if (!llm_criteria.length) throw new Error('no criteria are marked for LLM grading');
    const grader_prompts = await ops.model2_generateGraderPrompts({ ...s, llm_criteria });
    const llm_results = await ops.model3_evaluate(grader_prompts, s.pipeline_pairs);
    return setState({ grader_prompts, llm_results, selected_assertions: [] });
  },

  // Process 6: [human evaluate] on sampled_pair → human_grades_2, then tool_1 evaluate runs again.
  'POST /api/human-grade': ({ pairId, grade, note }) => {
    const s = getState();
    if (!s.pipeline_pairs.some(p => p.id === pairId)) throw new Error('unknown pair');
    if (grade !== 'good' && grade !== 'bad') throw new Error('grade must be good or bad');
    const merged = { ...s.preliminary_grades, ...s.human_grades, [pairId]: { grade, note: String(note || '') } };
    return setState({ human_grades: merged });
  },

  // Process 7: [human specify] threshold → [tool_1 select] → selected_assertions_1*
  'POST /api/select': ({ false_failure_threshold }) => {
    const t = Number(false_failure_threshold);
    if (!(t >= 0 && t <= 1)) throw new Error('threshold must be between 0 and 1');
    const s = getState();
    const { assertion_alignments } = metrics.tool1_evaluate(s);
    const selected_assertions = metrics.tool1_selectAssertions({ ...s, assertion_alignments, false_failure_threshold: t });
    return setState({ false_failure_threshold: t, selected_assertions });
  },

  // Process 9: [human specify] run_request → [tool_3 execute] → [tool_3 compose]
  'POST /api/run': async ({ run_request }) => {
    if (!['all', 'graded', 'ungraded'].includes(run_request)) throw new Error('run_request must be all, graded or ungraded');
    const s = getState();
    if (!s.selected_assertions.length) throw new Error('select assertions first');
    const grades = { ...s.preliminary_grades, ...s.human_grades };
    const pairs = ops.pairsForRunRequest(run_request, s.pipeline_pairs, grades);
    const evaluation_results = await ops.tool3_executeSelected({ selected_assertions: s.selected_assertions, pairs, prompt: s.prompt });
    const evaluation_table = ops.tool3_composeTable({ selected_assertions: s.selected_assertions, evaluation_results, pairs, human_grades: grades });
    return setState({ run_request, evaluation_results, evaluation_table });
  },
};

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const key = `${req.method} ${url.pathname}`;
  if (routes[key]) {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    try {
      const body = raw ? JSON.parse(raw) : {};
      await routes[key](body);
      const s = getState();
      send(res, 200, { ...s, derived: derive(s) });
    } catch (e) {
      console.error(key, e.message);
      send(res, 400, { error: e.message });
    }
    return;
  }
  const file = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'not found', 'text/plain');
  send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)] || 'application/octet-stream');
});
server.requestTimeout = 0;
server.headersTimeout = 0;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
}
export { server, routes };
