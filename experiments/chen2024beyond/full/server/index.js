import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runProcess1, recommendDesign, generateMaterial } from './pipeline.js';

const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };

async function readJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1_000_000) throw new Error('Request too large');
  }
  return body ? JSON.parse(body) : {};
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

const routes = {
  // Process 1: streams each representation as NDJSON lines {step, data} so the UI can show progress.
  'POST /api/analogies': async (req, res) => {
    const input = await readJson(req);
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache' });
    const emit = (step, data) => res.write(`${JSON.stringify({ step, data })}\n`);
    try {
      await runProcess1(input, emit);
      emit('done', null);
    } catch (e) {
      emit('error', e.message);
    }
    res.end();
  },
  // Process 3, step 1
  'POST /api/design': async (req, res) => {
    const { chosen_analogy } = await readJson(req);
    sendJson(res, 200, await recommendDesign(chosen_analogy));
  },
  // Process 3, model_2 step (one material per request so items load and regenerate independently)
  'POST /api/material': async (req, res) => {
    const { image_prompt } = await readJson(req);
    sendJson(res, 200, await generateMaterial(image_prompt));
  },
  'GET /api/health': async (_req, res) => sendJson(res, 200, { ok: true }),
};

async function serveStatic(req, res) {
  const url = new URL(req.url, 'http://x');
  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: 'Forbidden' });
  try {
    const content = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(content);
  } catch {
    sendJson(res, 404, { error: 'Not found' });
  }
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const key = `${req.method} ${new URL(req.url, 'http://x').pathname}`;
    const handler = routes[key];
    try {
      if (handler) await handler(req, res);
      else if (req.method === 'GET') await serveStatic(req, res);
      else sendJson(res, 404, { error: 'Not found' });
    } catch (e) {
      console.error(key, e);
      if (!res.headersSent) sendJson(res, 400, { error: e.message });
      else res.end();
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createServer().listen(PORT, () => console.log(`Analogy Studio running at http://localhost:${PORT}`));
}
