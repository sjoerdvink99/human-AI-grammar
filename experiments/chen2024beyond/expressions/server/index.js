import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateAnalogyObjects, verifyAnalogyObjects, alignUnits, polishSentences,
  generateTheme, generateIllustrationMaterial,
} from './pipeline.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 5173);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

/** API routes: one per model step, named after the step in design.json. */
const routes = {
  // process 1
  '/api/p1/generate-objects': (b) => generateAnalogyObjects(String(b.analogy_prompt || '')),
  '/api/p1/verify-objects': (b) => verifyAnalogyObjects(b.analogy_objects || []),
  '/api/p1/align-units': (b) => alignUnits(b.analogy_objects || []),
  '/api/p1/polish-sentences': (b) => polishSentences(b.analogy_sentences || [], b.calculated_analogies || [], b.analogy_settings || {}),
  // process 3
  '/api/p3/theme': (b) => generateTheme(String(b.chosen_analogy || '')),
  '/api/p3/material': (b) => generateIllustrationMaterial(String(b.image_prompt || '')),
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'POST' && routes[url.pathname]) {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = raw ? JSON.parse(raw) : {};
      const t0 = Date.now();
      const result = await routes[url.pathname](body);
      console.log(`${url.pathname} ${Date.now() - t0}ms`);
      return send(res, 200, JSON.stringify({ result }), '.json');
    }
    if (req.method !== 'GET') return send(res, 404, '{"error":"not found"}', '.json');
    let path = url.pathname === '/' ? '/public/index.html' : url.pathname;
    if (!path.startsWith('/shared/')) path = path.startsWith('/public/') ? path : `/public${path}`;
    const file = normalize(join(root, path));
    if (!file.startsWith(root)) return send(res, 403, 'forbidden', '.html');
    const data = await readFile(file).catch(() => null);
    if (!data) return send(res, 404, 'not found', '.html');
    send(res, 200, data, extname(file));
  } catch (e) {
    console.error(e);
    send(res, 500, JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), '.json');
  }
});

function send(res, status, body, ext) {
  res.writeHead(status, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(body);
}

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
