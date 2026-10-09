import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, save, reset } from './store.js';
import { DICTIONARY } from './dictionary.js';
import * as T from './tools.js';
import * as P from './processes.js';
import { MODEL_ROLES } from './model.js';
import { SAMPLE } from './sample.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT || 5173);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

function send(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}
async function body(req) {
  let s = ''; for await (const c of req) s += c;
  return s ? JSON.parse(s) : {};
}
const job = (res, fn) => send(res, 202, { jobId: P.startJob(fn).id });

const routes = {
  'GET /api/state': () => ({ ...load(), modelRoles: MODEL_ROLES }),
  'POST /api/reset': () => reset(),
  'POST /api/sample-project': () => { const s = load(); Object.assign(s, structuredClone(SAMPLE)); s.embeddings = {}; s.clusters = {}; s.sampledIds = []; save(); return { ok: true }; },
  'PUT /api/task': (b) => { load().task = String(b.task || ''); save(); return { ok: true }; },
  'PUT /api/criteria': (b) => { // P5/P6/P7 human specify/modify
    load().criteria = (b.criteria || []).filter((c) => c.name?.trim()).map((c) => ({ id: c.id || T.uid('c'), name: c.name.trim(), description: String(c.description || '').trim() }));
    save(); return { criteria: load().criteria };
  },
  'PUT /api/templates': (b) => { // P1 human specify / modify
    load().templates = (b.templates || []).map((t) => ({ id: t.id || T.uid('t'), name: String(t.name || 'Template'), text: String(t.text || '') }));
    save(); return { templates: load().templates };
  },
  'PUT /api/settings': (b) => { const s = load(); s.settings = { ...s.settings, ...b, scale: Math.max(3, Math.min(10, Number(b.scale ?? s.settings.scale) || 5)) }; save(); return s.settings; },
  'POST /api/dataset': (b) => {
    const s = load(); s.dataset = T.parseDataset(b.text, b.format);
    s.embeddings = {}; s.clusters = {}; s.sampledIds = []; save();
    return { count: s.dataset.length };
  },
  'PUT /api/sampled': (b) => { const s = load(); const ids = new Set(s.dataset.map((d) => d.id)); s.sampledIds = (b.ids || []).filter((i) => ids.has(i)); save(); return { sampledIds: s.sampledIds }; }, // P2 human select
  'POST /api/sample-diverse': (b) => { // P4 tool_1 select
    const s = load(); s.sampledIds = T.sampleByClusters(s.dataset, s.clusters, Number(b.perCluster) || 1, Date.now()).map((x) => x.id); save();
    return { sampledIds: s.sampledIds };
  },
  'GET /api/dictionary': () => DICTIONARY,
  'GET /api/history': () => T.composeSessions([...load().runs, ...load().experiments].sort((a, b) => a.createdAt.localeCompare(b.createdAt))), // P14 tool_1 compose
  'POST /api/history/extract': (b) => { // P14 tool_1 extract
    const sessions = T.composeSessions([...load().runs, ...load().experiments].sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    const s = sessions.find((x) => x.id === b.sessionId);
    if (!s) throw new Error('session not found');
    return T.extractDefinition(s, b.item);
  },
  'POST /api/validation/samples': (b) => { // P9 human select
    const s = load(); const run = s.runs.find((r) => r.id === b.runId);
    if (!run) throw new Error('run not found');
    const samples = (b.picks || []).map(({ inputId, criterionId }) => ({
      id: `${run.id}:${inputId}:${criterionId}`, runId: run.id, inputId, criterionId,
      input: run.inputs.find((i) => i.id === inputId)?.text || '',
      outputs: run.outputs.filter((o) => o.inputId === inputId).map((o) => ({ templateId: o.templateId, name: run.templates.find((t) => t.id === o.templateId)?.name, text: o.text })),
    }));
    const existing = new Set(s.validation.samples.map((x) => x.id));
    s.validation.samples.push(...samples.filter((x) => !existing.has(x.id))); save();
    return s.validation;
  },
  'PUT /api/validation/judgments': (b) => { const s = load(); s.validation.judgments = b.judgments || []; save(); return s.validation; }, // P9 human evaluate
  'POST /api/validation/clear': () => { load().validation = { samples: [], judgments: [], result: null }; save(); return {}; },
  'POST /api/filter': (b) => { // P12 / P13 tool_1 select
    const s = load(); const exp = s.experiments.find((e) => e.id === b.experimentId);
    if (!exp) throw new Error('experiment not found');
    const comps = b.kind === 'agreement' ? exp.interRater.comparisons : exp.comparisons;
    return T.filterSamples({ inputs: exp.inputs, outputs: exp.outputs, evaluations: b.kind === 'agreement' ? [...exp.evaluations.filter((e) => e.trial === 0), ...exp.interRater.alternative.map((a) => ({ ...a, alt: true }))] : exp.evaluations, comparisons: comps, filter: b.filter || {} });
  },
};

const jobRoutes = {
  'POST /api/runs': (b, res) => job(res, (p) => P.runProcess1(p)),
  'POST /api/cluster': (b, res) => job(res, (p) => P.runProcess3(Number(b.k) || 4, p)),
  'POST /api/criteria/review': (b, res) => job(res, (p) => P.runProcess7(p)),
  'POST /api/validation/run': (b, res) => job(res, (p) => P.runProcess9(p)),
  'POST /api/experiments': (b, res) => job(res, (p) => P.runProcess10(b, p)),
  'POST /api/inter-rater': (b, res) => job(res, (p) => P.runProcess11(b.experimentId, b.model, p)),
  'POST /api/uploads': (b, res) => job(res, (p) => P.runProcess15(b.csv, b.name, p)),
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const key = `${req.method} ${url.pathname}`;
  try {
    if (url.pathname.startsWith('/api/jobs/')) {
      const j = P.getJob(url.pathname.split('/').pop());
      return j ? send(res, 200, j) : send(res, 404, { error: 'no such job' });
    }
    if (routes[key]) return send(res, 200, await routes[key](await body(req)));
    if (jobRoutes[key]) return jobRoutes[key](await body(req), res);
    if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not found' });
    let file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file)) file = path.join(PUBLIC, 'index.html');
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    send(res, 400, { error: String(e.message || e) });
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}${process.env.MOCK_MODEL ? ' (MOCK_MODEL)' : ''}`));
