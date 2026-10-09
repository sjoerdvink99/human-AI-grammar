// HTTP server: static frontend + one JSON endpoint per process.
import http from 'node:http';
import { readFile, appendFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from './lib/processes.mjs';
import { selectDoc, matchDocs } from './lib/tools.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC = join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3000);

const routes = {
  '/api/p1': P.p1, // + process 4 (tool_3 match)
  '/api/p2': P.p2,
  '/api/p5': async ({ keyword, keywords }) => ({ r16: selectDoc(matchDocs(keywords || [keyword]), keyword) }),
  '/api/p6': P.p6,
  '/api/p7': P.p7,
  '/api/p8': P.p8,
  '/api/p10': P.p10,
  '/api/followup': P.followup, // processes 12, 13, 23
  '/api/p14': async ({ cardId, rating, comment }) => { // human evaluate -> r58
    if (!['up', 'down'].includes(rating)) throw Object.assign(new Error('rating must be up or down'), { status: 400 });
    const r58 = { cardId: String(cardId || ''), rating, comment: String(comment || '').slice(0, 2000), at: new Date().toISOString() };
    await mkdir(join(ROOT, 'data'), { recursive: true });
    await appendFile(join(ROOT, 'data', 'evaluations.jsonl'), JSON.stringify(r58) + '\n');
    return { r58 };
  },
  '/api/p15': P.p15,
  '/api/p16': P.p16,
  '/api/p17': P.p17,
  '/api/p18': P.p18,
  '/api/p19': P.p19,
  '/api/p20': P.p20,
  '/api/p21': P.p21,
  '/api/p22': P.p22,
};

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'POST' && routes[url.pathname]) {
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 1e6) throw Object.assign(new Error('too large'), { status: 413 }); }
      const input = body ? JSON.parse(body) : {};
      const t0 = Date.now();
      const out = await routes[url.pathname](input);
      console.log(`${url.pathname} ${Date.now() - t0}ms`);
      return send(res, 200, out);
    }
    if (req.method === 'GET') {
      const rel = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
      const file = join(PUBLIC, rel);
      if (!file.startsWith(PUBLIC)) return send(res, 403, { error: 'forbidden' });
      const data = await readFile(file).catch(() => null);
      if (!data) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
      return res.end(data);
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(url.pathname, e.message);
    send(res, e.status || 500, { error: e.message });
  }
});

function send(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(obj));
}

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}${process.env.MOCK_MODEL ? ' (mock model)' : ''}`));
