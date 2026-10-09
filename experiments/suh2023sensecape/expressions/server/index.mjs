// HTTP server: POST /api/model/:op runs one model operation; serves the built app from dist/.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel, MODEL_ROLES } from './llm.mjs';
import { OPERATIONS } from './operations.mjs';

const PORT = Number(process.env.PORT || 8787);
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    let b = '';
    req.on('data', (d) => (b += d));
    req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/health') return send(res, 200, { ok: true, models: MODEL_ROLES });

  const m = url.pathname.match(/^\/api\/model\/(\w+)$/);
  if (m && req.method === 'POST') {
    const op = OPERATIONS[m[1]];
    if (!op) return send(res, 404, { error: `Unknown operation ${m[1]}` });
    try {
      const input = await readBody(req);
      const composed = op.compose(input);
      const t0 = Date.now();
      const out = await callModel(composed);
      const result = op.validate(out, input);
      console.log(`[${m[1]}] ${composed.role} ${Date.now() - t0}ms`);
      return send(res, 200, result);
    } catch (e) {
      console.error(`[${m[1]}]`, e.message);
      return send(res, 500, { error: e.message });
    }
  }

  // static files
  let file = path.join(DIST, url.pathname === '/' ? 'index.html' : url.pathname);
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  if (!fs.existsSync(file)) return send(res, 404, { error: 'Run `npm run build` first, or use `npm run dev`.' });
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

server.listen(PORT, () => console.log(`API on http://localhost:${PORT} (models: ${JSON.stringify(MODEL_ROLES)})`));
