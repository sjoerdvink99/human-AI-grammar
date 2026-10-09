import express from 'express';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { process1, process2, process3, process4, process5, process8, process9 } from './processes.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_FILE = process.env.SESSION_FILE || path.join(root, 'data', 'session.json');
const PORT = Number(process.env.PORT || 3000);

const EMPTY = { designTask: '', ideaMap: null, mapId: null, finalSolution: null };
let session = load();

function load() {
  try {
    if (existsSync(DATA_FILE)) return { ...EMPTY, ...JSON.parse(readFileSync(DATA_FILE, 'utf8')) };
  } catch (e) {
    console.warn('Could not read session file, starting fresh:', e.message);
  }
  return { ...EMPTY };
}
function save() {
  mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  writeFileSync(DATA_FILE, JSON.stringify(session, null, 2));
}

const app = express();
app.use(express.json({ limit: '4mb' }));
app.use(express.static(path.join(root, 'public')));
app.use('/shared', express.static(path.join(root, 'shared')));
app.use('/vendor/d3', express.static(path.join(root, 'node_modules', 'd3', 'dist')));

const handle = (fn) => async (req, res) => {
  try {
    const out = await fn(req.body || {});
    save();
    res.json({ session, ...out });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
};

app.get('/api/session', (_req, res) => res.json({ session }));

// Process 1 (also re-run from the same design_task: "Regenerate map")
app.post('/api/task', handle(async ({ designTask }) => {
  session = await process1(session, designTask);
  return {};
}));

// Process 2
app.post('/api/ideas/ai', handle(async ({ request }) => {
  const r = await process2(session, request);
  session = mergeMap(r.session);
  return { idea: r.idea };
}));

// Process 3
app.post('/api/ideas/human', handle(async (body) => {
  const r = process3(session, body);
  session = r.session;
  return { idea: r.idea };
}));

// Process 4
app.post('/api/ideas/derive-ai', handle(async (body) => {
  const r = await process4(session, body);
  session = mergeMap(r.session);
  return { idea: r.idea };
}));

// Process 5
app.post('/api/ideas/derive-human', handle(async (body) => {
  const r = await process5(session, body);
  session = mergeMap(r.session);
  return { idea: r.idea, computedDistance: r.computedDistance, ideaVectors: r.ideaVectors };
}));

// Process 8
app.post('/api/final', handle(async ({ ideaId }) => {
  session = process8(session, ideaId);
  return {};
}));

// Process 9
app.put('/api/final', handle(async (body) => {
  session = process9(session, body);
  return {};
}));

app.post('/api/reset', handle(async () => {
  session = { ...EMPTY };
  return {};
}));

/**
 * Model calls take a while; the human may add ideas in the meantime. A finished async
 * process adds exactly one node, so merge that node into the current map rather than
 * overwriting ideas added during the wait.
 */
function mergeMap(result) {
  if (!session.ideaMap || result.mapId !== session.mapId) {
    throw new Error('The idea map was replaced while the model was working; result discarded.');
  }
  const known = new Set(session.ideaMap.nodes.map((n) => n.id));
  const newNodes = result.ideaMap.nodes.filter((n) => !known.has(n.id));
  const newIds = new Set(newNodes.map((n) => n.id));
  const maxOrder = session.ideaMap.nodes.reduce((m, n) => Math.max(m, n.order), 0);
  return {
    ...session,
    ideaMap: {
      nodes: [...session.ideaMap.nodes, ...newNodes.map((n, i) => ({ ...n, order: maxOrder + 1 + i }))],
      links: [...session.ideaMap.links, ...result.ideaMap.links.filter((l) => newIds.has(l.target))],
    },
  };
}

app.listen(PORT, () => console.log(`Idea Map running at http://localhost:${PORT}`));
