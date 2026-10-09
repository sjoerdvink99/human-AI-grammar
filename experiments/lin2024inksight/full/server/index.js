// Zero-dependency HTTP server: static files + the two [model modify] endpoints.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { polishDocumentation, polishComparisons } from './prompts.js';
import { providerName } from './model.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 5173);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};

async function readBody(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1e6) throw new Error('body too large');
  }
  return JSON.parse(body || '{}');
}

function send(res, status, data, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(data) : data);
}

const routes = {
  'POST /api/documentation': async (body) => polishDocumentation(body),
  'POST /api/comparisons': async (body) => polishComparisons(body),
  'GET /api/info': async () => ({ provider: providerName() }),
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const route = routes[`${req.method} ${url.pathname}`];
  try {
    if (route) {
      const body = req.method === 'POST' ? await readBody(req) : {};
      const t0 = Date.now();
      const out = await route(body);
      if (req.method === 'POST') console.log(`${url.pathname} ${out.source} ${Date.now() - t0}ms${out.warning ? ` (${out.warning})` : ''}`);
      return send(res, 200, out);
    }
    if (req.method !== 'GET') return send(res, 405, { error: 'method not allowed' });
    let path = url.pathname === '/' ? '/public/index.html' : url.pathname;
    if (!path.startsWith('/public/') && !path.startsWith('/shared/')) path = '/public' + path;
    const file = normalize(join(ROOT, path));
    if (![join(ROOT, 'public'), join(ROOT, 'shared')].some((d) => file.startsWith(d + '/'))) return send(res, 403, 'forbidden', 'text/plain');
    const data = await readFile(file);
    send(res, 200, data, MIME[extname(file)] || 'application/octet-stream');
  } catch (e) {
    if (e.code === 'ENOENT') return send(res, 404, 'not found', 'text/plain');
    console.error(e);
    send(res, 500, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}  (model: ${providerName()})`));
