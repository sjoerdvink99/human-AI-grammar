import http from 'node:http';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runDirect } from './direct.js';
import { runPairwise } from './pairwise.js';
import { EVALUATORS } from './model.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 5173);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

async function readBody(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 20e6) throw new Error('Request too large'); }
  return s ? JSON.parse(s) : {};
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(obj));
}

/** Stream progress events then a final result as NDJSON so the UI can show loading state. */
async function streamRun(res, fn) {
  res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-cache' });
  const send = (o) => res.write(JSON.stringify(o) + '\n');
  try {
    const result = await fn((p) => send({ type: 'progress', ...p }));
    send({ type: 'result', result });
  } catch (e) {
    send({ type: 'error', error: e.message });
  }
  res.end();
}

/** Processes 3/4 [tool execute]: run the Python toolkit on an uploaded dataset. */
function runToolkit(criteriaJson, csvText, onProgress) {
  return (async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
    try {
      const cp = path.join(dir, 'criteria.json'), dp = path.join(dir, 'data.csv'), op = path.join(dir, 'results.csv');
      await writeFile(cp, JSON.stringify(criteriaJson));
      await writeFile(dp, csvText);
      await new Promise((resolve, reject) => {
        const child = spawn('python3', ['-I', path.join(ROOT, 'toolkit', 'systemx_eval.py'), '--criteria', cp, '--data', dp, '--out', op], { env: process.env });
        let err = '';
        child.stderr.on('data', (d) => {
          for (const line of String(d).split('\n')) {
            try { const o = JSON.parse(line); if (o.progress) onProgress({ step: 'Toolkit', message: o.progress }); continue; } catch {}
            err += line + '\n';
          }
        });
        child.on('error', reject);
        child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').slice(-3).join(' ') || `toolkit exited ${code}`))));
      });
      return { csv: await readFile(op, 'utf8') };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  })();
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/api/evaluators') return sendJson(res, 200, EVALUATORS);
    if (req.method === 'GET' && url.pathname === '/api/catalog') return sendJson(res, 200, JSON.parse(await readFile(path.join(ROOT, 'server', 'catalog.json'), 'utf8')));
    if (req.method === 'POST' && url.pathname === '/api/direct/run') { const b = await readBody(req); return streamRun(res, (p) => runDirect(b, p)); }
    if (req.method === 'POST' && url.pathname === '/api/pairwise/run') { const b = await readBody(req); return streamRun(res, (p) => runPairwise(b, p)); }
    if (req.method === 'POST' && url.pathname === '/api/bulk/run') { const b = await readBody(req); return streamRun(res, (p) => runToolkit(b.criteria, b.csv, p)); }
    if (req.method === 'GET' && url.pathname === '/toolkit/systemx_eval.py') {
      res.writeHead(200, { 'content-type': 'text/x-python', 'content-disposition': 'attachment; filename="systemx_eval.py"' });
      return res.end(await readFile(path.join(ROOT, 'toolkit', 'systemx_eval.py')));
    }
    if (req.method === 'GET') {
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = path.resolve(PUBLIC, rel);
      if (!file.startsWith(PUBLIC)) return sendJson(res, 403, { error: 'forbidden' });
      const body = await readFile(file).catch(() => null);
      if (!body) return sendJson(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      return res.end(body);
    }
    sendJson(res, 404, { error: 'not found' });
  } catch (e) {
    if (!res.headersSent) sendJson(res, 400, { error: e.message });
    else res.end();
  }
});

server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
