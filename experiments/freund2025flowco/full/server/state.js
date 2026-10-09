// Application state. Names follow the design's identifiers (without version suffix).
// Versions of graph are counted in state.graphVersion; per-node requirement/code versions are kept in node.history.
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
export const DATA_DIR = process.env.SYSX_DATA_DIR || path.join(ROOT, 'data');
export const PLOT_DIR = path.join(DATA_DIR, 'plots');
fs.mkdirSync(PLOT_DIR, { recursive: true });
const STATE_FILE = path.join(DATA_DIR, 'project.json');

export const bus = new EventEmitter();
bus.setMaxListeners(100);

export const NODE_KINDS = ['load', 'transform', 'analyze', 'plot'];

function emptyState() {
  return {
    dataset: null,          // dataset: { name, path, profile }
    graph: { nodes: [], edges: [] }, // graph
    graphVersion: 1,
    chat: [],               // question/answer and edit_request messages
    log: [],
    busy: null,
  };
}

export let state = load();

function load() {
  try { return { ...emptyState(), ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')), busy: null }; }
  catch { return emptyState(); }
}

export function save() {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 1));
  bus.emit('state');
}

export function resetState() {
  state = emptyState();
  save();
}

export function log(message, level = 'info') {
  const entry = { t: new Date().toISOString(), level, message };
  state.log.push(entry);
  if (state.log.length > 400) state.log.splice(0, state.log.length - 400);
  bus.emit('log', entry);
  console.log(`[${level}] ${message}`);
}

export function newNode({ id, label = 'New step', kind = 'transform', x = 100, y = 100 }) {
  return {
    id, label, kind, x, y,
    requirement: '',      // node_requirements
    outputType: null,     // output_types {kind, spec, columns}
    code: '',             // node_codes
    stale: true,
    result: null,         // node_values / node_plots
    checks: [],           // checks / check_codes / check_results
    tests: [],            // test_cases / test_codes / test_results
    visualChecks: [],     // visual_check / visual_check_result
    history: [],
  };
}

export function nextNodeId() {
  let i = 1;
  const ids = new Set(state.graph.nodes.map(n => n.id));
  while (ids.has(`n${i}`)) i++;
  return `n${i}`;
}

export const getNode = id => state.graph.nodes.find(n => n.id === id);
export const funcName = node => `node_${node.id}`;
export const varName = node =>
  (node.label || node.id).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || node.id;
export const parentsOf = id => state.graph.edges.filter(e => e.to === id).map(e => e.from);
export const childrenOf = id => state.graph.edges.filter(e => e.from === id).map(e => e.to);

export function descendants(ids) {
  const out = new Set();
  const stack = [...ids];
  while (stack.length) {
    for (const c of childrenOf(stack.pop())) if (!out.has(c)) { out.add(c); stack.push(c); }
  }
  return [...out];
}

/** Topological order; throws on cycles. */
export function topoOrder() {
  const indeg = new Map(state.graph.nodes.map(n => [n.id, 0]));
  for (const e of state.graph.edges) indeg.set(e.to, (indeg.get(e.to) || 0) + 1);
  const queue = state.graph.nodes.filter(n => indeg.get(n.id) === 0).map(n => n.id);
  const order = [];
  while (queue.length) {
    const id = queue.shift();
    order.push(id);
    for (const c of childrenOf(id)) { indeg.set(c, indeg.get(c) - 1); if (indeg.get(c) === 0) queue.push(c); }
  }
  if (order.length !== state.graph.nodes.length) throw new Error('The graph has a cycle; dataflow graphs must be acyclic.');
  return order;
}

/** Record a version of a node's requirement/code before changing it. */
export function snapshot(node, source) {
  node.history.push({ t: new Date().toISOString(), source, label: node.label, requirement: node.requirement, outputType: node.outputType, code: node.code });
  if (node.history.length > 30) node.history.shift();
}

export function bumpGraph(reason) {
  state.graphVersion += 1;
  log(`graph_${state.graphVersion}: ${reason}`);
}
