import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { basemap } from './terrain.js';
import { composeConfig, memberConfig, modifyConfig, RunsGraph, PHYSICS } from './compose.js';
import { translateWorkflow } from './workflow.js';
import { Scheduler, RUN_ACTIONS } from './scheduler.js';
import { WrfSim, VARIABLES } from './wrfsim.js';
import {
  extractField, fieldStatistics, windowAggregate, pointSeries, precipFeatures, pca2,
  composeEnsemble, ensembleFields, ensembleStatistics, scenarioProbabilities, STATISTICS,
} from './analysis.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));

export function createApp({ speed = 1 } = {}) {
  const experiments = new Map();
  const runs = new Map();
  const workflows = new Map();
  const ensembles = new Map();
  const graph = new RunsGraph();
  let runCounter = 0, expCounter = 0;

  const summarize = (run) => {
    const d = run.sim.outputs.domains.d01;
    const acc = new Float64Array(d.nx * d.ny);
    for (const f of d.vars.RAIN) for (let i = 0; i < f.length; i++) acc[i] += f[i];
    const t2 = d.vars.T2.reduce((s, f) => s + f.reduce((a, b) => a + b, 0) / f.length, 0) / d.vars.T2.length;
    return {
      mean_accumulated_rain: Math.round((acc.reduce((a, b) => a + b, 0) / acc.length) * 100) / 100,
      max_accumulated_rain: Math.round(Math.max(...acc) * 100) / 100,
      mean_t2: Math.round(t2 * 100) / 100,
    };
  };

  const scheduler = new Scheduler({
    speed,
    onRunComplete: (runId) => graph.attachOutputs(runId, summarize(runs.get(runId))), // tool_1 modify
  });

  const withStatus = (r) => ({ ...r, status: scheduler.status(r.id) });

  function newRun(experimentId, label, config, parent) {
    const run = { id: `r${++runCounter}`, label, experiment: experimentId, parent, config, sim: new WrfSim(config) };
    runs.set(run.id, run);
    scheduler.registerRun(run);
    return run;
  }

  // ---- Process 1
  function launchExperiment(body) {
    const config = composeConfig(body.run_settings, body.domain_regions); // tool_1 compose
    const exp = { id: `e${++expCounter}`, label: body.label?.trim() || `Experiment ${expCounter}`, config, created: new Date().toISOString() };
    const members = Array.from({ length: config.members }, (_, m) =>
      newRun(exp.id, `${exp.label} · m${m + 1}`, memberConfig(config, m + 1), exp.id));
    const workflow = translateWorkflow(config, members.map((r) => r.id)); // tool_1 translate
    workflows.set(workflow.id, workflow);
    members.forEach((r) => (r.workflow = workflow.id));
    exp.workflow = workflow.id;
    experiments.set(exp.id, exp);
    const tasks = scheduler.delegate(workflow); // tool_2 delegate
    graph.addExperiment(exp, members); // tool_1 compose runs_graph
    graph.version += 1;
    return { experiment: exp, workflow, tasks: tasks.length, runs: members.map((r) => r.id) };
  }

  // ---- Process 4
  function branchRun(parentId, edits) {
    const parent = runs.get(parentId);
    if (!parent) throw new Error('select a run (not an experiment) to branch from');
    const { config, diff } = modifyConfig(parent.config, edits); // human modify -> simulation_config_2
    const n = graph.edges.filter((e) => e.source === parentId).length + 1;
    const run = newRun(parent.experiment, `${parent.label} › b${n}`, config, parentId);
    const workflow = translateWorkflow(config, [run.id]); // tool_1 translate
    workflows.set(workflow.id, workflow);
    run.workflow = workflow.id;
    scheduler.delegate(workflow); // tool_2 delegate, then tool_3 execute
    graph.addPendingBranch(parentId, run, diff);
    return { run: run.id, config, diff, workflow };
  }

  function state() {
    return {
      variables: VARIABLES, physics: PHYSICS, actions: RUN_ACTIONS, statistics: STATISTICS,
      graph: graph.toJSON(),
      experiments: [...experiments.values()],
      runs: [...runs.values()].map((r) => {
        const d = r.sim.outputs.domains.d01;
        return {
          id: r.id, label: r.label, experiment: r.experiment, parent: r.parent, config: r.config, workflow: r.workflow,
          status: scheduler.status(r.id), progress: Math.round(scheduler.progress(r.id) * 100) / 100,
          hours: d ? d.times.length : 0, domains: r.config.domains.map((x) => x.id),
        };
      }),
      workflows: [...workflows.values()],
      tasks: [...scheduler.tasks.values()],
      ensembles: [...ensembles.values()].map(({ land, ...e }) => e),
    };
  }

  const runList = () => [...runs.values()].map(withStatus);

  const routes = {
    'GET /api/basemap': () => basemap(),
    'GET /api/state': () => state(),
    'POST /api/experiments': (_q, body) => launchExperiment(body),
    'POST /api/runs/:id/action': (_q, body, p) => {
      const status = scheduler.control(p.id, body.action); // tool_2 execute -> run_status
      if (body.action === 'restart') { const n = graph.nodes.find((x) => x.id === p.id); if (n) n.summary = null; }
      return { run: p.id, action: body.action, status };
    },
    'POST /api/runs/:id/branch': (_q, body, p) => branchRun(p.id, body.config),
    // Process 2
    'GET /api/run-charts': (q) => {
      const fd = extractField(runList(), q.variable || 'RAIN', q.domain || 'd01');
      const stats = fieldStatistics(fd);
      return { variable: fd.variable, domain: fd.domain, runs: fd.rows.map((r, k) => ({ run: r.run, label: r.label, bbox: r.bbox, nx: r.nx, ny: r.ny, land: r.land, stats: stats[k].series })) };
    },
    'GET /api/run-charts/window': (q) => {
      const fd = extractField(runList(), q.variable, q.domain || 'd01');
      return { runs: fd.rows.map((r) => ({ run: r.run, ...windowAggregate(r, fd.variable, Number(q.t0), Number(q.t1)) })) };
    },
    'GET /api/run-charts/point': (q) => {
      const fd = extractField(runList(), q.variable, q.domain || 'd01');
      return { lon: Number(q.lon), lat: Number(q.lat), runs: fd.rows.map((r) => ({ run: r.run, ...(pointSeries(r, Number(q.lon), Number(q.lat)) || { series: null }) })) };
    },
    // Process 5
    'GET /api/similarity': () => {
      const feats = precipFeatures(runList());
      const { coords, explained } = pca2(feats);
      return { explained, runs: coords.map((c, k) => ({ ...c, mean_accumulated: feats[k].mean_accumulated, max_accumulated: feats[k].max_accumulated, hours: feats[k].hours })) };
    },
    // Process 6
    'POST /api/ensembles': (_q, body) => {
      const members = (body.members || []).map((id) => {
        const r = runs.get(id);
        if (!r) throw new Error(`${id} is not a run`);
        return withStatus(r);
      });
      const ens = composeEnsemble(members, body.name);
      ensembles.set(ens.id, ens);
      return ens;
    },
    // Process 7
    'POST /api/ensembles/:id/statistics': (_q, body, p) => {
      const ens = ensembles.get(p.id);
      if (!ens) throw new Error('unknown ensemble');
      const fields = ensembleFields(ens, runs, body.variable, body.accumulate);
      const stats = ensembleStatistics(fields, body);
      const stamps = fields.members.map((m) => ({ run: m.run, frames: m.frames.map((f) => Array.from(f, (x) => Math.round(x * 10) / 10)) }));
      return { ensemble: ens, ...stats, members: stamps };
    },
    // Process 8
    'POST /api/ensembles/:id/scenario': (_q, body, p) => {
      const ens = ensembles.get(p.id);
      if (!ens) throw new Error('unknown ensemble');
      const fields = ensembleFields(ens, runs, body.variable, body.accumulate);
      return { ensemble: ens, ...scenarioProbabilities(fields, body) };
    },
  };

  function match(method, path) {
    for (const [key, fn] of Object.entries(routes)) {
      const [m, pattern] = key.split(' ');
      if (m !== method) continue;
      const a = pattern.split('/'), b = path.split('/');
      if (a.length !== b.length) continue;
      const params = {};
      if (a.every((seg, i) => (seg.startsWith(':') ? ((params[seg.slice(1)] = decodeURIComponent(b[i])), true) : seg === b[i]))) return { fn, params };
    }
    return null;
  }

  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) {
      const m = match(req.method, url.pathname);
      if (!m) { res.writeHead(404).end(JSON.stringify({ error: 'not found' })); return; }
      let body = {};
      if (req.method === 'POST') {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        try { body = raw ? JSON.parse(raw) : {}; } catch { res.writeHead(400).end(JSON.stringify({ error: 'invalid JSON' })); return; }
      }
      try {
        const out = m.fn(Object.fromEntries(url.searchParams), body, m.params);
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
      } catch (err) {
        res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: err.message }));
      }
      return;
    }
    const file = normalize(join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!file.startsWith(PUBLIC)) { res.writeHead(403).end(); return; }
    try {
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(data);
    } catch { res.writeHead(404).end('not found'); }
  });

  return { server, scheduler, routes, runs, graph };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 5173);
  createApp().server.listen(port, () => console.log(`System X running on http://localhost:${port}`));
}
