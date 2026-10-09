// Run view — process 2: explore an individual simulation at runtime.
// display_settings → run_charts (time chart + map); time_window brushed on the chart updates the
// map; grid_point clicked on the map updates the time chart.
import { state, api, bus } from './app.js';
import { lineChart, drawFieldMap, colorbar, fmtTime, fmt } from './charts.js';

const $ = (id) => document.getElementById(id);
let view = { window: null, point: null }; // time_window, grid_point
let lastKey = null;
let mapHandle = null;
let busy = false;

function settings() { // display_settings
  return { domain: $('rv-domain').value, variable: $('rv-var').value, spatialAgg: $('rv-sagg').value, temporalAgg: $('rv-tagg').value };
}

async function update(force = false) {
  if (state.tab !== 'run' || busy) return;
  const r = state.runDetails;
  if (!r || r.config.id !== state.selectedRunId) { $('rv-title').textContent = 'Select a run in the runs graph'; return; }
  const doms = r.config.domains.map((d) => d.id);
  if ([...$('rv-domain').options].map((o) => o.value).join() !== doms.join()) {
    $('rv-domain').innerHTML = doms.map((d) => `<option>${d}</option>`).join('');
    view.point = null;
  }
  const s = settings();
  const nOut = r.outputs[s.domain] || 0;
  const key = JSON.stringify([r.config.id, s, view, nOut]);
  if (!force && key === lastKey) return;
  lastKey = key;
  busy = true;
  try {
    const q = new URLSearchParams({ domain: s.domain, var: s.variable, spatialAgg: s.spatialAgg, temporalAgg: s.temporalAgg });
    if (view.window) { q.set('t0', view.window[0]); q.set('t1', view.window[1]); }
    if (view.point) { q.set('pi', view.point.i); q.set('pj', view.point.j); }
    const st = await api(`/api/runs/${r.config.id}/stats?${q}`); // field_data → field_statistics
    render(st, s, r);
  } catch (e) { $('rv-title').textContent = e.message; } finally { busy = false; }
}

function render(st, s, r) {
  const meta = state.meta.variables[s.variable];
  const live = ['running', 'preprocessing', 'queued'].includes(r.status);
  $('rv-title').innerHTML = `<b>${r.config.id}</b> · ${s.domain} · ${meta.label} <span class="badge small ${live ? 'live' : ''}">${live ? 'live — updating as output arrives' : r.status}</span>`;
  if (!st.series.length) {
    lineChart($('rv-chart'), { labels: [], series: [] });
    $('rv-map-info').textContent = 'No output files yet.';
    const c = $('rv-map'); c.getContext('2d').clearRect(0, 0, c.width, c.height);
    return;
  }
  const labels = st.valid.map(fmtTime);
  const series = [{ values: st.series, color: '#2b8cbe', label: `domain ${s.spatialAgg}` }];
  if (st.pointSeries) series.push({ values: st.pointSeries.values, color: '#d95f02', label: `point ${st.pointSeries.lat}°N ${st.pointSeries.lon}°E` });
  // [human select] time_window on the chart → [tool_1 translate] map
  lineChart($('rv-chart'), {
    labels, series, yLabel: meta.unit, window: view.window, width: 600,
    onBrush: (a, b) => { view.window = [a, b]; update(); },
  });
  const [a, b] = st.window;
  const vals = st.map.filter((v) => v !== null);
  let range = [Math.min(...vals), Math.max(...vals)];
  if (s.variable === 'PRECIP') range = [0, Math.max(0.5, range[1])];
  const unit = s.temporalAgg === 'sum' && s.variable === 'PRECIP' ? 'mm' : meta.unit;
  mapHandle = drawFieldMap($('rv-map'), { grid: st.grid, values: st.map, range, cmap: meta.cmap, marker: view.point, maxW: 600, maxH: 440 });
  colorbar($('rv-cbar'), { range, cmap: meta.cmap, unit, label: `${s.temporalAgg} of ${meta.label} over ${labels[a]} – ${labels[b]}` });
  $('rv-map-info').innerHTML = `Window: <b>${labels[a]} – ${labels[b]}</b> (${b - a + 1} h) ${view.window ? '<button class="link" id="rv-clear-window">clear window</button>' : '<span class="muted">— drag on the chart to choose a time window</span>'}
    · ${view.point ? `point <b>${st.pointSeries?.lat}°N ${st.pointSeries?.lon}°E</b> <button class="link" id="rv-clear-point">clear point</button>` : '<span class="muted">click the map to inspect a location</span>'}
    · latest ${s.spatialAgg}: <b>${fmt(st.series[st.series.length - 1])} ${meta.unit}</b>`;
  $('rv-clear-window')?.addEventListener('click', () => { view.window = null; update(); });
  $('rv-clear-point')?.addEventListener('click', () => { view.point = null; update(); });
}

export function initRunView() {
  const { variables, spatialAggs, temporalAggs } = state.meta;
  $('rv-var').innerHTML = Object.entries(variables).map(([k, v]) => `<option value="${k}">${v.label} (${v.unit})</option>`).join('');
  $('rv-sagg').innerHTML = spatialAggs.map((a) => `<option>${a}</option>`).join('');
  $('rv-tagg').innerHTML = temporalAggs.map((a) => `<option>${a}</option>`).join('');
  // human specify display_settings
  ['rv-domain', 'rv-var', 'rv-sagg', 'rv-tagg'].forEach((id) => $(id).addEventListener('change', (e) => {
    if (id === 'rv-domain') view.point = null;
    if (id === 'rv-var') $('rv-tagg').value = $('rv-var').value === 'PRECIP' ? 'sum' : 'mean';
    update();
  }));
  $('rv-tagg').value = 'sum';
  // [human select] grid_point on the map → [tool_1 translate] time chart
  $('rv-map').addEventListener('click', (e) => {
    if (!mapHandle) return;
    const r = e.target.getBoundingClientRect();
    const c = mapHandle.cellAt(e.clientX - r.left, e.clientY - r.top);
    if (c) { view.point = { i: c.i, j: c.j }; update(); }
  });
  bus.on('selectRun', () => { view = { window: null, point: null }; lastKey = null; });
  bus.on('tab', (t) => { if (t === 'run') update(true); });
  setInterval(() => update(), 1500); // follow the run while it writes output
}
