import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateText, modifyVariation, labelInstruction } from './operations.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

const routes = {
  '/api/generate': async (b) => ({ text: await generateText(str(b.document), str(b.prompt)) }),
  '/api/modify': async (b) => ({ text: await modifyVariation(str(b.text), str(b.instruction), str(b.document)) }),
  '/api/label': async (b) => ({ label: await labelInstruction(str(b.instruction)) }),
};

function str(v) {
  return typeof v === 'string' ? v.slice(0, 50000) : '';
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && routes[url.pathname]) {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    try {
      const body = JSON.parse(raw || '{}');
      send(res, 200, await routes[url.pathname](body));
    } catch (e) {
      console.error(url.pathname, e.message);
      send(res, 500, { error: e.message });
    }
    return;
  }
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
  const path = normalize(join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!path.startsWith(PUBLIC)) return send(res, 403, 'Forbidden', 'text/plain');
  try {
    send(res, 200, await readFile(path), TYPES[extname(path)] || 'application/octet-stream');
  } catch {
    send(res, 404, 'Not found', 'text/plain');
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
