import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recommendApps, assignApps } from './src/pipeline.mjs';
import { computeCostMatrix, composeAssignmentPrompt, optimizeZones, listCells } from './src/tool3.mjs';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const PORT = Number(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

const routes = {
  // process 2 — [model select]~
  '/api/recommend-apps': (b) => recommendApps(b),
  // process 2 — [tool_3 evaluate]
  '/api/cost-matrix': (b) => computeCostMatrix(b),
  // process 2 — [tool_3 compose]
  '/api/compose-prompt': (b) => ({ assignmentPrompt: composeAssignmentPrompt(b) }),
  // process 2 — [model assign]~
  '/api/assign': (b) => assignApps({ ...b, cells: listCells(b.zones).map((c) => c.key) }),
  // process 2 — [tool_3 execute]
  '/api/optimize': (b) => ({ optimizedZones: optimizeZones(b) }),
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && routes[url.pathname]) {
      let body = '';
      for await (const chunk of req) body += chunk;
      const t0 = Date.now();
      const result = await routes[url.pathname](JSON.parse(body || '{}'));
      console.log(`${url.pathname} ${Date.now() - t0}ms`);
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(result));
    }
    const path = normalize(join(ROOT, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!path.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    const data = await readFile(path);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    const notFound = e.code === 'ENOENT';
    res.writeHead(notFound ? 404 : 500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: notFound ? 'not found' : e.message }));
    if (!notFound) console.error(e);
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
