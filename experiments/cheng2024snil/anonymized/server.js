// HTTP server: static front-end + JSON API. One in-memory session per browser tab.
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { listDatasets, tool1Execute } from './lib/data.js';
import { runProcess2, valuesOf } from './lib/pipeline.js';
import { renderOverview, columnDetail } from './lib/overview.js';
import { process4Layout, process5Narrative, process6Chart } from './lib/edits.js';
import { MARKS, AGGS, describeSpec } from './lib/chartspec.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ROOT, 'public');
const SESSIONS_DIR = join(ROOT, 'data', 'sessions');
const PORT = Number(process.env.PORT || 5173);
const sessions = new Map();

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
async function readBody(req) {
  let s = '';
  for await (const c of req) s += c;
  return s ? JSON.parse(s) : {};
}
function getSession(id) {
  const s = sessions.get(id);
  if (!s) throw Object.assign(new Error('unknown session — load a dataset first'), { status: 400 });
  return s;
}
function persist(s) {
  try {
    mkdirSync(SESSIONS_DIR, { recursive: true });
    const { dataset, run, ...rest } = s;
    writeFileSync(join(SESSIONS_DIR, `${s.id}.json`), JSON.stringify({ ...rest, r1: dataset?.r1, question: run?.r6, intent: run?.r7, labels: run && { r9: run.r9, r10: run.r10 } }, null, 1));
  } catch (e) { console.warn('persist failed', e.message); }
}

/** The view model the client needs after any change. */
function viewOf(s) {
  if (!s.current) return { history: [] };
  const { report, layout } = s.current;
  return {
    report: { id: report.id, title: report.title, html: report.html, template: report.template },
    layout,
    sections: report.content.sections.map((x) => ({ id: x.id, heading: x.heading, narrative: x.narrative, spec: x.spec, specText: describeSpec(x.spec), caption: x.caption, captionStale: !!x.captionStale, chartData: { columns: x.chartData.columns, rows: x.chartData.rows.slice(0, 200) } })),
    fields: s.run.r11.columns.map((c) => ({ ...c, values: valuesOf(s.run.r11)[c.name] || null })),
    marks: MARKS,
    aggs: AGGS,
    history: s.history.map((h, i) => ({ index: i, id: h.id, label: h.label, at: h.at, active: h === s.current })),
  };
}

function pushVersion(s, base, out, label) {
  const entry = { id: out.report.id, label, at: new Date().toISOString(), report: out.report, layout: out.layout };
  s.history.push(entry);
  s.current = entry;
  persist(s);
}

const routes = {
  'GET /api/datasets': () => ({ datasets: listDatasets() }),

  // P1: r1 -> [tool_1 execute] -> r2 + r3 + r4 + r5*
  'POST /api/load': async (body) => {
    const id = body.sessionId && sessions.has(body.sessionId) ? body.sessionId : randomUUID();
    const d = tool1Execute(body.r1);
    const s = { id, dataset: { r1: body.r1, ...d }, run: null, current: null, history: [], counters: { r29: 0, r34: 0, r38: 0 } };
    sessions.set(id, s);
    return { sessionId: id, r1: body.r1, r2: { columns: d.r2.columns, rows: d.r2.rows.slice(0, 500), rowCount: d.r2.rows.length }, r3: d.r3, r4: d.r4, r5: d.r5 };
  },

  // P3: r24 + r3 -> [tool_5 translate] -> r26
  'POST /api/overview': async (body) => {
    const s = getSession(body.sessionId);
    return { r26: renderOverview(s.dataset.r3, s.current?.report) };
  },
  // P3: r27 -> [tool_5 extract] -> r28
  'POST /api/column': async (body) => {
    const s = getSession(body.sessionId);
    return { r27: body.r27, r28: columnDetail(body.r27, s.dataset.r3, s.current?.report) };
  },

  // P4: r25 -> [human modify] -> r25_2 -> [tool_5 compose] -> r29
  'POST /api/layout': async (body) => {
    const s = getSession(body.sessionId);
    if (!s.current) throw new Error('generate a report first');
    const n = ++s.counters.r29;
    const out = process4Layout(s.current, body.r25 || [], n === 1 ? 'r29' : `r29.${n}`);
    pushVersion(s, s.current, out, 'layout edit');
    return viewOf(s);
  },

  // P6: r20 -> [human modify] -> r20_2 + r35 -> execute -> translate -> compose -> r38
  'POST /api/chart': async (body) => {
    const s = getSession(body.sessionId);
    if (!s.current) throw new Error('generate a report first');
    const n = ++s.counters.r38;
    const out = process6Chart(s.current, s.run.r11, body.sectionId, body.changes, n === 1 ? 'r38' : `r38.${n}`);
    pushVersion(s, s.current, out, `chart edit (${body.sectionId})`);
    return { ...viewOf(s), r35: out.r35 };
  },

  'POST /api/revert': async (body) => {
    const s = getSession(body.sessionId);
    const h = s.history[body.index];
    if (!h) throw new Error('no such version');
    s.current = h;
    return viewOf(s);
  },
  'POST /api/state': async (body) => viewOf(getSession(body.sessionId)),
};

// Streaming routes (NDJSON): one event per step so the UI can show progress of generative steps.
const streams = {
  // P2: r6 -> ... -> r24 + r25*
  'POST /api/generate': async (body, emit) => {
    const s = getSession(body.sessionId);
    const { r2, r3, r4, r5 } = s.dataset;
    const run = await runProcess2({ r2, r3, r4, r5, r6: body.r6 }, (step, status, payload) => emit({ type: 'step', step, status, ...payload }));
    s.run = run;
    s.history = [];
    s.counters = { r29: 0, r34: 0, r38: 0 };
    pushVersion(s, null, { report: run.r24, layout: run.r25 }, 'generated');
    const { r2: _a, r11, r21, r22, r24, ...rest } = run;
    emit({ type: 'trace', trace: { ...rest, r11: { columns: r11.columns, rowCount: r11.rows.length, filters: r11.filters }, r13: run.r13, r14: run.r14.map(({ svg, ...m }) => m), r21: r21.map((t) => ({ sectionId: t.sectionId, columns: t.columns, rows: t.rows.slice(0, 40) })), r16: run.r16.map(({ fields, ...x }) => x) } });
    emit({ type: 'result', view: viewOf(s) });
  },
  // P5: r18 -> [human modify] -> r18_2 -> extract r30 -> execute r31 -> translate r32 -> [model_3 generate]~ r33 -> compose r34
  'POST /api/narrative': async (body, emit) => {
    const s = getSession(body.sessionId);
    if (!s.current) throw new Error('generate a report first');
    const n = ++s.counters.r34;
    const out = await process5Narrative(s.current, s.run.r11, body.edits || [], n === 1 ? 'r34' : `r34.${n}`, (step, status, output) => emit({ type: 'step', step, status, output }));
    pushVersion(s, s.current, out, `narrative edit (${(body.edits || []).map((e) => e.sectionId).join(', ')})`);
    emit({ type: 'result', view: viewOf(s), r30: out.r30 });
  },
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const key = `${req.method} ${url.pathname}`;
  try {
    if (routes[key]) return send(res, 200, await routes[key](req.method === 'POST' ? await readBody(req) : {}));
    if (streams[key]) {
      const body = await readBody(req);
      res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache' });
      const emit = (o) => res.write(`${JSON.stringify(o)}\n`);
      try { await streams[key](body, emit); } catch (e) { console.error(e); emit({ type: 'error', message: e.message }); }
      return res.end();
    }
    if (req.method === 'GET') {
      const p = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
      const file = join(PUBLIC, p);
      if (file.startsWith(PUBLIC) && existsSync(file)) {
        res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
        return res.end(readFileSync(file));
      }
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(e);
    send(res, e.status || 500, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`Report Studio running at http://localhost:${PORT}`));
