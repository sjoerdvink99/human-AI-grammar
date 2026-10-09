// Ensemble view — process 7 (ensemble statistics) and process 8 (scenario probabilities).
import { state, api, bus, refreshEnsembles, toast, selectRun } from './app.js';
import { heatMatrix, drawFieldMap, colorbar, fmtTime, fmt } from './charts.js';

const $ = (id) => document.getElementById(id);
let current = null; // ensemble id
let fields = null; // ensemble_fields summary
let ensTime = null; // ensemble_time
let scenario = null; // last scenario + result
let scenarioTime = null; // scenario_time

const latLabels = (grid) => Array.from({ length: grid.ny }, (_, j) => `${(grid.lat0 + j * grid.dlat).toFixed(1)}°N`).reverse();
const flipRows = (m) => [...m].reverse();
const transpose = (timeRows, ny) => Array.from({ length: ny }, (_, j) => timeRows.map((r) => (r ? r[j] : null)));
const rangeOf = (arrs) => { let lo = Infinity, hi = -Infinity; for (const a of arrs) for (const v of a || []) if (v !== null && v !== undefined) { if (v < lo) lo = v; if (v > hi) hi = v; } return lo === Infinity ? [0, 1] : [lo, hi]; };

function renderList() {
  const sel = $('ens-select');
  sel.innerHTML = state.ensembles.length ? state.ensembles.map((e) => `<option value="${e.id}">${e.name} (${e.members.length} runs)</option>`).join('') : '<option value="">— no ensembles: tick runs in the runs graph —</option>';
  if (current && state.ensembles.find((e) => e.id === current)) sel.value = current;
  else current = state.ensembles[0]?.id || null;
}

// [tool_1 extract] ensemble → ensemble_fields
async function loadFields() {
  if (!current) { $('ens-summary').innerHTML = ''; return; }
  const variable = $('es-var').value;
  fields = await api(`/api/ensembles/${current}/fields?var=${variable}`);
  const ens = state.ensembles.find((e) => e.id === current);
  $('ens-summary').innerHTML = `<b>${ens.name}</b> · members ${fields.members.map((m, k) => `<a href="#" data-run="${m.id}">${m.id}</a> <span class="muted">(${m.status}, ${fields.memberHours[k]} h)</span>`).join(', ')}
    · common grid ${fields.grid.nx}×${fields.grid.ny} · ${fields.valid.length} valid times${fields.valid.length ? ` (${fmtTime(fields.valid[0])} – ${fmtTime(fields.valid[fields.valid.length - 1])})` : ''}`;
  $('ens-summary').querySelectorAll('[data-run]').forEach((a) => a.onclick = (e) => { e.preventDefault(); selectRun(a.dataset.run); });
  if (fields.valid.length && !$('sc-from').value) {
    $('sc-from').value = fields.valid[0].slice(0, 16); $('sc-to').value = fields.valid[fields.valid.length - 1].slice(0, 16);
  }
}

// [tool_1 execute] ensemble_statistics → [tool_1 translate] ensemble_views
async function computeStats() {
  if (!current) return;
  const variable = $('es-var').value, statistic = $('es-stat').value, windowAgg = $('es-wagg').value;
  const q = new URLSearchParams({ var: variable, statistic, windowAgg });
  if (ensTime) { q.set('t0', ensTime[0]); q.set('t1', ensTime[1]); }
  const st = await api(`/api/ensembles/${current}/stats?${q}`);
  const meta = state.meta.variables[variable];
  if (!st.valid.length) { $('es-info').textContent = 'No member output yet.'; return; }
  const cols = st.valid.map(fmtTime);
  const onBrush = (a, b) => { ensTime = [a, b]; computeStats(); }; // human select ensemble_time
  const memberRange = rangeOf(st.memberMatrix);
  heatMatrix($('es-members'), { values: st.memberMatrix, rowLabels: st.members.map((m) => m.id), colLabels: cols, cmap: meta.cmap, range: memberRange, brush: st.window, onBrush, width: 600, cellH: 16, rowTitle: 'member' });
  colorbar($('es-members-cbar'), { range: memberRange, cmap: meta.cmap, unit: meta.unit, label: `domain mean of ${meta.label} per member` });
  const statCmap = ['std', 'range'].includes(statistic) ? 'spread' : meta.cmap;
  const latM = flipRows(transpose(st.latMatrix, st.grid.ny));
  const latRange = rangeOf(latM);
  heatMatrix($('es-lat'), { values: latM, rowLabels: latLabels(st.grid), colLabels: cols, cmap: statCmap, range: latRange, brush: st.window, onBrush, width: 600, rowTitle: 'lat' });
  colorbar($('es-lat-cbar'), { range: latRange, cmap: statCmap, unit: meta.unit, label: `ensemble ${statistic}, zonal mean by latitude` });
  const vals = st.map.filter((v) => v !== null);
  const range = [Math.min(...vals), Math.max(...vals)];
  drawFieldMap($('es-map'), { grid: st.grid, values: st.map, range, cmap: statCmap, maxW: 520, maxH: 400 });
  const [a, b] = st.window;
  colorbar($('es-map-cbar'), { range, cmap: statCmap, unit: meta.unit, label: `${windowAgg} over ${cols[a]} – ${cols[b]} of ensemble ${statistic}` });
  $('es-info').innerHTML = `Window <b>${cols[a]} – ${cols[b]}</b> ${ensTime ? '<button class="link" id="es-clear">clear</button>' : '<span class="muted">— drag across either heat matrix to choose a time window</span>'} · members with output per time: ${Math.min(...st.available)}–${Math.max(...st.available)} of ${st.members.length}`;
  $('es-clear')?.addEventListener('click', () => { ensTime = null; computeStats(); });
}

function readScenario() { // scenario
  return {
    var: $('sc-var').value, op: $('sc-op').value, threshold: Number($('sc-thr').value), accumHours: Number($('sc-acc').value),
    from: $('sc-from').value ? $('sc-from').value + ':00Z' : null, to: $('sc-to').value ? $('sc-to').value + ':00Z' : null,
  };
}

// [tool_1 execute] scenario_probabilities → [tool_1 translate] scenario_views
async function computeScenario(timeIndex = null) {
  if (!current) return;
  const sc = readScenario();
  let res;
  try { res = await api(`/api/ensembles/${current}/scenario`, { body: { ...sc, timeIndex } }); } catch (e) { $('sc-info').innerHTML = `<span class="err">${e.message}</span>`; return; }
  scenario = res; scenarioTime = res.timeIndex;
  const meta = state.meta.variables[sc.var];
  if (!res.valid.length) { $('sc-info').textContent = 'No ensemble output inside the chosen time window.'; return; }
  const cols = res.valid.map(fmtTime);
  const onClick = (c) => computeScenario(c); // human select scenario_time
  const latM = flipRows(transpose(res.latMatrix, res.grid.ny));
  heatMatrix($('sc-lat'), { values: latM, rowLabels: latLabels(res.grid), colLabels: cols, cmap: 'prob', range: [0, 1], highlightCol: scenarioTime, onClick, width: 600, rowTitle: 'lat' });
  const memR = [0, Math.max(0.01, rangeOf(res.memberMatrix)[1])];
  heatMatrix($('sc-members'), { values: res.memberMatrix, rowLabels: res.members.map((m) => m.id), colLabels: cols, cmap: 'prob', range: memR, highlightCol: scenarioTime, onClick, width: 600, cellH: 16, rowTitle: 'member' });
  colorbar($('sc-lat-cbar'), { range: [0, 1], cmap: 'prob', label: 'probability (zonal mean) — click a column to map that time' });
  colorbar($('sc-members-cbar'), { range: memR, cmap: 'prob', label: 'fraction of domain where each member meets the scenario' });
  if (res.mapAt) drawFieldMap($('sc-map-at'), { grid: res.grid, values: res.mapAt, range: [0, 1], cmap: 'prob', maxW: 400, maxH: 320, title: `P at ${cols[scenarioTime]}` });
  drawFieldMap($('sc-map-any'), { grid: res.grid, values: res.anyMap, range: [0, 1], cmap: 'prob', maxW: 400, maxH: 320, title: `P at least once ${cols[0]} – ${cols[cols.length - 1]}` });
  colorbar($('sc-map-cbar'), { range: [0, 1], cmap: 'prob', label: 'fraction of member runs' });
  const desc = `${meta.label} ${sc.op} ${sc.threshold} ${sc.var === 'PRECIP' ? `mm in ${res.scenario.accumHours} h` : `${meta.unit} (mean over ${res.scenario.accumHours} h)`}`;
  const maxP = Math.max(...res.anyMap.filter((v) => v !== null));
  $('sc-info').innerHTML = `Scenario: <b>${desc}</b> · selected time <b>${cols[scenarioTime]}</b> · highest probability of occurrence anywhere: <b>${fmt(maxP * 100, 0)}%</b> · members used per time ${Math.min(...res.nMembers)}–${Math.max(...res.nMembers)}`;
}

async function openEnsemble(id) {
  current = id || null; ensTime = null; scenario = null;
  renderList();
  try { await loadFields(); await computeStats(); } catch (e) { $('es-info').innerHTML = `<span class="err">${e.message}</span>`; }
}

export function initEnsemble() {
  const { variables, ensembleStats } = state.meta;
  const varOpts = Object.entries(variables).map(([k, v]) => `<option value="${k}">${v.label} (${v.unit})</option>`).join('');
  $('es-var').innerHTML = varOpts; $('sc-var').innerHTML = varOpts;
  $('es-stat').innerHTML = ensembleStats.map((s) => `<option>${s}</option>`).join('');
  $('es-wagg').innerHTML = ['mean', 'max', 'min', 'sum'].map((s) => `<option>${s}</option>`).join('');
  $('ens-select').addEventListener('change', (e) => openEnsemble(e.target.value));
  // human specify statistic_settings
  ['es-stat', 'es-wagg'].forEach((id) => $(id).addEventListener('change', () => computeStats().catch((e) => toast(e.message, 'error'))));
  $('es-var').addEventListener('change', async () => { ensTime = null; await loadFields(); await computeStats(); });
  $('sc-var').addEventListener('change', () => {
    const v = $('sc-var').value;
    const defaults = { PRECIP: ['>=', 5], T2: ['>=', 25], WSPD10: ['>=', 12], RH2: ['>=', 90], SLP: ['<=', 1000] };
    $('sc-op').value = defaults[v][0]; $('sc-thr').value = defaults[v][1];
    $('sc-unit').textContent = v === 'PRECIP' ? 'mm accumulated over' : `${variables[v].unit}, averaged over`;
  });
  // human specify scenario
  $('sc-form').addEventListener('submit', (e) => { e.preventDefault(); computeScenario(); });
  $('ens-refresh').onclick = () => openEnsemble(current).then(() => scenario && computeScenario(scenarioTime));
  $('ens-delete').onclick = async () => {
    if (!current || !confirm('Delete this ensemble? Member runs are kept.')) return;
    await api(`/api/ensembles/${current}`, { method: 'DELETE' }); current = null; await refreshEnsembles(); openEnsemble(state.ensembles[0]?.id);
  };
  bus.on('ensembles', renderList);
  bus.on('openEnsemble', (id) => openEnsemble(id));
  bus.on('tab', (t) => { if (t === 'ensemble' && !fields) openEnsemble(current || state.ensembles[0]?.id); });
}
