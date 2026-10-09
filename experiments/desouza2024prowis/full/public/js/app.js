// Application shell: shared state, API, tabs, polling.
import { renderRunsPanel } from './runsGraph.js';
import { initSetup } from './setup.js';
import { initRunView } from './runView.js';
import { initCompare } from './compare.js';
import { initEnsemble } from './ensemble.js';

export const api = async (path, { method, body } = {}) => {
  const r = await fetch(path, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};

const listeners = {};
export const bus = {
  on(evt, fn) { (listeners[evt] ||= []).push(fn); },
  emit(evt, data) { (listeners[evt] || []).forEach((fn) => fn(data)); },
};

export const state = {
  meta: null,
  graph: { nodes: [], edges: [] }, // runs_graph
  selectedRunId: null, // selected_run
  runDetails: null,
  ensembleTicks: new Set(), // ensemble_members (being assembled)
  ensembles: [],
  tab: 'setup',
};

export function selectRun(id) {
  state.selectedRunId = id;
  bus.emit('selectRun', id);
  refreshDetails();
}

export function showTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('hidden', v.id !== `view-${tab}`));
  bus.emit('tab', tab);
}

export function toast(msg, kind = 'info') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`; t.textContent = msg;
  document.getElementById('toasts').appendChild(t);
  setTimeout(() => t.remove(), kind === 'error' ? 6000 : 3000);
}

async function refreshDetails() {
  if (!state.selectedRunId) { state.runDetails = null; renderRunsPanel(); return; }
  try { state.runDetails = await api(`/api/runs/${state.selectedRunId}`); } catch { state.runDetails = null; }
  renderRunsPanel();
}

export async function refreshGraph() {
  const prev = JSON.stringify(state.graph);
  state.graph = await api('/api/runs');
  if (JSON.stringify(state.graph) !== prev) bus.emit('graph', state.graph);
  await refreshDetails();
}

export async function refreshEnsembles() {
  state.ensembles = await api('/api/ensembles');
  bus.emit('ensembles', state.ensembles);
}

async function main() {
  state.meta = await api('/api/meta');
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  initSetup(); initRunView(); initCompare(); initEnsemble();
  await refreshGraph();
  await refreshEnsembles();
  if (state.graph.nodes.length) selectRun(state.graph.nodes[state.graph.nodes.length - 1].id);
  showTab(state.graph.nodes.length ? 'run' : 'setup');
  setInterval(() => refreshGraph().catch(() => {}), 1500);
}
main().catch((e) => { document.body.innerHTML = `<pre>Failed to start: ${e.message}</pre>`; });
