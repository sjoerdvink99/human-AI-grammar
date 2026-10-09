import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handlers } from './server/api.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PORT = Number(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/') && req.method === 'POST') {
      const op = url.pathname.slice(5);
      const handler = Object.hasOwn(handlers, op) ? handlers[op] : null;
      if (!handler) return send(res, 404, { error: 'Unknown operation' });
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 1e6) return send(res, 413, { error: 'Body too large' }); }
      const t0 = Date.now();
      const result = await handler(JSON.parse(body || '{}'));
      console.log(`[api] ${op} ${Date.now() - t0}ms`);
      return send(res, 200, result);
    }
    const rel = path.normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '') || 'index.html';
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT)) return send(res, 403, { error: 'Forbidden' });
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  } catch (e) {
    const err = /** @type {any} */ (e);
    if (err.code === 'ENOENT' || err.code === 'EISDIR') return send(res, 404, { error: 'Not found' });
    console.error('[api] error', err.message);
    send(res, err.status || 500, { error: err.message || 'Server error' });
  }
});

function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}${process.env.MOCK_MODEL ? ' (mock model)' : ''}`));
