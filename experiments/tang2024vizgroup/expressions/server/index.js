// HTTP server: static frontend, JSON API, Server-Sent Events for live state.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Engine } from './engine.js';
import { llmStats } from './llm.js';
import { EXERCISES } from './exercises.js';

const PORT = Number(process.env.PORT || 5173);
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

const clients = new Set();
let pending = null;
function broadcast() {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    const data = `event: state\ndata: ${JSON.stringify({ ...engine.snapshot(), llm: llmStats })}\n\n`;
    for (const res of clients) res.write(data);
  }, 150);
}
const engine = new Engine({ onChange: broadcast });

// clock
const TICK_MS = 500;
setInterval(() => {
  const c = engine.state.clock;
  if (c.playing) engine.advance(c.speed * (TICK_MS / 1000));
}, TICK_MS);

async function body(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 1e6) throw new Error('body too large'); }
  return raw ? JSON.parse(raw) : {};
}
function json(res, code, obj) { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); }

const routes = {
  'GET /api/state': () => ({ ...engine.snapshot(), llm: llmStats }),
  'GET /api/exercises': () => EXERCISES.map(({ tests, ...e }) => ({ ...e, tests: tests.map((t) => t.name) })),
  'POST /api/clock': ({ action, speed, t }) => {
    const c = engine.state.clock;
    if (action === 'play') c.playing = true;
    else if (action === 'pause') c.playing = false;
    else if (action === 'step') engine.advance(Number(t) || 1);
    else if (action === 'end') engine.advance(c.end - c.t);
    else if (action === 'reset') engine.reset();
    if (speed) c.speed = Math.min(5, Math.max(0.1, Number(speed)));
    broadcast();
    return c;
  },
  'POST /api/events': (b) => { engine.addLiveEvent(b); return { ok: true }; },
  'POST /api/summaries/regenerate': ({ groupIds }) => { engine.regenerateSummaries(groupIds).catch(() => {}); return { started: true }; },
  'POST /api/topics/recluster': () => { engine.runTopics().catch(() => {}); return { started: true }; },
  'POST /api/history/analyze': () => { engine.runHistoricAnalysis().catch(() => {}); return { started: true }; },
  'POST /api/suggestions/interaction': (focus) => engine.suggestFromInteraction(focus),
  'POST /api/notifications/active': ({ config, suggestionId }) => engine.activate(config, suggestionId),
  'POST /api/notifications/manual': ({ config }) => engine.createManual(config),
  'POST /api/notifications/delete': ({ id }) => { engine.remove(id); return { ok: true }; },
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/stream') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(`event: state\ndata: ${JSON.stringify({ ...engine.snapshot(), llm: llmStats })}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    const route = routes[`${req.method} ${url.pathname}`];
    if (route) return json(res, 200, await route(req.method === 'POST' ? await body(req) : {}));
    if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'not found' });
    const rel = normalize(url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
    if (rel.startsWith('..')) return json(res, 403, { error: 'forbidden' });
    const file = join(PUBLIC, rel);
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    if (e.code === 'ENOENT') return json(res, 404, { error: 'not found' });
    json(res, e.status || 500, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}  (LLM provider: ${llmStats.provider}, model: ${llmStats.model})`));
