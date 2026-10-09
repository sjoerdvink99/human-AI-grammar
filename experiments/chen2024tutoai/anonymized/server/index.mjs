// Zero-dependency HTTP server: static files + model-step API.
import http from 'node:http';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractEntities, selectEffects, extractSegments, groundSegments } from './models.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UPLOADS = path.join(ROOT, 'uploads');
const PORT = Number(process.env.PORT || 5173);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 30e6) throw Object.assign(new Error('payload too large'), { status: 413 }); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
const send = (res, status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

async function figurePath(figureId) {
  if (!/^[a-f0-9]{16}\.(png|jpg|webp|gif)$/.test(figureId || '')) throw Object.assign(new Error('unknown figure'), { status: 400 });
  const p = path.join(UPLOADS, figureId);
  await stat(p).catch(() => { throw Object.assign(new Error('figure not uploaded'), { status: 404 }); });
  return p;
}
const needText = (s) => { if (typeof s !== 'string' || !s.trim()) throw Object.assign(new Error('narration is required'), { status: 400 }); return s.trim(); };

const routes = {
  // r1 upload
  'POST /api/figure': async (b) => {
    const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/.exec(b.dataUrl || '');
    if (!m) throw Object.assign(new Error('expected a PNG, JPEG, WebP or GIF data URL'), { status: 400 });
    const buf = Buffer.from(m[2], 'base64');
    const id = createHash('sha256').update(buf).digest('hex').slice(0, 16) + EXT[m[1]];
    await mkdir(UPLOADS, { recursive: true });
    await writeFile(path.join(UPLOADS, id), buf);
    return { figureId: id };
  },
  // process 1
  'POST /api/extract-entities': async (b) => ({ entities: await extractEntities({ imagePath: await figurePath(b.figureId), narration: needText(b.narration) }) }),
  'POST /api/select-effects': async (b) => ({ choices: await selectEffects({ imagePath: await figurePath(b.figureId), narration: needText(b.narration), entities: b.entities || [] }) }),
  // process 2
  'POST /api/extract-segments': async (b) => ({ segments: await extractSegments({ imagePath: await figurePath(b.figureId), narration: needText(b.narration) }) }),
  'POST /api/ground-segments': async (b) => ({
    regions: await groundSegments({ imagePath: await figurePath(b.figureId), narration: needText(b.narration), segments: b.segments || [], width: Number(b.width) || 1000, height: Number(b.height) || 1000 }),
  }),
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const key = `${req.method} ${url.pathname}`;
  try {
    if (routes[key]) {
      const t0 = Date.now();
      const out = await routes[key](await body(req));
      console.log(`${key} ${Date.now() - t0}ms`);
      return send(res, 200, out);
    }
    if (req.method !== 'GET') return send(res, 404, { error: 'not found' });
    let rel = url.pathname === '/' ? '/public/index.html' : url.pathname;
    if (!rel.startsWith('/public/') && !rel.startsWith('/shared/')) rel = '/public' + rel;
    const file = path.join(ROOT, path.normalize(rel));
    if (!file.startsWith(ROOT)) return send(res, 403, { error: 'forbidden' });
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'EISDIR') return send(res, 404, { error: 'not found' });
    console.error(key, e.message);
    send(res, e.status || 500, { error: e.message });
  }
});
server.listen(PORT, () => console.log(`Figure Narrator on http://localhost:${PORT}`));
