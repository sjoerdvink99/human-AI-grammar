import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateControlProfile,
  generateExperienceStatements,
  reviseStatement,
  composeAlignedProfile,
} from './src/steps.js';

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const ROUTES = {
  '/api/control-profile': generateControlProfile, // P1 [model generate]~
  '/api/experience-statements': generateExperienceStatements, // P2 [model generate]~
  '/api/revise-statement': reviseStatement, // P3 [model modify]~
  '/api/aligned-profile': composeAlignedProfile, // P4 [model compose]~
};

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'POST' && ROUTES[url.pathname]) {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 1e6) return send(res, 413, { error: 'Request too large' });
    }
    try {
      const out = await ROUTES[url.pathname](JSON.parse(raw || '{}'));
      return send(res, 200, out);
    } catch (e) {
      console.error(url.pathname, e.message);
      return send(res, e.status || 502, { error: e.message });
    }
  }
  if (req.method === 'GET') {
    const p = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = normalize(join(PUBLIC, p));
    if (!file.startsWith(PUBLIC)) return send(res, 403, 'Forbidden', 'text/plain');
    try {
      return send(res, 200, await readFile(file), TYPES[extname(file)] || 'application/octet-stream');
    } catch {
      return send(res, 404, 'Not found', 'text/plain');
    }
  }
  send(res, 405, { error: 'Method not allowed' });
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
