// HTTP server: JSON API + static frontend. No dependencies.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as store from './session.js';
import { parsePairs } from './data.js';
import { inferCriteria } from './models.js';
import { implementCriteria, runMultiEval } from './assertions.js';
import { computeStats, pickPreliminary, pickAdaptive, selectAssertions, reportCard } from './alignment.js';
import { MODELS } from './llm.js';

const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 5173);

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

function readBody(req) {
  return new Promise((resolve, reject) => {
    let b = '';
    req.on('data', (d) => { b += d; if (b.length > 20e6) { reject(new HttpError(413, 'body too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch { reject(new HttpError(400, 'invalid JSON body')); } });
  });
}

function validateCriteria(list) {
  if (!Array.isArray(list)) throw new HttpError(400, 'criteria must be an array');
  return list.map((c) => {
    const name = String(c.name || '').trim();
    if (!name) throw new HttpError(400, 'every criterion needs a name');
    if (!['code', 'llm'].includes(c.evaluator)) throw new HttpError(400, `criterion "${name}" needs evaluator code or llm`);
    return { id: c.id && /^c_[0-9a-f]+$/.test(c.id) ? c.id : store.newId('c'), name: name.slice(0, 80), description: String(c.description || '').trim().slice(0, 500), evaluator: c.evaluator, selected: c.selected !== false };
  });
}

/** Session plus everything tool_1 computes from it (process 6 evaluate, process 8 evaluate). */
function view(s) {
  const stats = computeStats(s);
  const report = s.selected_assertions.length ? reportCard(s) : null;
  return { ...s, stats, report, models: MODELS };
}

function sessionOr404(id) {
  const s = store.load(id);
  if (!s) throw new HttpError(404, 'session not found');
  return s;
}

function background(s, key, fn) {
  if (s.jobs[key]?.status === 'running') throw new HttpError(409, `${key} already running`);
  fn(s).catch((e) => { s.jobs[key] = { ...(s.jobs[key] || {}), status: 'error', error: e.message }; store.save(s); });
}

const routes = [
  ['GET', /^\/api\/sessions$/, () => store.list()],
  ['GET', /^\/api\/sample$/, () => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'sample.json'), 'utf8'))],
  ['POST', /^\/api\/sessions$/, async (req) => {
    const b = await readBody(req);
    const prompt = String(b.prompt || '').trim();
    if (!prompt) throw new HttpError(400, 'prompt template is required');
    let pipeline_pairs;
    try { pipeline_pairs = parsePairs(b.data); } catch (e) { throw new HttpError(400, e.message); }
    return view(store.createSession({ name: b.name, prompt, pipeline_pairs }));
  }],
  ['GET', /^\/api\/sessions\/(s_\w+)$/, (req, [id]) => view(sessionOr404(id))],

  // Process 2 — Grade First
  ['POST', /^\/api\/sessions\/(s_\w+)\/preliminary\/next$/, (req, [id]) => {
    const s = sessionOr404(id);
    s.preliminary_pair_id = pickPreliminary(s)?.id ?? null; // [tool_1 select]
    store.save(s);
    return view(s);
  }],
  ['POST', /^\/api\/sessions\/(s_\w+)\/preliminary\/grade$/, async (req, [id]) => {
    const s = sessionOr404(id);
    const b = await readBody(req);
    if (!['good', 'bad'].includes(b.grade)) throw new HttpError(400, 'grade must be good or bad');
    if (!s.pipeline_pairs.some((p) => p.id === b.pair_id)) throw new HttpError(400, 'unknown pair');
    s.preliminary_grades = s.preliminary_grades.filter((g) => g.pair_id !== b.pair_id);
    s.preliminary_grades.push({ pair_id: b.pair_id, grade: b.grade, explanation: b.grade === 'bad' ? String(b.explanation || '').slice(0, 1000) : '' }); // [human evaluate]
    s.preliminary_pair_id = pickPreliminary(s)?.id ?? null; // loop: next [tool_1 select]
    store.save(s);
    return view(s);
  }],

  // Process 1 — Infer criteria
  ['POST', /^\/api\/sessions\/(s_\w+)\/criteria\/infer$/, async (req, [id]) => {
    const s = sessionOr404(id);
    let criteria_1;
    try { criteria_1 = await inferCriteria(s); } // [model_1 generate]~
    catch (e) { throw new HttpError(502, `criteria inference failed: ${e.message}`); }
    s.criteria_1 = criteria_1.map((c) => ({ ...c, id: store.newId('c') }));
    store.save(s);
    return view(s);
  }],
  // Processes 1 (human modify), 3 (human specify)
  ['PUT', /^\/api\/sessions\/(s_\w+)\/criteria$/, async (req, [id]) => {
    const s = sessionOr404(id);
    const b = await readBody(req);
    s.criteria = validateCriteria(b.criteria);
    s.criteria_source = b.source === 'manual' ? 'manual' : 'infer';
    store.save(s);
    return view(s);
  }],

  // Processes 4 + 5 — implement (tool_2 select, model_2 generate, tool_2 execute / model_3 evaluate)
  ['POST', /^\/api\/sessions\/(s_\w+)\/implement$/, (req, [id]) => {
    const s = sessionOr404(id);
    if (!s.criteria.some((c) => c.selected)) throw new HttpError(400, 'select at least one criterion');
    s.code_assertions = []; s.grader_prompts = []; s.code_results = []; s.llm_results = [];
    s.selected_assertions = []; s.evaluation_results = [];
    // human_grades_1 starts from the preliminary grades (process 6 input).
    if (!s.human_grades.length) s.human_grades = s.preliminary_grades.map((g) => ({ ...g }));
    s.grading_stopped = false;
    s.sampled_pair_id = null;
    background(s, 'implement', implementCriteria);
    return view(s);
  }],

  // Process 6 — adaptive grading
  ['POST', /^\/api\/sessions\/(s_\w+)\/grading\/next$/, (req, [id]) => {
    const s = sessionOr404(id);
    s.grading_stopped = false;
    s.sampled_pair_id = pickAdaptive(s, computeStats(s))?.id ?? null; // [tool_1 evaluate] + [tool_1 select]
    store.save(s);
    return view(s);
  }],
  ['POST', /^\/api\/sessions\/(s_\w+)\/grading\/grade$/, async (req, [id]) => {
    const s = sessionOr404(id);
    const b = await readBody(req);
    if (!['good', 'bad'].includes(b.grade)) throw new HttpError(400, 'grade must be good or bad');
    if (!s.pipeline_pairs.some((p) => p.id === b.pair_id)) throw new HttpError(400, 'unknown pair');
    s.human_grades = s.human_grades.filter((g) => g.pair_id !== b.pair_id); // human_grades_1 -> human_grades_2
    s.human_grades.push({ pair_id: b.pair_id, grade: b.grade, explanation: b.grade === 'bad' ? String(b.explanation || '').slice(0, 1000) : '' });
    s.sampled_pair_id = pickAdaptive(s, computeStats(s))?.id ?? null; // loop: re-evaluate, select next
    store.save(s);
    return view(s);
  }],
  ['POST', /^\/api\/sessions\/(s_\w+)\/grading\/stop$/, (req, [id]) => {
    const s = sessionOr404(id);
    s.grading_stopped = true;
    s.sampled_pair_id = null;
    store.save(s);
    return view(s);
  }],

  // Process 7 — selection with optional FFR threshold
  ['POST', /^\/api\/sessions\/(s_\w+)\/select$/, async (req, [id]) => {
    const s = sessionOr404(id);
    const b = await readBody(req);
    const t = b.false_failure_threshold;
    if (t != null && !(typeof t === 'number' && t >= 0 && t <= 1)) throw new HttpError(400, 'threshold must be between 0 and 1');
    s.false_failure_threshold = t ?? null; // [human specify]
    s.selected_assertions = selectAssertions(s, computeStats(s), s.false_failure_threshold); // [tool_1 select]
    s.evaluation_results = [];
    store.save(s);
    return view(s);
  }],

  // Process 9 — Multi-Eval
  ['POST', /^\/api\/sessions\/(s_\w+)\/multieval$/, (req, [id]) => {
    const s = sessionOr404(id);
    if (!s.selected_assertions.length) throw new HttpError(400, 'select assertions first');
    background(s, 'multieval', runMultiEval);
    return view(s);
  }],

  // Process 10 — refine criteria in a new session
  ['POST', /^\/api\/sessions\/(s_\w+)\/refine$/, async (req, [id]) => {
    const s = sessionOr404(id);
    const b = await readBody(req);
    const criteria_3 = validateCriteria(b.criteria).map((c) => ({ ...c, id: store.newId('c') }));
    const n = store.createSession({ name: b.name || `${s.name} (refined)`, prompt: s.prompt, pipeline_pairs: s.pipeline_pairs, criteria: criteria_3, parent_id: s.id });
    return view(n);
  }],
];

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      for (const [method, re, fn] of routes) {
        const m = url.pathname.match(re);
        if (m && req.method === method) {
          const out = await fn(req, m.slice(1));
          res.writeHead(200, { 'content-type': 'application/json' });
          return res.end(JSON.stringify(out));
        }
      }
      throw new HttpError(404, 'not found');
    }
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) throw new HttpError(404, 'not found');
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
});

server.listen(PORT, () => console.log(`System X running on http://localhost:${PORT}  (models: ${JSON.stringify(MODELS)})`));
