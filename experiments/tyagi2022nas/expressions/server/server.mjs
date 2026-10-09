// Zero-dependency HTTP server: static frontend + JSON API over the app state.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './state.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'public');
const app = createApp();
const port = +process.env.PORT || 5173;

const routes = {
  'GET /api/state': () => app.snapshot(),
  'POST /api/datasets/upload': (b) => ({ dataset: app.uploadDataset(b.name, b.csv) }),
  'POST /api/dataset/select': (b) => app.selectDataset(b.id),
  'POST /api/template': (b) => app.modifyTemplate(b.template),
  'POST /api/train': () => app.train(),
  'POST /api/search/start': (b) => app.startSearch(b.config),
  'POST /api/search/pause': () => app.pauseSearch(),
  'POST /api/search/resume': () => app.resumeSearch(),
  'POST /api/search/step': () => app.stepSearch(),
  'POST /api/search/stop': () => app.stopAndFinalize(),
  'POST /api/space': (b) => app.computeSpace(b.n),
  'POST /api/space/region': (b) => app.selectRegion(b.region, b.n),
  'POST /api/space/region/clear': () => app.clearRegion(),
  'POST /api/template/prune': (b) => app.prune(b.selectedPaths, b.mode),
};

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const key = `${req.method} ${url.pathname}`;
  if (routes[key]) {
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 5e6) break; }
    try {
      const result = routes[key](body ? JSON.parse(body) : {});
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(result ?? app.snapshot()));
    } catch (e) {
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }
  if (req.method !== 'GET') { res.writeHead(404); return res.end(); }
  const file = normalize(join(root, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404); res.end('not found'); }
});

server.listen(port, () => console.log(`System X running at http://localhost:${port}`));
