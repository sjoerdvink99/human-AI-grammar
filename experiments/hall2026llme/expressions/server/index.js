import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as steps from './steps.js';

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

const need = (body, ...keys) => {
  for (const k of keys) {
    const v = body[k];
    if (v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)) {
      throw Object.assign(new Error(`Missing ${k}`), { status: 400 });
    }
  }
};

const routes = {
  '/api/control-profile': (b) => { need(b, 'resume', 'jobDescription'); return steps.generateControlProfile(b); },
  '/api/experience-statements': (b) => { need(b, 'resume', 'jobDescription'); return steps.generateExperienceStatements(b); },
  '/api/modify-statement': (b) => { need(b, 'resume', 'jobDescription', 'statement', 'rating'); return steps.modifyStatement(b); },
  '/api/aligned-profile': (b) => { need(b, 'controlProfile', 'acceptedStatements'); return steps.composeAlignedProfile(b); },
};

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'Content-Type': type });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'POST' && routes[url.pathname]) {
      let raw = '';
      for await (const c of req) raw += c;
      const result = await routes[url.pathname](JSON.parse(raw || '{}'));
      return send(res, 200, result);
    }
    if (req.method === 'GET') {
      const rel = url.pathname === '/' ? 'index.html' : normalize(url.pathname).replace(/^[/\\]+/, '');
      if (rel.includes('..')) return send(res, 400, 'bad path', 'text/plain');
      const data = await readFile(join(PUBLIC, rel));
      return send(res, 200, data, TYPES[extname(rel)] || 'application/octet-stream');
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    const status = e.status || (e.code === 'ENOENT' ? 404 : 500);
    send(res, status, { error: e.message });
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
