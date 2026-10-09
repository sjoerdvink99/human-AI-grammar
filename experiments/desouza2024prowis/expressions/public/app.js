import { drawField, legend, lineChart, scatter, svgEl, extent, colorAt, PALETTE, VAR_CMAP } from './charts.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

async function api(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

const STATUS_COLOR = { queued: '#9aa5b1', preprocessing: '#b48a1c', running: '#2a6fbb', paused: '#e0752d', completed: '#3a9b5c', cancelled: '#6b7178', failed: '#c43d4b' };
const badge = (st) => `<span class="badge" style="background:${STATUS_COLOR[st] || '#999'}">${st}</span>`;

// ---------------------------------------------------------------- application state
const S = {
  base: null,              // domain_map_1
  server: null,            // runs_graph, runs, tasks, workflows, ensembles
  regions: [],             // domain_regions_1 (selection spatial)*
  selectedRun: null,       // selected_run_1 / parent_run_1 (selection graph)
  mode: 'inspect',
  picks: new Set(),        // ensemble_members_1 (selection graph)*
  branchFor: null,
  tab: 'charts',
  display: { variable: 'RAIN', domain: 'd01', line: 'mean' }, // display_settings_1
  timeWindow: null,        // time_window_1 (selection numeric)
  gridPoint: null,         // grid_point_1 (selection spatial)
  charts: null, windowMaps: null, pointSeries: null, chartsSig: '', chartsAt: 0,
  colorSetting: 'experiment', // color_setting_1
  similarity: null, simSig: '',
  ensResult: null, ensTime: 0,     // ensemble_statistics_1, ensemble_time_1
  scenResult: null, scenTime: 0,   // scenario_probabilities_1, scenario_time_1
};
const runById = (id) => S.server?.runs.find((r) => r.id === id);

// ================================================================ Process 1
const MAP = { W: 600, H: 375 };
let baseImage = null;

function mapXY(lon, lat) {
  const b = S.base.bbox;
  return [((lon - b.lon0) / (b.lon1 - b.lon0)) * MAP.W, MAP.H - ((lat - b.lat0) / (b.lat1 - b.lat0)) * MAP.H];
}
function mapLonLat(x, y) {
  const b = S.base.bbox;
  return [b.lon0 + (x / MAP.W) * (b.lon1 - b.lon0), b.lat0 + ((MAP.H - y) / MAP.H) * (b.lat1 - b.lat0)];
}

function elevColor(e) {
  if (e <= 0) { const t = Math.min(1, -e / 1500); return [170 - 60 * t, 205 - 50 * t, 230 - 30 * t]; }
  const t = Math.min(1, e / 2600);
  if (t < 0.35) return [140 + 60 * t, 185 - 20 * t, 120 + 10 * t];
  if (t < 0.7) return [190 + 20 * (t - 0.35), 170 - 60 * (t - 0.35), 120 - 40 * (t - 0.35)];
  return [160 + 120 * (t - 0.7), 140 + 150 * (t - 0.7), 130 + 160 * (t - 0.7)];
}

function buildBaseImage() {
  const { nx, ny, elevation } = S.base;
  const off = document.createElement('canvas');
  off.width = nx; off.height = ny;
  const ctx = off.getContext('2d');
  const img = ctx.createImageData(nx, ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = elevColor(elevation[j * nx + i]);
    const p = ((ny - 1 - j) * nx + i) * 4;
    img.data[p] = c[0]; img.data[p + 1] = c[1]; img.data[p + 2] = c[2]; img.data[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  baseImage = off;
}

function drawDomainMap(preview) {
  const cv = $('#domain-map'), ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(baseImage, 0, 0, MAP.W, MAP.H);
  ctx.strokeStyle = '#0002'; ctx.lineWidth = 1; ctx.fillStyle = '#0006'; ctx.font = '10px system-ui';
  const b = S.base.bbox;
  for (let lon = Math.ceil(b.lon0 / 5) * 5; lon <= b.lon1; lon += 5) {
    const [x] = mapXY(lon, b.lat0); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, MAP.H); ctx.stroke(); ctx.fillText(`${lon}°`, x + 2, MAP.H - 3);
  }
  for (let lat = Math.ceil(b.lat0 / 5) * 5; lat <= b.lat1; lat += 5) {
    const [, y] = mapXY(b.lon0, lat); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(MAP.W, y); ctx.stroke(); ctx.fillText(`${lat}°`, 2, y - 2);
  }
  const all = preview ? [...S.regions, preview] : S.regions;
  all.forEach((r, k) => {
    const [x0, y0] = mapXY(Math.min(r.lon0, r.lon1), Math.max(r.lat0, r.lat1));
    const [x1, y1] = mapXY(Math.max(r.lon0, r.lon1), Math.min(r.lat0, r.lat1));
    ctx.strokeStyle = k === 0 ? '#c2187d' : '#1f2d3a'; ctx.lineWidth = 2;
    ctx.setLineDash(r === preview ? [5, 4] : []);
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    ctx.fillStyle = k === 0 ? '#c2187d14' : '#1f2d3a14'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.fillStyle = ctx.strokeStyle; ctx.font = 'bold 12px system-ui'; ctx.fillText(`d0${k + 1}`, x0 + 4, y0 + 14);
  });
  ctx.setLineDash([]);
}

function renderRegions() {
  $('#regions').innerHTML = S.regions.map((r, k) => `<li><b>d0${k + 1}</b>${r.lon0.toFixed(1)}…${r.lon1.toFixed(1)}°E, ${r.lat0.toFixed(1)}…${r.lat1.toFixed(1)}°N <button data-k="${k}" title="remove">✕</button></li>`).join('')
    + (S.regions.length ? '<li><button id="clear-regions">clear all</button></li>' : '');
  $$('#regions button[data-k]').forEach((b) => (b.onclick = () => { S.regions.splice(Number(b.dataset.k), 1); renderRegions(); drawDomainMap(); }));
  $('#clear-regions')?.addEventListener('click', () => { S.regions = []; renderRegions(); drawDomainMap(); });
}

function initDomainMap() {
  const cv = $('#domain-map');
  let start = null;
  const pos = (ev) => { const r = cv.getBoundingClientRect(); return mapLonLat(((ev.clientX - r.left) / r.width) * MAP.W, ((ev.clientY - r.top) / r.height) * MAP.H); };
  const box = (a, b) => ({ lon0: Math.min(a[0], b[0]), lon1: Math.max(a[0], b[0]), lat0: Math.min(a[1], b[1]), lat1: Math.max(a[1], b[1]) });
  cv.onpointerdown = (ev) => { start = pos(ev); cv.setPointerCapture(ev.pointerId); };
  cv.onpointermove = (ev) => {
    const p = pos(ev);
    $('#map-coord').textContent = `${p[0].toFixed(2)}°E ${p[1].toFixed(2)}°N`;
    if (start) drawDomainMap(box(start, p));
  };
  cv.onpointerup = (ev) => {
    if (!start) return;
    const r = box(start, pos(ev)); start = null;
    if (r.lon1 - r.lon0 >= 1 && r.lat1 - r.lat0 >= 1) {
      if (S.regions.length >= 3) setMsg('#setup-msg', 'At most three domains (d01–d03).');
      else S.regions.push(r);
    }
    renderRegions(); drawDomainMap();
  };
  $('#run-settings').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const run_settings = Object.fromEntries(f.entries()); // run_settings_1
    run_settings.start = `${run_settings.start}:00Z`;
    try {
      const out = await api('/api/experiments', { label: run_settings.label, run_settings, domain_regions: S.regions });
      setMsg('#setup-msg', `Launched ${out.experiment.label}: ${out.runs.length} run(s), ${out.tasks} tasks queued.`, true);
      await poll();
    } catch (e) { setMsg('#setup-msg', e.message); }
  };
}

function setMsg(sel, text, ok = false) { const el = $(sel); el.textContent = text; el.classList.toggle('ok', ok); }

// ================================================================ runs_graph (Processes 3, 4, 6)
let graphSig = '';
function renderGraph() {
  const g = S.server.graph, svg = $('#runs-graph');
  $('#graph-empty').hidden = g.nodes.length > 0;
  // Only rebuild when structure, status or selection change, so clicks are not lost; progress updates in place.
  const sig = JSON.stringify([g.version, g.nodes.length, S.server.runs.map((r) => r.status), S.selectedRun, [...S.picks]]);
  if (sig === graphSig) {
    for (const r of S.server.runs) svg.querySelector(`[data-progress="${r.id}"]`)?.setAttribute('width', 40 * r.progress);
    return;
  }
  graphSig = sig;
  svg.innerHTML = '';
  if (!g.nodes.length) return;
  const kids = new Map();
  for (const n of g.nodes) if (n.parent) (kids.get(n.parent) || kids.set(n.parent, []).get(n.parent)).push(n);
  const pos = new Map();
  let row = 0, maxDepth = 0;
  const visit = (n, depth) => { pos.set(n.id, { x: 14 + depth * 150, y: 16 + row++ * 24 }); maxDepth = Math.max(maxDepth, depth); (kids.get(n.id) || []).forEach((c) => visit(c, depth + 1)); };
  g.nodes.filter((n) => !n.parent).forEach((n) => visit(n, 0));
  svg.setAttribute('width', 14 + maxDepth * 150 + 260); svg.setAttribute('height', row * 24 + 16);
  for (const e of g.edges) {
    const a = pos.get(e.source), b = pos.get(e.target);
    if (!a || !b) continue;
    svgEl('path', { d: `M${a.x},${a.y} V${b.y} H${b.x}`, class: 'edge' }, svg);
    const keys = Object.keys(e.diff || {}).filter((k) => k !== 'member');
    if (keys.length) svgEl('text', { x: a.x + 8, y: b.y - 3, class: 'edge-label' }, svg).textContent = keys.map((k) => `${k}=${e.diff[k][1]}`).join(' ');
  }
  for (const n of g.nodes) {
    const p = pos.get(n.id);
    const run = runById(n.id);
    const cls = ['node', S.selectedRun === n.id ? 'sel' : '', S.picks.has(n.id) ? 'pick' : '', n.pending ? 'pending' : ''].join(' ');
    const el = svgEl('g', { class: cls, transform: `translate(${p.x},${p.y})` }, svg);
    if (n.kind === 'experiment') {
      svgEl('rect', { x: -7, y: -7, width: 14, height: 14, fill: '#1f2d3a', rx: 2, class: 'exp' }, el);
      svgEl('text', { x: 12, y: 4, 'font-weight': 600 }, el).textContent = n.label;
    } else {
      svgEl('circle', { r: 7, fill: STATUS_COLOR[run?.status] || '#ccc' }, el);
      const short = n.label.split(' · ').pop();
      svgEl('text', { x: 12, y: 4 }, el).textContent = `${n.id} ${short}`;
      svgEl('rect', { x: 100, y: -3, width: 40, height: 5, fill: '#e6e9ec' }, el);
      svgEl('rect', { x: 100, y: -3, width: 40 * (run?.progress || 0), height: 5, fill: STATUS_COLOR[run?.status] || '#ccc', 'data-progress': n.id }, el);
      svgEl('rect', { x: -9, y: -10, width: 150, height: 20, fill: 'transparent' }, el); // generous hit area
      if (n.summary) svgEl('text', { x: 146, y: 4, fill: '#556' }, el).textContent = `${n.summary.mean_accumulated_rain} mm`;
      svgEl('title', {}, el).textContent = `${n.label}\n${run?.status}${n.summary ? `\nmean accumulated rain ${n.summary.mean_accumulated_rain} mm, max ${n.summary.max_accumulated_rain} mm, mean T2 ${n.summary.mean_t2} °C` : ''}`;
      el.onclick = () => pickRun(n.id);
    }
  }
}

/** human select on runs_graph: selected_run / parent_run (inspect) or ensemble_members (ensemble mode) */
function pickRun(id) {
  if (S.mode === 'ensemble') {
    S.picks.has(id) ? S.picks.delete(id) : S.picks.add(id);
    renderPicker();
  } else {
    S.selectedRun = S.selectedRun === id ? null : id;
    if (S.branchFor && S.branchFor !== S.selectedRun) S.branchFor = null;
    renderBranch();
  }
  renderGraph(); renderRunDetail(); renderChartsSelection(); renderSimilarity();
}

function renderPicker() {
  $('#ensemble-picker').hidden = S.mode !== 'ensemble';
  const ids = [...S.picks];
  $('#ens-members').innerHTML = ids.length ? `Members (${ids.length}): ${ids.map((id) => `<b>${id}</b>`).join(', ')}` : 'Click run nodes (or scatter points) to add members';
}

function initGraphControls() {
  $$('#graph-mode button').forEach((b) => (b.onclick = () => {
    S.mode = b.dataset.mode;
    $$('#graph-mode button').forEach((x) => x.classList.toggle('on', x === b));
    renderPicker();
  }));
  $('#ens-create').onclick = async () => {
    try {
      const ens = await api('/api/ensembles', { members: [...S.picks], name: $('#ens-name').value.trim() || undefined }); // tool_1 compose
      setMsg('#ens-msg', `Composed ${ens.name} (${ens.members.length} members).`, true);
      S.picks.clear(); $('#ens-name').value = '';
      await poll();
      $$('.ens-select').forEach((s) => (s.value = ens.id));
      switchTab('ensemble');
    } catch (e) { setMsg('#ens-msg', e.message); }
  };
}

// ---- selected run detail: Process 3 (run_action) and Process 4 entry point
let detailSig = '';
function renderRunDetail() {
  const box = $('#run-info') || (() => { $('#run-detail').innerHTML = '<div id="run-info"></div><div id="branch-box"></div>'; return $('#run-info'); })();
  const run = runById(S.selectedRun);
  if (!run) { detailSig = ''; box.innerHTML = S.server.runs.length ? '<p class="hint">Select a run node to inspect, control or branch it.</p>' : ''; return; }
  const tasksNow = S.server.tasks.filter((t) => t.workflow === run.workflow && (t.run === run.id || !t.run));
  const sig = JSON.stringify([run.id, run.status, tasksNow.map((t) => t.status)]);
  if (sig === detailSig) {
    // update progress in place so buttons keep focus and clicks are not lost
    box.querySelector('.progress i').style.width = `${run.progress * 100}%`;
    for (const t of tasksNow) { const td = box.querySelector(`[data-task="${t.id}"]`); if (td) td.textContent = `${Math.round(t.progress * 100)}%`; }
    return;
  }
  detailSig = sig;
  const c = run.config;
  const can = {
    pause: ['queued', 'preprocessing', 'running'].includes(run.status),
    resume: run.status === 'paused',
    cancel: !['completed', 'cancelled'].includes(run.status),
    restart: !['queued', 'preprocessing'].includes(run.status),
  };
  const tasks = S.server.tasks.filter((t) => t.workflow === run.workflow && (t.run === run.id || !t.run));
  box.innerHTML = `
    <div class="row"><h3>${esc(run.label)} <small>(${run.id})</small></h3>${badge(run.status)}</div>
    <div class="progress"><i style="width:${run.progress * 100}%"></i></div>
    <div class="action-bar">
      ${['pause', 'resume', 'cancel', 'restart'].map((a) => `<button data-action="${a}" ${can[a] ? '' : 'disabled'}>${a}</button>`).join('')}
      <button id="open-branch" class="primary">Branch from this run…</button>
      <span id="action-msg" class="msg"></span>
    </div>
    <div class="detail-grid">
      <div>
        <h3>simulation_config (${c.id}, v${c.version})</h3>
        <table>
          ${['start', 'duration_h', 'dx_km', 'microphysics', 'cumulus', 'pbl', 'perturbation', 'member', 'member_seed'].map((k) => `<tr><th>${k}</th><td>${esc(c[k] ?? '—')}</td></tr>`).join('')}
          <tr><th>domains</th><td>${c.domains.map((d) => `${d.id} ${d.nx}×${d.ny} @${d.dx_km} km`).join('<br>')}</td></tr>
        </table>
      </div>
      <div>
        <h3>workflow ${run.workflow}</h3>
        <svg id="workflow-svg"></svg>
        <h3>wrf_tasks</h3>
        <table><tr><th>task</th><th>status</th><th>progress</th></tr>
          ${tasks.map((t) => `<tr><td>${t.step}${t.run ? '' : ' (shared)'}</td><td>${t.status}</td><td data-task="${t.id}">${Math.round(t.progress * 100)}%</td></tr>`).join('')}
        </table>
      </div>
    </div>`;
  $$('[data-action]', box).forEach((b) => (b.onclick = async () => {
    try { await api(`/api/runs/${run.id}/action`, { action: b.dataset.action }); await poll(); } // tool_2 execute
    catch (e) { setMsg('#action-msg', e.message); }
  }));
  $('#open-branch').onclick = () => { S.branchFor = run.id; renderBranch(); };
  renderWorkflow(run);
}

function renderWorkflow(run) {
  const wf = S.server.workflows.find((w) => w.id === run.workflow);
  const svg = $('#workflow-svg');
  if (!wf) return;
  const order = ['geogrid', 'ungrib', 'metgrid', 'real', 'wrf', 'post'];
  const runIds = [...new Set(wf.nodes.filter((n) => n.run).map((n) => n.run))];
  const H = Math.max(40, runIds.length * 22 + 10), W = 340;
  svg.setAttribute('width', W); svg.setAttribute('height', H); svg.innerHTML = '';
  const p = new Map();
  for (const n of wf.nodes) {
    const col = order.indexOf(n.step);
    const y = n.run ? 14 + runIds.indexOf(n.run) * 22 : H / 2;
    p.set(n.id, { x: 22 + col * 58, y });
  }
  for (const e of wf.edges) { const a = p.get(e.source), b = p.get(e.target); svgEl('path', { d: `M${a.x},${a.y} C${a.x + 30},${a.y} ${b.x - 30},${b.y} ${b.x},${b.y}`, class: 'edge' }, svg); }
  const tcol = { queued: '#d5dae0', running: '#2a6fbb', paused: '#e0752d', done: '#3a9b5c', cancelled: '#6b7178', failed: '#c43d4b' };
  for (const n of wf.nodes) {
    const t = S.server.tasks.find((x) => x.id === n.id);
    const q = p.get(n.id);
    const g = svgEl('g', { transform: `translate(${q.x},${q.y})` }, svg);
    svgEl('rect', { x: -22, y: -8, width: 44, height: 16, rx: 3, fill: tcol[t?.status] || '#ddd', stroke: n.run === run.id ? '#000' : 'none' }, g);
    svgEl('text', { y: 3, 'text-anchor': 'middle', fill: t?.status === 'queued' ? '#333' : '#fff', 'font-size': 9 }, g).textContent = n.step;
    svgEl('title', {}, g).textContent = `${n.id}: ${t?.status}`;
  }
}

// ---- Process 4: parent_run -> human modify simulation_config -> branch
function renderBranch() {
  const box = $('#branch-box');
  if (!box) return;
  const run = runById(S.branchFor);
  if (!run) { box.innerHTML = ''; return; }
  const c = run.config, P = S.server.physics;
  const opt = (name) => P[name].map((v) => `<option ${v === c[name] ? 'selected' : ''}>${v}</option>`).join('');
  box.innerHTML = `<div class="branch"><h3>Branch new run from ${run.id} (parent_run)</h3>
    <p class="hint">Edit the configuration; domains are locked so the new run stays comparable with its parent. The new run is added to the runs graph as a child of ${run.id}.</p>
    <form class="grid-form" id="branch-form">
      <label>Start (UTC) <input name="start" type="datetime-local" value="${c.start.slice(0, 16)}" /></label>
      <label>Duration (h) <input name="duration_h" type="number" min="3" max="72" value="${c.duration_h}" /></label>
      <label>Microphysics <select name="microphysics">${opt('microphysics')}</select></label>
      <label>Cumulus <select name="cumulus">${opt('cumulus')}</select></label>
      <label>PBL <select name="pbl">${opt('pbl')}</select></label>
      <label>IC perturbation <input name="perturbation" type="number" min="0" max="1" step="0.05" value="${c.perturbation}" /></label>
      <label>Member seed <input name="member_seed" type="number" value="${c.member_seed}" /></label>
      <label>Domains <input disabled value="${c.domains.map((d) => d.id).join(', ')} (locked)" /></label>
      <div class="actions"><button type="submit" class="primary">Launch branch</button> <button type="button" id="branch-cancel">Close</button></div>
      <div class="msg" id="branch-msg"></div>
    </form></div>`;
  $('#branch-cancel').onclick = () => { S.branchFor = null; renderBranch(); };
  $('#branch-form').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target).entries());
    const config = { ...f, start: `${f.start}:00Z`, duration_h: Number(f.duration_h), perturbation: Number(f.perturbation), member_seed: Number(f.member_seed) };
    try {
      const out = await api(`/api/runs/${run.id}/branch`, { config }); // simulation_config_2
      S.branchFor = null; S.selectedRun = out.run;
      await poll(); renderBranch();
    } catch (e) { setMsg('#branch-msg', e.message); }
  };
}

// ================================================================ Process 2: run charts
const VAR = (v) => S.server.variables[v];

async function loadCharts() {
  S.chartsAt = Date.now();
  const d = S.display;
  try {
    S.charts = await api(`/api/run-charts?variable=${d.variable}&domain=${d.domain}`); // field_data -> field_statistics
    await loadWindow(false);
    await loadPoint(false);
  } catch (e) { $('#run-charts').innerHTML = `<p class="msg">${esc(e.message)}</p>`; return; }
  renderCharts();
}

function maxT() { return Math.max(1, ...(S.charts?.runs || []).map((r) => r.stats.length - 1)); }

async function loadWindow(render = true) {
  const d = S.display, w = S.timeWindow || [0, maxT()];
  S.windowMaps = await api(`/api/run-charts/window?variable=${d.variable}&domain=${d.domain}&t0=${w[0]}&t1=${w[1]}`);
  if (render) renderCharts();
}

async function loadPoint(render = true) {
  const d = S.display;
  S.pointSeries = S.gridPoint ? await api(`/api/run-charts/point?variable=${d.variable}&domain=${d.domain}&lon=${S.gridPoint.lon}&lat=${S.gridPoint.lat}`) : null;
  if (render) renderCharts();
}

/** tool_1 translate: field_statistics + display_settings (+ time_window, grid_point) -> run_charts */
function renderCharts() {
  const el = $('#run-charts');
  const data = S.charts;
  if (!data || !data.runs.length) { el.innerHTML = '<p class="empty">No outputs yet for this domain.</p>'; return; }
  const v = S.display.variable, info = VAR(v);
  const wmap = new Map((S.windowMaps?.runs || []).map((r) => [r.run, r]));
  const pmap = new Map((S.pointSeries?.runs || []).map((r) => [r.run, r]));
  const aggUnit = info.accumulable ? 'mm' : info.unit;
  let [vmin, vmax] = extent([...wmap.values()].flatMap((r) => r.map));
  if (info.accumulable) vmin = 0;
  const cmap = VAR_CMAP[v];
  const line = S.display.line;
  const T = maxT();
  const ys = data.runs.flatMap((r) => r.stats.map((s) => s[line])).concat([...pmap.values()].flatMap((p) => (p.series || []).map((s) => s.value)));
  const yDomain = extent(ys);
  const w = S.timeWindow || [0, T];
  $('#window-label').innerHTML = S.timeWindow ? `time window +${w[0]}…+${w[1]} h <button id="clear-window">reset</button>` : '';
  $('#point-label').innerHTML = S.gridPoint ? `grid point ${S.gridPoint.lon.toFixed(2)}°E ${S.gridPoint.lat.toFixed(2)}°N <button id="clear-point">clear</button>` : '';
  $('#clear-window')?.addEventListener('click', () => { S.timeWindow = null; loadWindow(); });
  $('#clear-point')?.addEventListener('click', () => { S.gridPoint = null; loadPoint(); });
  legend($('#charts-legend'), cmap, vmin, vmax, `${aggUnit} (${info.accumulable ? 'sum' : 'mean'} over window)`);
  el.innerHTML = '';
  for (const r of data.runs) {
    const run = runById(r.run);
    const card = document.createElement('div');
    card.className = 'card' + (S.selectedRun === r.run ? ' sel' : '');
    card.dataset.run = r.run;
    card.innerHTML = `<h4><span>${esc(r.label)} <small>${r.run}</small></span>${badge(run?.status || '')}</h4><canvas></canvas><svg></svg>`;
    el.appendChild(card);
    $('h4', card).onclick = () => { S.mode = 'inspect'; $$('#graph-mode button').forEach((x) => x.classList.toggle('on', x.dataset.mode === 'inspect')); renderPicker(); pickRun(r.run); };
    const cv = $('canvas', card);
    cv.width = r.nx * 6; cv.height = r.ny * 6;
    const pt = pmap.get(r.run);
    drawField(cv, {
      nx: r.nx, ny: r.ny, land: r.land, values: wmap.get(r.run)?.map, cmap, vmin, vmax, bbox: r.bbox,
      marker: pt && pt.series ? { i: pt.i, j: pt.j } : null,
      onClick: (_i, _j, lon, lat) => { S.gridPoint = { lon, lat }; loadPoint(); }, // grid_point_1
    });
    const lines = [{ points: r.stats.map((s) => ({ t: s.t, value: s[line] })), color: pt?.series ? '#9aa5b1' : '#2a6fbb', width: pt?.series ? 1 : 1.8 }];
    if (pt?.series) lines.push({ points: pt.series, color: '#c2187d', width: 2 });
    lineChart($('svg', card), lines, {
      width: 300, height: 110, tDomain: [0, T], yDomain, brush: S.timeWindow,
      onBrush: (a, b) => { S.timeWindow = b > a ? [a, b] : [a, a]; loadWindow(); }, // time_window_1
    });
  }
}

function renderChartsSelection() { $$('#run-charts .card').forEach((c) => c.classList.toggle('sel', c.dataset.run === S.selectedRun)); }

function initDisplaySettings() {
  const form = $('#display-settings');
  $('[name=variable]', form).innerHTML = Object.entries(S.server.variables).map(([k, v]) => `<option value="${k}">${k} — ${v.name}</option>`).join('');
  $('[name=variable]', form).value = S.display.variable;
  $$('select', form).forEach((s) => (s.onchange = () => { S.display[s.name] = s.value; loadCharts(); })); // display_settings_1
}

// ================================================================ Process 5: run similarity
async function loadSimilarity() {
  try { S.similarity = await api('/api/similarity'); } catch (e) { $('#sim-info').textContent = e.message; return; }
  renderSimilarity();
}

function renderSimilarity() {
  const data = S.similarity;
  if (!data) return;
  const svg = $('#run-scatter');
  if (!data.runs.length) { svg.innerHTML = ''; $('#sim-info').textContent = 'Needs runs with at least two output hours.'; return; }
  $('#sim-info').textContent = `${data.runs.length} runs · PCA of accumulated-precipitation patterns · explained variance PC1 ${Math.round(data.explained[0] * 100)}%, PC2 ${Math.round((data.explained[1] || 0) * 100)}%`;
  const key = S.colorSetting;
  const valueOf = (p) => {
    const run = runById(p.run);
    if (key === 'experiment') return run?.experiment;
    if (key === 'status') return run?.status;
    if (key === 'mean_accumulated') return p.mean_accumulated;
    return run?.config[key];
  };
  let colorFor, keyHtml;
  if (key === 'mean_accumulated') {
    const [lo, hi] = extent(data.runs.map((p) => p.mean_accumulated));
    colorFor = (p) => colorAt('rain', 0.25 + 0.75 * ((p.mean_accumulated - lo) / (hi - lo)));
    keyHtml = `<div>mean accumulated rain</div><div class="legend"><span>${lo.toFixed(1)}</span><i style="background:linear-gradient(90deg,${colorAt('rain', 0.25)},${colorAt('rain', 1)})"></i><span>${hi.toFixed(1)} mm</span></div>`;
  } else {
    const cats = [...new Set(data.runs.map(valueOf))];
    const col = (v) => (key === 'status' ? STATUS_COLOR[v] : PALETTE[cats.indexOf(v) % PALETTE.length]);
    colorFor = (p) => col(valueOf(p));
    const name = (v) => (key === 'experiment' ? S.server.experiments.find((e) => e.id === v)?.label || v : v);
    keyHtml = cats.map((v) => `<div><i style="background:${col(v)}"></i>${esc(name(v))}</div>`).join('');
  }
  $('#scatter-legend').innerHTML = keyHtml;
  scatter(svg, data.runs.map((p) => ({
    ...p, color: colorFor(p), label: runById(p.run)?.label || p.run, short: p.run,
    selected: S.selectedRun === p.run || S.picks.has(p.run),
  })), { width: 560, height: 360, xLabel: 'PC1', yLabel: 'PC2', onClick: (p) => pickRun(p.run) });
}

// ================================================================ Process 7: ensemble statistics
function fillEnsembleSelects() {
  for (const s of $$('.ens-select')) {
    const cur = s.value;
    s.innerHTML = S.server.ensembles.length ? S.server.ensembles.map((e) => `<option value="${e.id}">${esc(e.name)} (${e.members.length})</option>`).join('') : '<option value="">— compose an ensemble in the runs graph —</option>';
    if (cur && S.server.ensembles.some((e) => e.id === cur)) s.value = cur;
  }
}

function timebar(container, times, t, onChange) {
  const bar = document.createElement('div');
  bar.className = 'timebar';
  bar.innerHTML = `<button>◀</button><input type="range" min="0" max="${times.length - 1}" value="${times.indexOf(t)}" /><button>▶</button><b>+${t} h</b>`;
  const [prev, range, next] = bar.children;
  range.oninput = () => onChange(times[Number(range.value)]);
  prev.onclick = () => onChange(times[Math.max(0, times.indexOf(t) - 1)]);
  next.onclick = () => onChange(times[Math.min(times.length - 1, times.indexOf(t) + 1)]);
  container.appendChild(bar);
}

/** tool_1 translate: ensemble_statistics (+ ensemble_time) -> ensemble_views */
function renderEnsembleViews() {
  const R = S.ensResult, el = $('#ensemble-views');
  el.innerHTML = '';
  if (!R) return;
  const info = VAR(R.variable);
  const unit = R.accumulate ? 'mm' : info.unit;
  const k = R.times.indexOf(S.ensTime);
  const cmap = R.statistic === 'std' ? 'spread' : VAR_CMAP[R.variable];
  let [vmin, vmax] = extent(R.maps.flat());
  if (info.accumulable || R.statistic === 'std') vmin = 0;
  const g = R.ensemble.grid;
  el.innerHTML = `<div class="views"><div><h3>${R.statistic} of ${R.variable}${R.accumulate ? ' (accumulated)' : ''} at +${S.ensTime} h</h3><canvas class="big"></canvas><div class="lg"></div></div>
    <div><h3>domain-mean ${R.statistic} over time <small class="hint">(click to select a time)</small></h3><svg class="series"></svg><div class="tb"></div>
    <h3>members at +${S.ensTime} h</h3><div class="stamps"></div></div></div>`;
  const cv = $('canvas.big', el);
  cv.width = g.nx * 8; cv.height = g.ny * 8;
  drawField(cv, { nx: g.nx, ny: g.ny, land: R.land, values: R.maps[k], cmap, vmin, vmax });
  legend($('.lg', el), cmap, vmin, vmax, unit);
  const setT = (t) => { S.ensTime = t; renderEnsembleViews(); }; // ensemble_time_1
  lineChart($('svg.series', el), [{ points: R.series, color: '#7d5ab5', width: 2 }], { width: 520, height: 140, tDomain: [R.times[0], R.times[R.times.length - 1]], yDomain: extent(R.series.map((s) => s.value)), cursor: S.ensTime, onTime: setT });
  timebar($('.tb', el), R.times, S.ensTime, setT);
  let [mlo, mhi] = extent(R.members.flatMap((m) => m.frames[k]));
  if (info.accumulable) mlo = 0;
  const vcmap = VAR_CMAP[R.variable];
  for (const m of R.members) {
    const fig = document.createElement('figure');
    fig.innerHTML = `<canvas></canvas><figcaption>${m.run} · ${esc(runById(m.run)?.label || '')}</figcaption>`;
    $('.stamps', el).appendChild(fig);
    const c = $('canvas', fig); c.width = g.nx * 3; c.height = g.ny * 3;
    drawField(c, { nx: g.nx, ny: g.ny, land: R.land, values: m.frames[k], cmap: vcmap, vmin: mlo, vmax: mhi });
  }
}

function initEnsembleForms() {
  const varOpts = Object.entries(S.server.variables).map(([k, v]) => `<option value="${k}">${k} — ${v.name}</option>`).join('');
  $('#statistic-settings [name=variable]').innerHTML = varOpts;
  $('#scenario-form [name=variable]').innerHTML = varOpts;
  $('#scenario-form [name=variable]').value = 'RAIN';
  $('#statistic-settings [name=statistic]').innerHTML = S.server.statistics.map((s) => `<option>${s}</option>`).join('');
  $('#statistic-settings').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const settings = { variable: f.get('variable'), statistic: f.get('statistic'), accumulate: f.get('accumulate') === 'on' }; // statistic_settings_1
    if (!f.get('ensemble')) return setMsg('#ensemble-msg', 'Compose an ensemble first (runs graph → Pick ensemble members).');
    setMsg('#ensemble-msg', 'computing…', true);
    try {
      const R = await api(`/api/ensembles/${f.get('ensemble')}/statistics`, settings);
      R.land = await landFor(R.ensemble);
      S.ensResult = R; S.ensTime = R.times[R.times.length - 1];
      setMsg('#ensemble-msg', '');
      renderEnsembleViews();
    } catch (e) { setMsg('#ensemble-msg', e.message); }
  };
  $('#scenario-form').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const scenario = { variable: f.get('variable'), op: f.get('op'), threshold: Number(f.get('threshold')), accumulate: f.get('accumulate') === 'on' }; // scenario_1
    if (!f.get('ensemble')) return setMsg('#scenario-msg', 'Compose an ensemble first (runs graph → Pick ensemble members).');
    setMsg('#scenario-msg', 'computing…', true);
    try {
      const R = await api(`/api/ensembles/${f.get('ensemble')}/scenario`, scenario);
      R.land = await landFor(R.ensemble);
      S.scenResult = R; S.scenTime = R.times[R.times.length - 1];
      setMsg('#scenario-msg', '');
      renderScenarioViews();
    } catch (e) { setMsg('#scenario-msg', e.message); }
  };
}

const landCache = new Map();
async function landFor(ens) {
  if (!landCache.has(ens.id)) {
    const d = await api(`/api/run-charts?variable=T2&domain=d01`);
    const row = d.runs.find((r) => r.run === ens.members[0]);
    landCache.set(ens.id, row.land);
  }
  return landCache.get(ens.id);
}

// ================================================================ Process 8: scenario probabilities
function renderScenarioViews() {
  const R = S.scenResult, el = $('#scenario-views');
  el.innerHTML = '';
  if (!R) return;
  const g = R.ensemble.grid, sc = R.scenario, info = VAR(sc.variable);
  const unit = sc.accumulate && info.accumulable ? 'mm' : info.unit;
  const k = R.times.indexOf(S.scenTime);
  const desc = `P(${sc.variable}${sc.accumulate && info.accumulable ? ' accumulated' : ''} ${sc.op} ${sc.threshold} ${unit})`;
  el.innerHTML = `<div class="views"><div><h3>${desc} at +${S.scenTime} h <small class="hint">${R.members} members</small></h3><canvas class="big now"></canvas><div class="lg"></div></div>
    <div><h3>fraction of domain with probability ≥ 50% <small class="hint">(click to select a time)</small></h3><svg class="series"></svg><div class="tb"></div>
    <h3>maximum probability over the whole run</h3><canvas class="big max" style="width:260px"></canvas></div></div>`;
  const draw = (cv, values) => { cv.width = g.nx * 8; cv.height = g.ny * 8; drawField(cv, { nx: g.nx, ny: g.ny, land: R.land, values, cmap: 'prob', vmin: 0, vmax: 1 }); };
  draw($('canvas.now', el), R.maps[k]);
  draw($('canvas.max', el), R.maxMap);
  legend($('.lg', el), 'prob', 0, 1, 'probability');
  const setT = (t) => { S.scenTime = t; renderScenarioViews(); }; // scenario_time_1
  lineChart($('svg.series', el), [{ points: R.series, color: '#cf4526', width: 2 }], { width: 520, height: 140, tDomain: [R.times[0], R.times[R.times.length - 1]], yDomain: [0, Math.max(0.05, ...R.series.map((s) => s.value))], cursor: S.scenTime, onTime: setT });
  timebar($('.tb', el), R.times, S.scenTime, setT);
}

// ================================================================ tabs, polling, boot
function switchTab(tab) {
  S.tab = tab;
  $$('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  $$('.tab').forEach((t) => (t.hidden = t.id !== `tab-${tab}`));
  if (tab === 'charts') loadCharts();
  if (tab === 'similarity') loadSimilarity();
}

async function poll() {
  S.server = await api('/api/state');
  const counts = {};
  for (const r of S.server.runs) counts[r.status] = (counts[r.status] || 0) + 1;
  $('#counts').innerHTML = Object.entries(counts).map(([k, v]) => `<span>${badge(k)} ${v}</span>`).join('');
  renderGraph(); renderRunDetail(); renderPicker(); fillEnsembleSelects();
  const sig = S.server.runs.map((r) => `${r.id}:${r.hours}:${r.status}`).join('|');
  if (S.tab === 'charts' && sig !== S.chartsSig && Date.now() - S.chartsAt > 2500) { S.chartsSig = sig; loadCharts(); }
  if (S.tab === 'similarity' && sig !== S.simSig && Date.now() - S.chartsAt > 2500) { S.simSig = sig; S.chartsAt = Date.now(); loadSimilarity(); }
}

async function boot() {
  S.base = await api('/api/basemap'); // domain_map_1
  buildBaseImage(); drawDomainMap(); renderRegions(); initDomainMap();
  await poll();
  for (const name of ['microphysics', 'cumulus', 'pbl']) $(`#run-settings [name=${name}]`).innerHTML = S.server.physics[name].map((v) => `<option>${v}</option>`).join('');
  initGraphControls(); initDisplaySettings(); initEnsembleForms();
  $$('#tabs button').forEach((b) => (b.onclick = () => switchTab(b.dataset.tab)));
  $('#color-setting').onchange = (ev) => { S.colorSetting = ev.target.value; renderSimilarity(); }; // color_setting_1 -> run_scatter_2
  $('#sim-refresh').onclick = loadSimilarity;
  switchTab('charts');
  setInterval(() => poll().catch(() => {}), 1000);
}

boot();
