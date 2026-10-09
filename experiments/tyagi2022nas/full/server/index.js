// HTTP server: JSON API + static frontend. No dependencies.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const app = createApp();
const PORT = Number(process.env.PORT) || 3000;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  let data = '';
  for await (const chunk of req) data += chunk;
  return data ? JSON.parse(data) : {};
}

const routes = {
  'GET /api/datasets': () => app.listDatasets(),
  'GET /api/state': () => app.snapshot(),
  'GET /api/overview': () => app.state.overview,
  'POST /api/dataset': (b) => (app.selectDataset(b.id), app.snapshot()),
  'POST /api/template': (b) => (app.editTemplate(b), app.snapshot()),
  'POST /api/train': (b) => (app.setTraining(b.action === 'start'), app.snapshot()),
  'POST /api/search': (b) => (app.setSearch(b.action), app.snapshot()),
  'POST /api/overview': () => app.refreshOverview(),
  'POST /api/region': (b) => app.selectRegion(b.region ?? null),
  'POST /api/stop': () => app.stopAndSelect(),
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const handler = routes[`${req.method} ${url.pathname}`];
  if (handler) {
    try {
      const body = req.method === 'POST' ? await readBody(req) : {};
      send(res, 200, handler(body) ?? null);
    } catch (e) {
      send(res, 400, { error: e.message });
    }
    return;
  }
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  if (file.includes('..')) return send(res, 404, { error: 'not found' });
  try {
    const data = await readFile(join(root, file));
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    send(res, 404, { error: 'not found' });
  }
});

// Background work loop (training steps / search generations), yielding to requests between slices.
function loop() {
  app.tick();
  // Training runs flat out; search is paced (~8 generations/s) so users can watch and intervene.
  const delay = { training: 5, searching: 120 }[app.state.mode] ?? 100;
  setTimeout(loop, delay);
}
loop();

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
