import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, DATA_DIR, state, save, log, bus, getNode, newNode, nextNodeId, NODE_KINDS, topoOrder,
  snapshot, bumpGraph, resetState, descendants,
} from './state.js';
import { profileDataset, executeGraph } from './executor.js';
import { build, propagateEdit, executeWithRepair } from './pipeline.js';
import { askQuestion, editThroughChat } from './chat.js';
import { setItems, suggestChecks, runChecks, fixFailingChecks, suggestTests, runTests, evaluateVisualCheck } from './validation.js';

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(ROOT, 'public')));

// ---- one long-running operation at a time ----
async function exclusive(res, label, fn) {
  if (state.busy) return res.status(409).json({ error: `Busy: ${state.busy}` });
  state.busy = label;
  bus.emit('state');
  try {
    const result = await fn();
    res.json({ ok: true, result: result ?? null });
  } catch (e) {
    log(`${label} failed: ${e.message}`, 'error');
    res.status(400).json({ error: e.message });
  } finally {
    state.busy = null;
    save();
  }
}
const route = (method, url, label, fn) => app[method](url, (req, res) => exclusive(res, typeof label === 'function' ? label(req) : label, () => fn(req)));

// ---- state & events ----
app.get('/api/state', (req, res) => res.json(state));
app.get('/api/events', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  const onLog = e => res.write(`event: log\ndata: ${JSON.stringify(e)}\n\n`);
  const onState = () => res.write(`event: state\ndata: {}\n\n`);
  bus.on('log', onLog); bus.on('state', onState);
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);
  req.on('close', () => { bus.off('log', onLog); bus.off('state', onState); clearInterval(ping); });
});

// ---- process 1: dataset + graph composition ----
async function loadDataset(name, content) {
  const safe = path.basename(name).replace(/[^\w.-]/g, '_') || 'dataset.csv';
  const p = path.join(DATA_DIR, safe);
  fs.writeFileSync(p, content);
  const profile = await profileDataset(p);
  state.dataset = { name: safe, path: p, profile };
  log(`dataset loaded: ${safe} (${profile.shape?.join(' × ')})`);
  save();
  return state.dataset;
}
route('post', '/api/dataset', 'loading dataset', req => loadDataset(req.body.name, req.body.content));
route('post', '/api/dataset/sample', 'loading sample', () =>
  loadDataset('sales.csv', fs.readFileSync(path.join(ROOT, 'sample', 'sales.csv'), 'utf8')));

/**
 * [human compose] / [human modify] of graph structure from the graph editor.
 * Body: {nodes:[{id,label,kind,x,y}], edges:[{from,to}]}. Content fields (requirement, code…) are kept.
 */
app.put('/api/graph', (req, res) => {
  if (state.busy) return res.status(409).json({ error: `Busy: ${state.busy}` });
  const { nodes = [], edges = [] } = req.body;
  const prev = JSON.stringify(state.graph);
  const old = new Map(state.graph.nodes.map(n => [n.id, n]));
  const oldParents = id => state.graph.edges.filter(e => e.to === id).map(e => e.from).sort().join(',');
  const newParents = id => edges.filter(e => e.to === id).map(e => e.from).sort().join(',');
  let structural = false;
  const next = nodes.map(n => {
    const o = old.get(n.id);
    const kind = NODE_KINDS.includes(n.kind) ? n.kind : 'transform';
    if (!o) { structural = true; return newNode({ ...n, kind }); }
    const changed = o.label !== n.label || o.kind !== kind || oldParents(n.id) !== newParents(n.id);
    if (changed) {
      structural = true;
      o.stale = true;
      const notes = [];
      if (o.label !== n.label) notes.push(`renamed from "${o.label}" to "${n.label}"`);
      if (o.kind !== kind) notes.push(`kind changed to ${kind}`);
      if (oldParents(n.id) !== newParents(n.id)) notes.push('inputs changed');
      o.changeNote = notes.join('; ');
    }
    return Object.assign(o, { label: n.label, kind, x: n.x, y: n.y });
  });
  if (next.length !== state.graph.nodes.length) structural = true;
  const ids = new Set(next.map(n => n.id));
  state.graph = { nodes: next, edges: edges.filter(e => ids.has(e.from) && ids.has(e.to) && e.from !== e.to) };
  try { topoOrder(); } catch (e) { state.graph = JSON.parse(prev); return res.status(400).json({ error: e.message }); }
  if (structural) bumpGraph('graph edited in the editor');
  save();
  res.json({ ok: true });
});
app.post('/api/graph/new-id', (req, res) => res.json({ id: nextNodeId() }));
app.post('/api/reset', (req, res) => { if (state.busy) return res.status(409).json({ error: 'busy' }); resetState(); res.json({ ok: true }); });

// ---- process 2 (+3): build & run ----
route('post', '/api/build', 'building graph', () => build());
route('post', '/api/run', 'running graph', () => executeWithRepair());

// ---- processes 4 & 5: chat ----
route('post', '/api/chat', req => (req.body.mode === 'edit' ? 'applying chat edit' : 'answering question'), req => {
  const text = String(req.body.text || '').trim();
  if (!text) throw new Error('Empty message.');
  return req.body.mode === 'edit' ? editThroughChat(text) : askQuestion(text);
});

// ---- process 6: direct node edit + propagate ----
route('put', '/api/node/:id', 'saving node', async req => {
  const n = getNode(req.params.id);
  if (!n) throw new Error('unknown node');
  const { label, requirement, code, propagate } = req.body;
  const edited = [];
  if (requirement !== undefined && requirement !== n.requirement) edited.push('requirement');
  if (code !== undefined && code !== n.code) edited.push('code');
  const relabeled = label !== undefined && label.trim() && label !== n.label;
  if (edited.length || relabeled) {
    snapshot(n, 'analyst edit');
    if (relabeled) n.label = label.trim();
    if (requirement !== undefined) n.requirement = requirement;
    if (code !== undefined) n.code = code;
    bumpGraph(`analyst edited ${edited.concat(relabeled ? ['label'] : []).join(' and ')} of ${n.label}`);
    save();
  }
  if (propagate) {
    if (!edited.length) edited.push(relabeled ? 'label' : 'requirement');
    return propagateEdit(n.id, edited);
  }
  // Plain save: run the graph so values reflect the edited code.
  if (edited.includes('code')) { await executeGraph(); save(); }
  return null;
});
route('post', '/api/node/:id/revert', 'reverting node', async req => {
  const n = getNode(req.params.id);
  const v = n?.history[req.body.index];
  if (!v) throw new Error('unknown version');
  snapshot(n, 'before revert');
  Object.assign(n, { requirement: v.requirement, code: v.code, outputType: v.outputType });
  bumpGraph(`reverted ${n.label} to an earlier version`);
  await executeGraph();
  save();
});

// ---- process 7: checks ----
app.put('/api/node/:id/checks', (req, res) => { try { res.json(setItems(req.params.id, 'checks', req.body.items || [])); } catch (e) { res.status(400).json({ error: e.message }); } });
route('post', '/api/node/:id/checks/suggest', 'suggesting checks', req => suggestChecks(req.params.id));
route('post', '/api/checks/run', 'running checks', () => runChecks());
route('post', '/api/checks/fix', 'fixing failing checks', () => fixFailingChecks());

// ---- process 8: unit tests ----
app.put('/api/node/:id/tests', (req, res) => { try { res.json(setItems(req.params.id, 'tests', req.body.items || [])); } catch (e) { res.status(400).json({ error: e.message }); } });
route('post', '/api/node/:id/tests/suggest', 'suggesting tests', req => suggestTests(req.params.id));
route('post', '/api/node/:id/tests/run', 'running unit tests', req => runTests(req.params.id));

// ---- process 9: visual checks ----
route('post', '/api/node/:id/visual-check', 'judging plot', req => {
  const text = String(req.body.text || '').trim();
  if (!text) throw new Error('Write a statement about the plot.');
  return evaluateVisualCheck(req.params.id, text);
});

// downstream nodes of a node (the node editor shows which nodes a propagation may touch)
app.get('/api/node/:id/downstream', (req, res) => res.json(descendants([req.params.id])));

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => console.log(`System X running at http://localhost:${PORT}`));
