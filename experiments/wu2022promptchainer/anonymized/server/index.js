import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { extractVariables, applyPorts, composePrompt, runModelNode, executeChain, downstreamOf, NODE_TYPES } from './chain.js';
import { TEMPLATES } from './templates.js';
import { COUNTRIES } from './countries.js';

const PORT = Number(process.env.PORT || 5173);
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

// In-memory run store (r12/r16 run records, keyed by id; parentId links re-runs).
const runs = new Map();
const selectionWaiters = new Map(); // `${runId}:${nodeId}` -> resolve

function send(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}
async function body(req) {
  let s = '';
  for await (const c of req) s += c;
  return s ? JSON.parse(s) : {};
}
function validChain(chain) {
  if (!chain || !Array.isArray(chain.nodes) || !Array.isArray(chain.edges)) throw new Error('invalid chain');
  for (const n of chain.nodes) if (!NODE_TYPES[n.type]) throw new Error(`unknown node type ${n.type}`);
  return structuredClone(chain);
}
function publicRun(r) {
  const { chain, ...rest } = r;
  return rest;
}

function startRun({ chain, input, parentId = null, overrides = {}, cached = {}, editedNode = null }) {
  const run = { id: randomUUID().slice(0, 8), parentId, editedNode, chain, input, status: 'running', nodes: {}, final: null, createdAt: Date.now(), evaluation: null, overrides };
  runs.set(run.id, run);
  const awaitSelection = (nodeId) => new Promise((resolve) => selectionWaiters.set(`${run.id}:${nodeId}`, resolve));
  executeChain(run, { overrides, cached, awaitSelection }).catch((e) => { run.status = 'error'; run.error = e.message; });
  return run;
}

const routes = {
  'GET /api/templates': async () => TEMPLATES,
  'GET /api/countries': async () => COUNTRIES,
  // Process 2: tool_1 extract (+ tool_1 modify when a chain is sent)
  'POST /api/extract': async (b) => {
    const record = extractVariables(b.prompt || '');
    if (b.chain && b.nodeId) return { record, chain: applyPorts(validChain(b.chain), b.nodeId) };
    return { record };
  },
  // Process 3: tool_1 compose -> model_1 generate~
  'POST /api/test-node': async (b) => {
    const node = b.node;
    if (!node || node.type !== 'llm') throw new Error('only LLM nodes can be unit-tested');
    const inputs = b.inputs || {};
    const filled = composePrompt(node.config.prompt || '', inputs);
    const r = await runModelNode(node, inputs);
    return { filled: r.filled || filled, output: r.output };
  },
  // Process 4: tool_1 execute
  'POST /api/runs': async (b) => {
    const run = startRun({ chain: validChain(b.chain), input: String(b.input ?? '') });
    return publicRun(run);
  },
};

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const key = `${req.method} ${url.pathname}`;
  try {
    if (routes[key]) return send(res, 200, await routes[key](req.method === 'POST' ? await body(req) : {}));
    let m;
    if ((m = url.pathname.match(/^\/api\/runs\/([\w-]+)(?:\/(\w+))?$/))) {
      const run = runs.get(m[1]);
      if (!run) return send(res, 404, { error: 'run not found' });
      const action = m[2];
      if (!action && req.method === 'GET') return send(res, 200, publicRun(run));
      const b = await body(req);
      if (action === 'select') {
        // Process 11: human select resumes a paused run
        const waiter = selectionWaiters.get(`${run.id}:${b.nodeId}`);
        if (!waiter) return send(res, 400, { error: 'node is not waiting for a selection' });
        selectionWaiters.delete(`${run.id}:${b.nodeId}`);
        const opts = run.nodes[b.nodeId].options;
        waiter(typeof b.value === 'string' ? b.value : opts[b.index]);
        return send(res, 200, publicRun(run));
      }
      if (action === 'evaluate') {
        // Process 4: human evaluate (r14)
        run.evaluation = { rating: b.rating ?? null, note: String(b.note ?? ''), at: Date.now() };
        return send(res, 200, publicRun(run));
      }
      if (action === 'rerun') {
        // Process 5: human modify r13_1 -> r13_2, then tool_1 execute downstream only
        if (run.status === 'running') return send(res, 400, { error: 'run still in progress' });
        const down = downstreamOf(run.chain, b.nodeId);
        const cached = {};
        for (const [id, st] of Object.entries(run.nodes))
          if (id !== b.nodeId && !down.has(id) && 'output' in st) cached[id] = st.output;
        const next = startRun({ chain: run.chain, input: run.input, parentId: run.id, overrides: { [b.nodeId]: b.value }, cached, editedNode: b.nodeId });
        return send(res, 200, publicRun(next));
      }
      return send(res, 404, { error: 'unknown action' });
    }
    if (req.method === 'GET') {
      const p = normalize(join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
      if (!p.startsWith(PUBLIC)) return send(res, 403, { error: 'forbidden' });
      try {
        const data = await readFile(p);
        res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' });
        return res.end(data);
      } catch {}
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 400, { error: e.message });
  }
}

http.createServer(handle).listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
