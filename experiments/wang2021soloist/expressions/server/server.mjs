// Dependency-free backend: static files, project persistence, and the model endpoint.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel, providerInfo } from './model.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, '..', 'web', 'dist');
const DATA = path.join(ROOT, '..', 'data');
const PORT = Number(process.env.PORT || 8787);

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon',
};

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readBody(req, limit = 20 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error('body too large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

const safeKey = (k) => String(k).replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 200);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/model/info' && req.method === 'GET') {
      return send(res, 200, providerInfo());
    }
    if (url.pathname === '/api/model' && req.method === 'POST') {
      const { op, input } = await readBody(req);
      const output = await callModel(op, input);
      return send(res, 200, { output });
    }
    const m = url.pathname.match(/^\/api\/project\/(.+)$/);
    if (m) {
      const file = path.join(DATA, safeKey(decodeURIComponent(m[1])) + '.json');
      if (req.method === 'GET') {
        try { return send(res, 200, await fs.readFile(file, 'utf8')); }
        catch { return send(res, 404, { error: 'not found' }); }
      }
      if (req.method === 'PUT') {
        const body = await readBody(req);
        await fs.mkdir(DATA, { recursive: true });
        await fs.writeFile(file, JSON.stringify(body));
        return send(res, 200, { ok: true });
      }
    }
    // static
    let p = path.join(DIST, path.normalize(url.pathname).replace(/^(\.\.[/\\])+/, ''));
    if (!p.startsWith(DIST)) return send(res, 403, { error: 'forbidden' });
    try {
      const st = await fs.stat(p);
      if (st.isDirectory()) p = path.join(p, 'index.html');
    } catch { p = path.join(DIST, 'index.html'); }
    const data = await fs.readFile(p);
    return send(res, 200, data, MIME[path.extname(p)] || 'application/octet-stream');
  } catch (err) {
    console.error(err);
    return send(res, 500, { error: String(err.message || err) });
  }
});

server.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
