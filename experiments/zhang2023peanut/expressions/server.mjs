// System X backend: static files + model endpoints + per-video annotation persistence.
import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractObjects, assignSounds, evaluateGrounding, trainGrounding, loadGroundingParameters, resetGroundingParameters } from './lib/models.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const PORT = Number(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

const routes = {
  'POST /api/extract': (b) => extractObjects(b),          // model_1 extract
  'POST /api/assign': (b) => assignSounds(b),             // model_2 assign
  'POST /api/evaluate': (b) => evaluateGrounding(b),      // model_3 evaluate
  'POST /api/train': (b) => trainGrounding(b),            // model_3 train
  'GET /api/grounding-parameters': () => loadGroundingParameters(),
  'POST /api/grounding-parameters/reset': () => resetGroundingParameters(),
};

const safeKey = (k) => String(k).replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 120);

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const s = Buffer.concat(chunks).toString('utf8');
  return s ? JSON.parse(s) : {};
}
function send(res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    const key = `${req.method} ${url.pathname}`;
    if (routes[key]) {
      const body = req.method === 'POST' ? await readBody(req) : {};
      const t0 = Date.now();
      const out = await routes[key](body);
      console.log(key, `${Date.now() - t0}ms`);
      return send(res, 200, out);
    }
    const pm = url.pathname.match(/^\/api\/projects\/([^/]+)$/);
    if (pm) {
      const file = path.join(DATA, 'projects', safeKey(decodeURIComponent(pm[1])) + '.json');
      if (req.method === 'GET') {
        try { return send(res, 200, JSON.parse(await readFile(file, 'utf8'))); } catch { return send(res, 200, null); }
      }
      if (req.method === 'PUT') {
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, JSON.stringify(await readBody(req)));
        return send(res, 200, { ok: true });
      }
    }
    if (req.method !== 'GET') return send(res, 404, { error: 'not found' });
    const rel = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC)) return send(res, 403, { error: 'forbidden' });
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    if (e.code === 'ENOENT') return send(res, 404, { error: 'not found' });
    console.error(e);
    send(res, 500, { error: e.message });
  }
});
server.requestTimeout = 0;
server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
