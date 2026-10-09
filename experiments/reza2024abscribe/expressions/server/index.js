import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateDraft, modifyText, generateLabel } from './prompts.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const PORT = Number(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

const routes = {
  '/api/draft': generateDraft,   // P1 [model generate]~
  '/api/modify': modifyText,     // P5, P6 [model modify]~
  '/api/label': generateLabel,   // P5 [model generate]~
};

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && routes[url.pathname]) {
    let body = '';
    for await (const chunk of req) body += chunk;
    try {
      const result = await routes[url.pathname](JSON.parse(body || '{}'));
      send(res, 200, result);
    } catch (e) {
      console.error(url.pathname, e.message);
      send(res, 500, { error: e.message });
    }
    return;
  }
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
  const rel = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
  const file = join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC)) return send(res, 403, 'Forbidden', 'text/plain');
  try {
    send(res, 200, await readFile(file), TYPES[extname(file)] || 'application/octet-stream');
  } catch {
    send(res, 404, 'Not found', 'text/plain');
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
