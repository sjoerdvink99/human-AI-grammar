// Runs overview: runs_graph as a derivation tree (processes 1, 3, 4, 6) plus the selected run's
// details, workflow, and control actions.
import { state, api, selectRun, showTab, toast, refreshGraph, refreshEnsembles, bus } from './app.js';
import { STATUS_COLORS, svgEl } from './charts.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function layout(nodes) {
  const children = new Map(); const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) { const p = n.parentId && byId.has(n.parentId) ? n.parentId : null; if (!children.has(p)) children.set(p, []); children.get(p).push(n); }
  const out = []; const visit = (n, depth) => { out.push({ n, depth }); (children.get(n.id) || []).forEach((c) => visit(c, depth + 1)); };
  (children.get(null) || []).forEach((r) => visit(r, 0));
  return out;
}

export function renderRunsPanel() {
  renderGraph();
  renderDetails();
  renderEnsembleBuilder();
}

function renderGraph() {
  const svg = document.getElementById('runs-graph');
  const rows = layout(state.graph.nodes);
  const rowH = 30, width = 300;
  svg.innerHTML = '';
  svg.setAttribute('width', width); svg.setAttribute('height', Math.max(60, rows.length * rowH + 10));
  if (!rows.length) { svgEl('text', { x: 10, y: 30, class: 'muted' }, svg).textContent = 'No runs yet — configure one in Setup.'; return; }
  const pos = new Map(rows.map((r, k) => [r.n.id, { x: 34 + r.depth * 22, y: 18 + k * rowH }]));
  for (const e of state.graph.edges) {
    const a = pos.get(e.from), b = pos.get(e.to); if (!a || !b) continue;
    svgEl('path', { d: `M${a.x},${a.y + 7} V${b.y} H${b.x - 7}`, class: 'edge' }, svg);
  }
  for (const { n } of rows) {
    const p = pos.get(n.id);
    const g = svgEl('g', { class: 'node' + (n.id === state.selectedRunId ? ' selected' : ''), transform: `translate(${p.x},${p.y})` }, svg);
    // ensemble tick box (ensemble_members selection, process 6)
    const ticked = state.ensembleTicks.has(n.id);
    const box = svgEl('rect', { x: -30 - p.x + 34, y: -6, width: 12, height: 12, rx: 2, class: 'tick-box' + (ticked ? ' on' : '') }, g);
    svgEl('title', {}, box).textContent = 'Add to / remove from the ensemble being assembled';
    box.addEventListener('click', (e) => { e.stopPropagation(); ticked ? state.ensembleTicks.delete(n.id) : state.ensembleTicks.add(n.id); renderRunsPanel(); });
    if (ticked) svgEl('path', { d: `M${-27 - p.x + 34},0 l3,3 l5,-6`, class: 'tick-mark' }, g);
    const sel = svgEl('g', { style: 'cursor:pointer' }, g);
    sel.addEventListener('click', () => selectRun(n.id));
    svgEl('rect', { x: -10, y: -12, width: width - p.x - 4, height: 24, class: 'hit' }, sel);
    svgEl('circle', { r: 7, fill: STATUS_COLORS[n.status] || '#999', class: 'status-dot' }, sel);
    if (n.status === 'running' || n.status === 'preprocessing') {
      const frac = Math.max(0, (n.progress.hour + 1) / (n.progress.of + 1));
      const a = frac * 2 * Math.PI - Math.PI / 2;
      svgEl('path', { d: `M0,-10 A10,10 0 ${frac > 0.5 ? 1 : 0} 1 ${10 * Math.cos(a)},${10 * Math.sin(a)}`, class: 'progress-arc' }, sel);
    }
    const label = svgEl('text', { x: 14, y: 4, class: 'node-label' }, sel);
    label.textContent = `${n.id}${n.name && n.name !== n.id ? ' · ' + n.name : ''}`;
    const sub = svgEl('text', { x: 14 + Math.min(150, label.textContent.length * 6.4) + 6, y: 4, class: 'node-sub' }, sel);
    sub.textContent = n.status === 'running' ? `${n.progress.hour + 1}/${n.progress.of + 1}h` : n.status;
  }
}

function workflowHtml(r) {
  return `<div class="workflow">${r.tasks.map((t) => `
    <div class="task ${t.status}" title="${esc(t.message || '')}">
      <div class="task-name">${esc(t.label)}</div>
      <div class="task-status">${t.status}${t.reuseFrom ? ` ← ${t.reuseFrom}` : ''}</div>
    </div>`).join('<div class="arrow">↓</div>')}</div>`;
}

let detailsKey = null;
function renderDetails() {
  const el = document.getElementById('run-details');
  const r = state.runDetails;
  const key = JSON.stringify(r);
  if (key === detailsKey) return;
  detailsKey = key;
  if (!r) { el.innerHTML = '<p class="muted">Select a run in the graph.</p>'; return; }
  const s = r.config.settings;
  const active = ['queued', 'preprocessing', 'running'].includes(r.status);
  const frac = Math.max(0, (r.progress.hour + 1) / (r.progress.of + 1));
  el.innerHTML = `
    <div class="details-head"><b>${esc(r.config.id)}</b> ${r.config.name !== r.config.id ? esc(r.config.name) : ''}
      <span class="badge" style="background:${STATUS_COLORS[r.status]}">${r.status}</span></div>
    ${r.config.parentId ? `<div class="muted">child of ${esc(r.config.parentId)}</div>` : ''}
    <div class="progress"><div style="width:${(frac * 100).toFixed(0)}%"></div></div>
    <div class="muted">forecast hour ${r.progress.hour + 1 > 0 ? r.progress.hour : '–'} / ${r.progress.of}${r.error ? ` · <span class="err">${esc(r.error)}</span>` : ''}</div>
    <table class="kv">
      <tr><td>start</td><td>${s.start.slice(0, 16).replace('T', ' ')}Z, ${s.duration} h</td></tr>
      <tr><td>ICBC</td><td>${s.icbc}</td></tr>
      <tr><td>grid</td><td>${r.config.domains.map((d) => `${d.id} ${d.resolution} km (${d.grid.nx}×${d.grid.ny})`).join('<br>')}</td></tr>
      <tr><td>physics</td><td>MP ${s.microphysics} · CU ${s.cumulus} · PBL ${s.pbl}</td></tr>
    </table>
    <div class="actions">
      <button id="act-abort" ${active ? '' : 'disabled'} title="Abort this run">Abort</button>
      <button id="act-restart" ${['failed', 'aborted'].includes(r.status) ? '' : 'disabled'} title="Restart from the failed task / last output hour">Restart</button>
      <button id="act-derive" title="Create a child simulation with modified settings">Derive child…</button>
      <button id="act-open" class="primary">Explore ▸</button>
    </div>
    <details open><summary>Workflow</summary>${workflowHtml(r)}</details>`;
  // process 3: human specify run_action → tool_2 execute → run_status
  const act = async (action) => {
    try { const res = await api(`/api/runs/${r.config.id}/action`, { body: { action } }); toast(`${r.config.id}: ${action} → ${res.status}`); await refreshGraph(); }
    catch (e) { toast(e.message, 'error'); }
  };
  el.querySelector('#act-abort').onclick = () => { if (confirm(`Abort ${r.config.id}?`)) act('abort'); };
  el.querySelector('#act-restart').onclick = () => act('restart');
  el.querySelector('#act-derive').onclick = () => { bus.emit('derive', r); showTab('setup'); };
  el.querySelector('#act-open').onclick = () => showTab('run');
}

let builderKey = null;
function renderEnsembleBuilder() {
  const el = document.getElementById('ensemble-builder');
  const n = state.ensembleTicks.size;
  if (builderKey === n) return; // keep focus in the name field while polling re-renders
  builderKey = n;
  const keepName = el.querySelector('#ens-name')?.value || '';
  el.innerHTML = `
    <div><b>Assemble ensemble</b> <span class="muted">— tick runs in the graph (${n} selected)</span></div>
    <div class="row"><input id="ens-name" placeholder="ensemble name" value="${esc(keepName)}">
      <button id="ens-create" ${n >= 2 ? '' : 'disabled'} class="primary">Create</button></div>
    <div class="row"><button id="ens-all" class="link">tick all</button><button id="ens-none" class="link">clear</button></div>`;
  el.querySelector('#ens-all').onclick = () => { state.graph.nodes.forEach((x) => state.ensembleTicks.add(x.id)); renderRunsPanel(); };
  el.querySelector('#ens-none').onclick = () => { state.ensembleTicks.clear(); renderRunsPanel(); };
  // process 6: tool_1 compose ensemble_members → ensemble
  el.querySelector('#ens-create').onclick = async () => {
    try {
      const ens = await api('/api/ensembles', { body: { name: el.querySelector('#ens-name').value, members: [...state.ensembleTicks] } });
      state.ensembleTicks.clear(); el.querySelector('#ens-name').value = ''; builderKey = null;
      await refreshEnsembles();
      bus.emit('openEnsemble', ens.id);
      showTab('ensemble');
      toast(`Ensemble "${ens.name}" created with ${ens.members.length} members`);
      renderRunsPanel();
    } catch (e) { toast(e.message, 'error'); }
  };
}
