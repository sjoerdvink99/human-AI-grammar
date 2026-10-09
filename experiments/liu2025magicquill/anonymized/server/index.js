// Zero-dependency HTTP server: static frontend + one endpoint per model operation.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { model1Generate, model2Extract, model3Modify } from './models.js';
import { validatePoints, validateEditRequest, validateRemoveRequest, validateBox } from './schemas.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

function dims(body) {
  const width = Math.round(Number(body.width));
  const height = Math.round(Number(body.height));
  if (!(width > 0 && height > 0 && width <= 4096 && height <= 4096)) throw new Error('bad image size');
  return { width, height };
}
function request(body) {
  return body.request?.action === 'remove' ? validateRemoveRequest(body.request) : validateEditRequest(body.request);
}

const routes = {
  // process 1: [model_1 generate]~
  '/api/model1/generate': (b) => {
    const { width, height } = dims(b);
    return model1Generate({ image: b.image, annotated: b.annotated, points: validatePoints(b.points, width, height), request: validateEditRequest(b.request), width, height });
  },
  // processes 1 and 3: [model_2 extract]
  '/api/model2/extract': (b) => {
    const { width, height } = dims(b);
    return model2Extract({ image: b.image, annotated: b.annotated, points: validatePoints(b.points, width, height), width, height });
  },
  // processes 1, 2 and 3: [model_3 modify]~
  '/api/model3/modify': (b) => {
    const { width, height } = dims(b);
    const req = request(b);
    const prompt = req.action === 'remove' ? null : String(b.prompt || '').trim().slice(0, 1200);
    if (req.action !== 'remove' && !prompt) throw new Error('edit prompt is empty');
    return model3Modify({ original: b.original, masked: b.masked, mask: b.mask, context: b.context, box: validateBox(b.box, width, height), request: req, prompt });
  },
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'POST' && routes[url.pathname]) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const t0 = Date.now();
      try {
        const result = await routes[url.pathname](body);
        console.log(`${url.pathname} ok ${Date.now() - t0}ms`);
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(result));
      } catch (e) {
        console.error(`${url.pathname} failed: ${e.message}`);
        res.writeHead(422, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e.message }));
      }
      return;
    }
    const file = path.normalize(path.join(root, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!file.startsWith(root)) return res.writeHead(403).end();
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(data);
  } catch {
    res.writeHead(404).end('not found');
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
