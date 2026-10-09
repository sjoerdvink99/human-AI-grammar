// Compare view — process 5: precip_features → PCA run_coordinates → run_scatter, coloured by color_setting.
import { state, api, bus, selectRun } from './app.js';
import { scatter, CATEGORY_COLORS, STATUS_COLORS, fmt } from './charts.js';

const $ = (id) => document.getElementById(id);
let data = null;
let lastKey = null;

const COLOR_BY = { icbc: 'ICBC source', microphysics: 'Microphysics', cumulus: 'Cumulus', pbl: 'PBL', resolution: 'Resolution', status: 'Run status', parent: 'Lineage (root run)' };

function rootOf(id, runs) {
  const byId = new Map(state.graph.nodes.map((n) => [n.id, n]));
  let n = byId.get(id); while (n && n.parentId && byId.get(n.parentId)) n = byId.get(n.parentId);
  return n ? n.id : id;
}

function propOf(run, key) {
  if (key === 'status') return run.status;
  if (key === 'parent') return rootOf(run.runId);
  return String(run.settings[key]);
}

async function load() {
  if (state.tab !== 'compare') return;
  const key = JSON.stringify(state.graph.nodes.map((n) => [n.id, n.status, n.progress.hour]));
  if (key === lastKey) return;
  lastKey = key;
  data = await api('/api/compare'); // precip_features + run_coordinates
  render();
}

function render() {
  if (!data) return;
  const colorKey = $('cmp-color').value; // color_setting
  const cats = [...new Set(data.runs.map((r) => propOf(r, colorKey)))].sort();
  const colorFor = (v) => (colorKey === 'status' ? STATUS_COLORS[v] : CATEGORY_COLORS[cats.indexOf(v) % CATEGORY_COLORS.length]);
  const points = data.runs.length >= 2 ? data.runs.map((r) => ({
    id: r.runId, x: r.coord[0], y: r.coord[1], color: colorFor(propOf(r, colorKey)),
    label: `${r.runId} ${r.name !== r.runId ? r.name : ''}\n${r.settings.icbc} · ${r.settings.resolution} km · ${r.settings.microphysics} · ${r.settings.cumulus} · ${r.settings.pbl}\nstatus ${r.status}, ${r.hours} output hours`,
  })) : [];
  scatter($('cmp-scatter'), {
    points, width: 560, height: 420, selectedId: state.selectedRunId,
    xLabel: `PC1 (${(data.explained[0] * 100).toFixed(0)}% of variance)`, yLabel: `PC2 (${(data.explained[1] * 100).toFixed(0)}% of variance)`,
    onClick: (p) => selectRun(p.id),
  });
  $('cmp-legend').innerHTML = `<b>${COLOR_BY[colorKey]}</b>` + cats.map((c) => `<div><span class="swatch" style="background:${colorFor(c)}"></span>${c}</div>`).join('');
  $('cmp-table').innerHTML = `<table class="data"><thead><tr><th>run</th>${data.featureNames.map((f) => `<th>${f}</th>`).join('')}</tr></thead><tbody>
    ${data.runs.map((r) => `<tr class="${r.runId === state.selectedRunId ? 'sel' : ''}" data-id="${r.runId}"><td><span class="swatch" style="background:${colorFor(propOf(r, colorKey))}"></span>${r.runId}</td>${r.features.map((v) => `<td>${fmt(v)}</td>`).join('')}</tr>`).join('')}
  </tbody></table>`;
  $('cmp-table').querySelectorAll('tr[data-id]').forEach((tr) => tr.onclick = () => selectRun(tr.dataset.id));
  $('cmp-note').textContent = data.runs.length < 2 ? 'At least two runs with two or more output hours are needed for the projection.' :
    `${data.runs.length} runs projected by PCA of nine standardised precipitation statistics (outer domain d01, output available so far). Nearby points predict similar rainfall.`;
}

export function initCompare() {
  $('cmp-color').innerHTML = Object.entries(COLOR_BY).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  $('cmp-color').addEventListener('change', render); // human specify color_setting → tool_1 translate
  bus.on('tab', (t) => { if (t === 'compare') { lastKey = null; load(); } });
  bus.on('graph', () => load());
  bus.on('selectRun', () => render());
}
