import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseNotebook } from './server/notebook.js';
import { extractCellKeywords, extractCandidateTopics, selectSuggestedTopics, matchCells, cellsToBullets } from './server/ops.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.ipynb': 'application/json', '.svg': 'image/svg+xml' };

const routes = {
  // [tool] parse .ipynb → notebook_cells
  '/api/notebook': async (b) => ({ cells: parseNotebook(b.notebook) }),
  // Process 1 [model extract]~
  '/api/keywords': async (b) => ({ keywords: await extractCellKeywords(b.cells) }),
  // Process 3 [model extract]~
  '/api/candidates': async (b) => ({ candidates: await extractCandidateTopics(b.cells) }),
  // Process 3 [model select]
  '/api/suggest': async (b) => ({ suggestions: await selectSuggestedTopics(b) }),
  // Process 4 [model match]
  '/api/match': async (b) => ({ matches: await matchCells(b) }),
  // Processes 4/5/8 [model translate]~
  '/api/bullets': async (b) => ({ items: await cellsToBullets(b) }),
};

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'POST' && routes[url.pathname]) {
      const body = await readBody(req);
      const t0 = Date.now();
      const result = await routes[url.pathname](body);
      console.log(`${url.pathname} ${Date.now() - t0}ms`);
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(result));
    }
    let p = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    const file = path.join(root, 'public', path.normalize(p));
    if (!file.startsWith(path.join(root, 'public'))) throw Object.assign(new Error('forbidden'), { status: 403 });
    const data = await fs.readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    const status = e.status || (e.code === 'ENOENT' ? 404 : 500);
    if (status === 500) console.error(url.pathname, e.message);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
