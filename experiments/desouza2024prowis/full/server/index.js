// tool_1 — web-based visual analytics and simulation management system (HTTP API + static UI).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.js';
import { WorkflowManager } from './tool2/workflowManager.js';
import { composeSimulationConfig, translateToWorkflow, ValidationError } from './tool1/config.js';
import { extractFieldData, computeFieldStatistics, listOutputs, SPATIAL_AGGS, TEMPORAL_AGGS } from './tool1/extract.js';
import { compareRuns, FEATURE_NAMES } from './tool1/compare.js';
import { composeEnsemble, buildEnsembleFields, fieldsSummary, ensembleStatistics, scenarioProbabilities, ENSEMBLE_STATS } from './tool1/ensemble.js';
import { REGION, OPTIONS, VARIABLES } from '../shared/region.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function createApp({ dataDir = path.join(ROOT, 'data'), msPerHour, msPerPrepStep, failProb } = {}) {
  const store = new Store(dataDir);
  const wm = new WorkflowManager(store, {
    msPerHour: msPerHour ?? Number(process.env.MS_PER_HOUR ?? 600),
    msPerPrepStep: msPerPrepStep ?? Number(process.env.MS_PER_PREP_STEP ?? 800),
    failProb: failProb ?? Number(process.env.FAIL_PROB ?? 0.15),
  });
  wm.recover();

  // process 1 / process 4: compose config → translate workflow → delegate tasks → add to runs graph → execute
  function launch(body) {
    const parent = body.parentId ? store.run(body.parentId) : null;
    if (body.parentId && !parent) throw new ValidationError(`unknown parent run ${body.parentId}`);
    const id = store.nextRunId();
    const config = composeSimulationConfig(body.run_settings, body.domain_regions, { id, parentId: parent ? parent.config.id : null, name: body.name });
    const candidates = [parent, ...store.runs().filter((r) => r !== parent)].filter(Boolean);
    const workflow = translateToWorkflow(config, candidates);
    store.addRun(config, workflow);
    wm.delegate(id);
    wm.start(id);
    return store.run(id);
  }

  const routes = [
    ['GET', /^\/api\/meta$/, () => ({ region: REGION, options: OPTIONS, variables: VARIABLES, spatialAggs: SPATIAL_AGGS, temporalAggs: TEMPORAL_AGGS, ensembleStats: ENSEMBLE_STATS, featureNames: FEATURE_NAMES })],
    ['GET', /^\/api\/runs$/, () => store.runsGraph()],
    ['POST', /^\/api\/runs$/, (m, q, body) => launch(body)],
    ['GET', /^\/api\/runs\/(\w+)$/, ([, id]) => {
      const r = store.run(id); if (!r) throw notFound();
      return { ...r, outputs: Object.fromEntries(r.config.domains.map((d) => [d.id, listOutputs(dataDir, id, d.id).length])) };
    }],
    ['POST', /^\/api\/runs\/(\w+)\/action$/, ([, id], q, body) => {
      if (!store.run(id)) throw notFound();
      try { return { status: wm.execute(id, body.action) }; } catch (e) { throw new ValidationError(e.message); }
    }],
    ['GET', /^\/api\/runs\/(\w+)\/stats$/, ([, id], q) => {
      const r = store.run(id); if (!r) throw notFound();
      const domain = q.get('domain') || 'd01';
      if (!r.config.domains.find((d) => d.id === domain)) throw new ValidationError('unknown domain');
      const fd = extractFieldData(dataDir, id, domain, q.get('var') || 'PRECIP');
      const num = (k) => (q.has(k) && q.get(k) !== '' ? Number(q.get(k)) : null);
      const point = q.has('pi') ? { i: num('pi'), j: num('pj') } : null;
      return { status: r.status, ...computeFieldStatistics(fd, { spatialAgg: q.get('spatialAgg'), temporalAgg: q.get('temporalAgg'), t0: num('t0'), t1: num('t1'), point }) };
    }],
    ['GET', /^\/api\/compare$/, () => compareRuns(store)],
    ['GET', /^\/api\/ensembles$/, () => Object.values(store.state.ensembles)],
    ['POST', /^\/api\/ensembles$/, (m, q, body) => { try { return composeEnsemble(store, body); } catch (e) { throw new ValidationError(e.message); } }],
    ['DELETE', /^\/api\/ensembles\/(\w+)$/, ([, id]) => { delete store.state.ensembles[id]; store.save(); return { ok: true }; }],
    ['GET', /^\/api\/ensembles\/(\w+)\/fields$/, ([, id], q) => fieldsSummary(ensFields(id, q.get('var')))],
    ['GET', /^\/api\/ensembles\/(\w+)\/stats$/, ([, id], q) => {
      const num = (k) => (q.has(k) && q.get(k) !== '' ? Number(q.get(k)) : null);
      return ensembleStatistics(ensFields(id, q.get('var')), { statistic: q.get('statistic'), windowAgg: q.get('windowAgg'), t0: num('t0'), t1: num('t1') });
    }],
    ['POST', /^\/api\/ensembles\/(\w+)\/scenario$/, ([, id], q, body) => {
      try { return scenarioProbabilities(ensFields(id, body.var), body, { timeIndex: body.timeIndex ?? null }); } catch (e) { throw new ValidationError(e.message); }
    }],
  ];

  function ensFields(id, variable = 'PRECIP') {
    const ens = store.state.ensembles[id]; if (!ens) throw notFound();
    if (!VARIABLES[variable]) throw new ValidationError('unknown variable');
    try { return buildEnsembleFields(store, ens, variable); } catch (e) { throw new ValidationError(e.message); }
  }
  function notFound() { return Object.assign(new Error('not found'), { status: 404 }); }

  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };
  function serveStatic(urlPath, res) {
    let base = path.join(ROOT, 'public'), rel = urlPath;
    if (urlPath.startsWith('/shared/')) { base = path.join(ROOT, 'shared'); rel = urlPath.slice('/shared'.length); }
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(base, rel));
    if (!file.startsWith(base) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith('/api/')) return serveStatic(url.pathname, res);
    const route = routes.find(([m, re]) => m === req.method && re.test(url.pathname));
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (!route) return send(404, { error: 'no such endpoint' });
    try {
      let body = {};
      if (req.method === 'POST') {
        let raw = ''; for await (const c of req) raw += c;
        body = raw ? JSON.parse(raw) : {};
      }
      send(200, await route[2](url.pathname.match(route[1]), url.searchParams, body));
    } catch (e) {
      const code = e.status || (e instanceof ValidationError || e instanceof SyntaxError ? 400 : 500);
      if (code === 500) console.error(e);
      send(code, { error: e.message });
    }
  });
  return { server, store, wm };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 5173);
  const { server, store } = createApp();
  server.listen(port, () => console.log(`System X running at http://localhost:${port}`));
  const stop = () => { store.saveNow(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
