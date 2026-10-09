// HTTP server: static frontend + POST /api/model/:op for every [model ...] step.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runOp, OPS } from './src/ops.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PORT = Number(process.env.PORT || 3000);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 2e6) throw new Error('Body too large');
  }
  return data ? JSON.parse(data) : {};
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'POST' && url.pathname.startsWith('/api/model/')) {
      const op = url.pathname.slice('/api/model/'.length);
      if (!OPS[op]) return send(res, 404, { error: `Unknown operation ${op}` });
      const { prompt, params } = await readBody(req);
      const started = Date.now();
      const output = await runOp(op, prompt, params || {});
      console.log(`[model ${op}] ${Date.now() - started} ms`);
      return send(res, 200, { output });
    }
    if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
    const rel = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT)) return send(res, 403, { error: 'Forbidden' });
    const content = await fs.readFile(file).catch(() => null);
    if (!content) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(content);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: e.message || String(e) });
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
