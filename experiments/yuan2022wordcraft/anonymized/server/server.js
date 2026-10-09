import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ops from './operations.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT || 3000);

const routes = {
  '/api/p1/draft': ops.generateDraft,
  '/api/p2/continue': ops.generateContinuations,
  '/api/p3/rewrite': ops.rewriteSelection,
  '/api/p5/expand': ops.expandSelection,
  '/api/p6/custom': ops.customRewrite,
  '/api/p7/freeform': ops.freeform,
  '/api/p8/suggest': ops.suggestInstructions,
  '/api/p8/follow': ops.followSuggestion,
};

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && routes[url.pathname]) {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    try {
      const input = JSON.parse(raw || '{}');
      send(res, 200, await routes[url.pathname](input));
    } catch (e) {
      console.error(url.pathname, e.message);
      send(res, e.status || 500, { error: e.message });
    }
    return;
  }
  if (req.method === 'GET') {
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const full = path.join(PUBLIC, path.normalize(file));
    if (!full.startsWith(PUBLIC)) return send(res, 403, 'Forbidden', 'text/plain');
    try {
      return send(res, 200, await readFile(full), MIME[path.extname(full)] || 'application/octet-stream');
    } catch {
      return send(res, 404, 'Not found', 'text/plain');
    }
  }
  send(res, 405, 'Method not allowed', 'text/plain');
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
}
