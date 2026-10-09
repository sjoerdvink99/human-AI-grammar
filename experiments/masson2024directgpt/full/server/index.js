import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runOperation } from './model.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const PORT = Number(process.env.PORT || 5178);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type + '; charset=utf-8' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

async function readBody(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 2_000_000) throw new Error('Body too large');
  }
  return JSON.parse(data || '{}');
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'POST' && url.pathname === '/api/model') {
      const { op, prompt } = await readBody(req);
      const started = Date.now();
      try {
        const output = await runOperation(op, prompt);
        console.log(`[model] ${op} ok in ${Date.now() - started}ms`);
        return send(res, 200, { output });
      } catch (e) {
        console.error(`[model] ${op} failed: ${e.message}`);
        return send(res, 502, { error: e.message });
      }
    }
    if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
    const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '') || 'index.html';
    const path = join(PUBLIC, rel);
    if (!path.startsWith(PUBLIC)) return send(res, 403, { error: 'Forbidden' });
    const file = await readFile(path).catch(() => null);
    if (!file) return send(res, 404, 'Not found', 'text/plain');
    res.writeHead(200, { 'Content-Type': (TYPES[extname(path)] || 'application/octet-stream') + '; charset=utf-8' });
    res.end(file);
  } catch (e) {
    send(res, 500, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
