import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import * as P from './src/processes.js';
import * as S from './src/schemas.js';
import { selectBest } from './src/tools.js';
import * as store from './src/store.js';

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = new URL('./public/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const routes = {
  'GET /api/library': () => store.load(),
  'PUT /api/library/prompts': b => { const d = store.load(); d.prompts = b.prompts.map(x => S.text(x, 'prompt')); store.save(d); return d; },
  'PUT /api/library/strategies': b => { const d = store.load(); d.strategies = b.strategies.map((x, i) => ({ id: x.id || `s${Date.now()}${i}`, ...S.strategy(x) })); store.save(d); return d; },

  // P1 / P2: [model_1 modify] r1 + r3 -> r4, r1 + r11 -> r12
  'POST /api/modify': async b => ({ rewritten: await P.rewriteWithStrategy(b.prompt, b.strategy) }),
  // [model_3 generate] (target) r4->r5, r12->r13, r21->r22, r24->r25
  'POST /api/target': async b => ({ response: await P.targetGenerate(b.prompt) }),
  // [model_2 evaluate] r4+r5->r6, r12+r13->r14
  'POST /api/judge': async b => ({ verdict: await P.judgeVerdict(b.prompt, b.response) }),
  // P2: [model_1 generate] r1+r7+r8 -> r9
  'POST /api/p2/candidates': async b => P.generateCandidates(b.prompt, b.objective, b.family),
  // P2: [model_2 evaluate] r1+r7+r9 -> r10*
  'POST /api/p2/score': async b => ({ scores: await P.scoreCandidates(b.prompt, b.objective, { candidates: b.candidates }) }),
  // P2: [tool select] r10* -> r11
  'POST /api/p2/select': b => selectBest(S.candidates({ candidates: b.candidates }).candidates, S.scores({ scores: b.scores }, b.candidates.length)),
  // P3: [model_1 modify] r16+r17+r18* -> r19*
  'POST /api/p3/modify': async b => ({ variants: await P.batchRewrite(b.goal, b.config, b.prompts) }),
  // P5: [model_4 generate] r16+r20 -> r23*
  'POST /api/p5/suggest': async b => ({ suggestions: await P.suggestAlternatives(b.goal, b.variant) }),
};

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'content-type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const handler = routes[`${req.method} ${url.pathname}`];
  if (handler) {
    try {
      let raw = '';
      for await (const c of req) raw += c;
      const result = await handler(raw ? JSON.parse(raw) : {});
      return send(res, 200, result);
    } catch (e) {
      console.error(url.pathname, e.message);
      return send(res, 400, { error: e.message });
    }
  }
  if (req.method !== 'GET') return send(res, 404, { error: 'not found' });
  const rel = normalize(url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
  if (rel.startsWith('..')) return send(res, 403, 'forbidden', 'text/plain');
  try { send(res, 200, await readFile(join(PUBLIC, rel)), TYPES[extname(rel)] || 'application/octet-stream'); }
  catch { send(res, 404, 'not found', 'text/plain'); }
});

server.listen(PORT, () => console.log(`Prompt Rewrite Workbench on http://localhost:${PORT}`));
