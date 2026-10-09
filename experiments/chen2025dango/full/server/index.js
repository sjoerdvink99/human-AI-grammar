// HTTP server: static frontend + JSON / NDJSON API. No dependencies.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pipeline from './pipeline.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.csv': 'text/csv', '.json': 'application/json', '.svg': 'image/svg+xml' };

async function readBody(req) {
  let s = '';
  for await (const chunk of req) {
    s += chunk;
    if (s.length > 20e6) throw new Error('request too large');
  }
  return s ? JSON.parse(s) : {};
}

function validateTables(body) {
  if (!Array.isArray(body.tables) || !body.tables.length) throw new Error('no tables uploaded');
  for (const t of body.tables) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(t.name)) throw new Error(`invalid table name "${t.name}"`);
    if (!Array.isArray(t.columns) || !Array.isArray(t.rows)) throw new Error(`table ${t.name} is malformed`);
  }
}

// Streaming endpoints: one JSON object per line.
const STREAMS = {
  '/api/synthesize': pipeline.synthesize,
  '/api/revise': pipeline.revise,
  '/api/repair': pipeline.repair,
  '/api/run': pipeline.run,
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'POST' && url.pathname === '/api/clarify') {
      const body = await readBody(req);
      validateTables(body);
      const out = await pipeline.clarifyRound(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(out));
    }
    if (req.method === 'POST' && STREAMS[url.pathname]) {
      const body = await readBody(req);
      validateTables(body);
      res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-cache' });
      const emit = (ev) => res.write(JSON.stringify(ev) + '\n');
      try {
        await STREAMS[url.pathname](body, emit);
        emit({ type: 'done' });
      } catch (e) {
        console.error(e);
        emit({ type: 'error', message: e.message });
      }
      return res.end();
    }
    if (req.method === 'GET') {
      const path = normalize(url.pathname === '/' ? '/index.html' : url.pathname);
      if (path.includes('..')) throw Object.assign(new Error('bad path'), { status: 400 });
      const file = join(ROOT, path);
      const data = await readFile(file).catch(() => null);
      if (!data) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
      return res.end(data);
    }
    res.writeHead(405); res.end();
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(e.status || 500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
