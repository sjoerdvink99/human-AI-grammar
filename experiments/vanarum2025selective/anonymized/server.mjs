import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { operations, ValidationError } from './src/operations.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function readBody(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 1e6) throw new ValidationError('Request too large');
  }
  try { return JSON.parse(data || '{}'); } catch { throw new ValidationError('Invalid JSON'); }
}

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
    const op = operations[url.pathname.slice(5)];
    if (!op) return send(res, 404, { error: 'Unknown operation' });
    try {
      const result = await op(await readBody(req));
      return send(res, 200, result);
    } catch (e) {
      const status = e instanceof ValidationError ? 400 : 502;
      console.error(`[${url.pathname}]`, e.message);
      return send(res, status, { error: e.message });
    }
  }
  if (req.method === 'GET') {
    const path = normalize(url.pathname === '/' ? '/index.html' : url.pathname);
    if (path.includes('..')) return send(res, 400, 'Bad path', 'text/plain');
    try {
      return send(res, 200, await readFile(join(root, path)), types[extname(path)] || 'text/plain');
    } catch { return send(res, 404, 'Not found', 'text/plain'); }
  }
  send(res, 405, { error: 'Method not allowed' });
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  server.listen(port, () => console.log(`System X running at http://localhost:${port} (provider: ${process.env.MODEL_PROVIDER || 'claude'})`));
}
