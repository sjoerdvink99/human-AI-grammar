import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as ops from './lib/ops.mjs';
import { composePlan, planToMarkdown } from './lib/compose.mjs';
import { createStore } from './lib/store.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC = join(ROOT, 'public');
const store = createStore(process.env.PLANS_FILE || join(ROOT, 'data', 'plans.json'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

// Routes are named after the representation each step produces.
const routes = {
  'POST /api/r2': b => ops.generateQuestions(b),       // process 1: r1 -> [model generate]~ -> r2*
  'POST /api/r4': b => ops.evaluateQuestion(b),        // processes 1 & 3: r3 -> [model evaluate]~ -> r4
  'POST /api/r5': b => ops.generateHypotheses(b),      // process 1: r3_2 -> [model generate]~ -> r5*
  'POST /api/r7': b => ops.generateVariables(b),       // process 1: r3_2+r6_2 -> [model generate]~ -> r7*
  'POST /api/r8': b => ops.generateDatasets(b),        // process 1: r3_2+r6_2+r7_2 -> [model generate]~ -> r8*
  'POST /api/r10': b => ops.evaluateCode(b),           // processes 1 & 4: ... + r9 -> [model evaluate]~ -> r10
  'POST /api/r12': async b => {                        // process 1: [tool compose] -> r12 (saved into r13*)
    const plan = composePlan(b, { id: b.id || randomUUID(), createdAt: new Date().toISOString() });
    await store.save(plan);
    return { r12: plan, markdown: planToMarkdown(plan) };
  },
  'GET /api/r13': async () => ({ r13: (await store.all()).map(p => ({ id: p.id, title: p.title, createdAt: p.createdAt, hypothesis: p.hypothesis, steps: p.analysisSteps.length })) }),
};

async function readBody(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 2e6) throw new ops.ValidationError('Body too large'); }
  return s ? JSON.parse(s) : {};
}

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

export const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    const m = url.pathname.match(/^\/api\/r13\/([\w-]+)(\.md)?$/); // process 2: [human select] -> r14
    if (m && req.method === 'GET') {
      const plan = await store.get(m[1]);
      if (!plan) return send(res, 404, { error: 'Not found' });
      return m[2] ? send(res, 200, planToMarkdown(plan), 'text/markdown') : send(res, 200, { r14: plan });
    }
    if (m && req.method === 'DELETE') { await store.remove(m[1]); return send(res, 200, { ok: true }); }
    const route = routes[`${req.method} ${url.pathname}`];
    if (route) return send(res, 200, await route(req.method === 'POST' ? await readBody(req) : {}));
    if (req.method !== 'GET') return send(res, 404, { error: 'Not found' });
    const path = normalize(join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!path.startsWith(PUBLIC)) return send(res, 403, { error: 'Forbidden' });
    const data = await readFile(path).catch(() => null);
    if (!data) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    console.error(`${req.method} ${url.pathname}:`, e.message);
    send(res, e.status || (e instanceof SyntaxError ? 400 : 502), { error: e.message });
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  server.listen(port, () => console.log(`System X running at http://localhost:${port}`));
}
