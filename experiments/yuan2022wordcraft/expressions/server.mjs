import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Ops from './lib/operations.mjs';

const PUBLIC = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

export const ROUTES = {
  '/api/opening': Ops.generateOpening,           // process 1
  '/api/continue': Ops.generateContinuations,    // process 2
  '/api/replace': Ops.generateAlternatives,      // process 3
  '/api/elaborate': Ops.generateElaborations,    // process 5
  '/api/rewrite': Ops.generateRewrites,          // process 6
  '/api/custom': Ops.generateCustom,             // process 7
  '/api/suggest': Ops.generateSuggestedRequests, // process 8 (meta prompt)
  '/api/followup': Ops.generateFollowup,         // process 8 (follow-up)
};

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body));
}

async function readBody(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 2_000_000) throw new Error('Request too large');
  }
  return data ? JSON.parse(data) : {};
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && ROUTES[url.pathname]) {
      try {
        const body = await readBody(req);
        if (typeof body.story !== 'string' && url.pathname !== '/api/opening') body.story = String(body.story ?? '');
        const t0 = Date.now();
        const result = await ROUTES[url.pathname](body);
        console.log(`${url.pathname} ${Date.now() - t0}ms`);
        return send(res, 200, result);
      } catch (e) {
        console.error(url.pathname, e.message);
        return send(res, 400, { error: e.message });
      }
    }
    if (req.method === 'GET') {
      const path = normalize(url.pathname === '/' ? '/index.html' : url.pathname);
      if (path.includes('..')) return send(res, 403, 'Forbidden', 'text/plain');
      try {
        const file = await readFile(join(PUBLIC, path));
        return send(res, 200, file, TYPES[extname(path)] || 'application/octet-stream');
      } catch { /* fallthrough */ }
    }
    send(res, 404, 'Not found', 'text/plain');
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createServer().listen(port, () => console.log(`Story editor on http://localhost:${port} (provider: ${process.env.MODEL_PROVIDER || 'claude-cli'})`));
}
