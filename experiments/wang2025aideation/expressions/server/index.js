import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  model1Translate, model2Generate, model3Extract, model4Generate, model5Modify, model6Modify, HttpError,
} from './models.js';
import { searchReferenceImages, downloadReference } from './tools.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const DIRS = { images: path.join(DATA, 'images'), uploads: path.join(DATA, 'uploads'), refs: path.join(DATA, 'refs') };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.json': 'application/json' };
const UPLOAD_EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' };

async function readJson(req, limit = 15 * 1024 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'request too large');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'invalid JSON'); }
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function uploadPath(id) {
  if (!/^[a-f0-9]{16}\.(png|jpg|gif|webp)$/.test(String(id))) throw new HttpError(400, 'bad image id');
  return path.join(DIRS.uploads, id);
}

const routes = {
  // input_image (process 2): store the uploaded file so model_1 can read it.
  'POST /api/upload': async (body) => {
    const m = /^data:(image\/(?:png|jpeg|gif|webp));base64,(.+)$/.exec(body.dataUrl || '');
    if (!m) throw new HttpError(400, 'upload a PNG, JPEG, GIF or WebP image');
    const id = crypto.randomBytes(8).toString('hex') + UPLOAD_EXT[m[1]];
    await writeFile(path.join(DIRS.uploads, id), Buffer.from(m[2], 'base64'));
    return { id, url: `/uploads/${id}` };
  },
  // [model_1 translate]~ : input_image -> image_caption (P2) | reference_image -> reference_caption (P5)
  'POST /api/caption': async (body) => {
    if (body.referenceUrl) {
      const file = await downloadReference(body.referenceUrl, DIRS.refs);
      return { caption: await model1Translate({ imagePath: file, purpose: 'reference' }) };
    }
    return { caption: await model1Translate({ imagePath: uploadPath(body.imageId), purpose: 'input' }) };
  },
  // [model_2 generate]~ (P1, P2, P7)
  'POST /api/generate': async (body) => ({ items: await model2Generate(body) }),
  // [model_5 modify]~ (P5)
  'POST /api/combine': async (body) => ({ items: await model5Modify(body) }),
  // [model_6 modify]~ (P6)
  'POST /api/refine': async (body) => ({ items: await model6Modify(body) }),
  // [model_3 extract] (P1, P2, P5, P6, P7)
  'POST /api/extract': async (body) => ({ keywords: await model3Extract(body) }),
  // [model_4 generate]~ (P1, P2, P5, P6, P7)
  'POST /api/visualize': async (body) => {
    const svg = await model4Generate(body);
    const id = crypto.randomBytes(8).toString('hex') + '.svg';
    await writeFile(path.join(DIRS.images, id), svg);
    return { url: `/images/${id}` };
  },
  // [tool execute] (P4)
  'GET /api/search': async (_body, url) => ({ results: await searchReferenceImages(url.searchParams.get('q')) }),
};

async function serveStatic(res, pathname) {
  let base = PUBLIC;
  let rel = pathname === '/' ? '/index.html' : pathname;
  for (const [prefix, dir] of [['/images/', DIRS.images], ['/uploads/', DIRS.uploads]]) {
    if (rel.startsWith(prefix)) { base = dir; rel = rel.slice(prefix.length - 1); }
  }
  const file = path.normalize(path.join(base, decodeURIComponent(rel)));
  if (!file.startsWith(base + path.sep)) { res.writeHead(403); return res.end(); }
  try {
    const data = await readFile(file);
    const headers = { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' };
    if (path.extname(file) === '.svg') headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'";
    res.writeHead(200, headers);
    res.end(data);
  } catch {
    res.writeHead(404); res.end('not found');
  }
}

export async function createServer() {
  await Promise.all(Object.values(DIRS).map((d) => mkdir(d, { recursive: true })));
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const handler = routes[`${req.method} ${url.pathname}`];
    if (!handler) return serveStatic(res, url.pathname);
    try {
      const body = req.method === 'POST' ? await readJson(req) : {};
      send(res, 200, await handler(body, url));
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(e);
      send(res, status, { error: e.message });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 5173);
  (await createServer()).listen(port, () => console.log(`Idea Studio on http://localhost:${port}`));
}
