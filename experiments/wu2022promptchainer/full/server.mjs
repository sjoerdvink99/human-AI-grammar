// System X server: static UI, chain persistence, node tests, chain execution.
import http from 'node:http';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { callModel } from './server/model.mjs';
import { runChain, runNode, cacheForResume, SKIP } from './server/engine.mjs';
import { fillTemplate, handlesOf } from './public/shared/chain.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(ROOT, 'data');
const CHAINS = path.join(DATA, 'chains.json');
const RUNS = path.join(DATA, 'runs.json');
const PORT = Number(process.env.PORT || 3000);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

async function loadJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; }
}
async function saveJson(file, value) {
  await mkdir(DATA, { recursive: true });
  await writeFile(file, JSON.stringify(value, null, 2));
}

async function seed() {
  if (existsSync(CHAINS)) return;
  const dir = path.join(ROOT, 'examples');
  const chains = [];
  for (const f of (await readdir(dir)).sort()) if (f.endsWith('.json')) chains.push(JSON.parse(await readFile(path.join(dir, f), 'utf8')));
  await saveJson(CHAINS, chains);
}

function body(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (d) => (s += d));
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); } });
  });
}
const json = (res, code, value) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };

async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  if (parts[1] === 'chains') {
    const chains = await loadJson(CHAINS, []);
    if (req.method === 'GET' && !parts[2]) return json(res, 200, chains.map(({ id, name, description }) => ({ id, name, description })));
    const id = parts[2];
    if (req.method === 'GET') { const c = chains.find((x) => x.id === id); return c ? json(res, 200, c) : json(res, 404, { error: 'not found' }); }
    if (req.method === 'PUT') {
      const chain = await body(req);
      const i = chains.findIndex((x) => x.id === id);
      if (i >= 0) chains[i] = chain; else chains.push(chain);
      await saveJson(CHAINS, chains);
      return json(res, 200, { ok: true });
    }
    if (req.method === 'DELETE') { await saveJson(CHAINS, chains.filter((x) => x.id !== id)); return json(res, 200, { ok: true }); }
  }

  // Process 3: test one node with a test_input. Returns filled_prompt (tool_1 compose) and test_output.
  if (parts[1] === 'test-node' && req.method === 'POST') {
    const { node, inputs = {}, chainInput = '' } = await body(req);
    const values = {};
    for (const h of handlesOf(node)) values[h] = parseValue(inputs[h]);
    const filled_prompt = node.type === 'llm' ? fillTemplate(node.prompt, values) : null;
    const t0 = Date.now();
    try {
      const { output, logs } = await runNode(node, values, { input: chainInput, provider: callModel });
      return json(res, 200, { filled_prompt, output: output === SKIP ? null : output, skipped: output === SKIP, logs, ms: Date.now() - t0 });
    } catch (e) {
      return json(res, 200, { filled_prompt, error: String(e.message || e), ms: Date.now() - t0 });
    }
  }

  // Process 4 / 5: execute a chain (optionally resuming from edited outputs). Streams NDJSON events.
  if (parts[1] === 'run' && req.method === 'POST') {
    const { chain, input = '', resume } = await body(req);
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-cache' });
    const write = (ev) => res.write(JSON.stringify(ev) + '\n');
    try {
      let cached = {};
      let overrides = {};
      if (resume) {
        overrides = resume.overrides || {};
        cached = cacheForResume(chain, resume.trace || [], Object.keys(overrides));
      }
      await runChain(chain, { input, cached, overrides, provider: callModel, onEvent: write });
    } catch (e) {
      write({ type: 'error', error: String(e.message || e) });
    }
    return res.end();
  }

  if (parts[1] === 'runs') {
    const runs = await loadJson(RUNS, []);
    if (req.method === 'GET') return json(res, 200, runs.filter((r) => !url.searchParams.get('chainId') || r.chainId === url.searchParams.get('chainId')));
    if (req.method === 'POST') {
      const run = await body(req);
      const i = runs.findIndex((r) => r.id === run.id);
      if (i >= 0) runs[i] = run; else runs.push(run);
      await saveJson(RUNS, runs.slice(-200));
      return json(res, 200, { ok: true });
    }
  }
  json(res, 404, { error: 'unknown endpoint' });
}

/** Test inputs typed as JSON arrays/objects are parsed so list behaviour can be tested. */
function parseValue(v) {
  if (typeof v !== 'string') return v ?? '';
  const t = v.trim();
  if ((t.startsWith('[') && t.endsWith(']')) || (t.startsWith('{') && t.endsWith('}'))) {
    try { return JSON.parse(t); } catch { /* plain text */ }
  }
  return v;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const rel = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = path.normalize(path.join(ROOT, 'public', rel));
    if (!file.startsWith(path.join(ROOT, 'public'))) return json(res, 403, { error: 'forbidden' });
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    if (!res.headersSent) json(res, e.code === 'ENOENT' ? 404 : 500, { error: String(e.message || e) });
  }
});

await seed();
server.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
