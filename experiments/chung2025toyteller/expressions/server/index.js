import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STEPS } from './steps.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    const m = url.pathname.match(/^\/api\/step\/(\w+)$/);
    if (m && req.method === 'POST') {
      const fn = Object.hasOwn(STEPS, m[1]) ? STEPS[m[1]] : null;
      if (!fn) return send(res, 404, { error: `unknown step ${m[1]}` });
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > 2e6) return send(res, 413, { error: 'too large' }); }
      const t0 = Date.now();
      const out = await fn(JSON.parse(raw || '{}'));
      console.log(`step ${m[1]} ok in ${Date.now() - t0} ms`);
      return send(res, 200, out);
    }
    const path = normalize(url.pathname === '/' ? '/index.html' : url.pathname);
    if (path.includes('..')) return send(res, 400, 'bad path', 'text/plain');
    const data = await readFile(join(ROOT, path));
    send(res, 200, data, TYPES[extname(path)] || 'application/octet-stream');
  } catch (e) {
    if (e.code === 'ENOENT') return send(res, 404, 'not found', 'text/plain');
    console.error(url.pathname, e.message);
    send(res, 500, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
