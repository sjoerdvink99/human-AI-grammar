// Zero-dependency HTTP server: static frontend + JSON API for model operations.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OPERATIONS } from './lib/operations.js';
import { MODEL_ROLES } from './lib/model.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

async function readBody(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 2_000_000) throw new Error('Body too large');
  }
  return data ? JSON.parse(data) : {};
}

async function serveStatic(res, urlPath) {
  // /lib/* is shared with the browser (schemas + tools); everything else from public/
  const rel = urlPath === '/' ? '/index.html' : urlPath;
  const base = rel.startsWith('/lib/') ? ROOT : join(ROOT, 'public');
  const file = normalize(join(base, rel));
  if (!file.startsWith(base) || (rel.startsWith('/lib/') && !/^\/lib\/(schemas|tools)\.js$/.test(rel))) return send(res, 404, { error: 'Not found' });
  try {
    const buf = await readFile(file);
    send(res, 200, buf, TYPES[extname(file)] || 'application/octet-stream');
  } catch {
    send(res, 404, { error: 'Not found' });
  }
}

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/config') return send(res, 200, { models: MODEL_ROLES });
  const m = url.pathname.match(/^\/api\/(\w+)$/);
  if (m && req.method === 'POST') {
    const op = OPERATIONS[m[1]];
    if (!op) return send(res, 404, { error: `Unknown operation ${m[1]}` });
    const started = Date.now();
    try {
      const result = await op(await readBody(req));
      console.log(`[${m[1]}] ok ${Date.now() - started}ms`);
      return send(res, 200, result);
    } catch (e) {
      console.error(`[${m[1]}] ${e.message}`);
      return send(res, 500, { error: e.message });
    }
  }
  if (req.method === 'GET') return serveStatic(res, url.pathname);
  send(res, 405, { error: 'Method not allowed' });
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`Questionnaire co-designer on http://localhost:${PORT} (model_1=${MODEL_ROLES.model_1}, model_2=${MODEL_ROLES.model_2})`));
}
