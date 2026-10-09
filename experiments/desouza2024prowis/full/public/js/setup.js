// Setup view — process 1 (configure and launch) and process 4 (derive a child simulation).
// domain_map (canvas) · run_settings (form) · domain_regions (rectangles drawn on the map)
import { state, api, bus, selectRun, refreshGraph, toast } from './app.js';
import { projection, drawTerrainMap } from './charts.js';
import { gridFor, NEST_RATIO, MAX_CELLS_PER_SIDE } from '/shared/region.js';

const DOMAIN_COLORS = ['#d7301f', '#6a51a3', '#08519c'];
let proj, overlay, octx;
let domains = []; // domain_regions
let drag = null;
let parent = null; // parent_run (process 4)

const $ = (id) => document.getElementById(id);

function defaultSettings() {
  const d = new Date(); d.setUTCHours(0, 0, 0, 0);
  return { start: d.toISOString().slice(0, 16), duration: 24, icbc: 'GFS', resolution: 27, microphysics: 'WSM6', cumulus: 'Kain-Fritsch', pbl: 'YSU' };
}

function readSettings() {
  return {
    start: $('rs-start').value + ':00Z', duration: Number($('rs-duration').value), icbc: $('rs-icbc').value,
    resolution: Number($('rs-resolution').value), microphysics: $('rs-microphysics').value, cumulus: $('rs-cumulus').value, pbl: $('rs-pbl').value,
  };
}

function fillSettings(s) {
  $('rs-start').value = s.start.slice(0, 16); $('rs-duration').value = s.duration; $('rs-icbc').value = s.icbc;
  $('rs-resolution').value = s.resolution; $('rs-microphysics').value = s.microphysics; $('rs-cumulus').value = s.cumulus; $('rs-pbl').value = s.pbl;
}

function drawOverlay() {
  const dpr = window.devicePixelRatio || 1;
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  octx.clearRect(0, 0, proj.w, proj.h);
  const res = Number($('rs-resolution').value);
  const all = drag ? [...domains, drag.box] : domains;
  all.forEach((b, k) => {
    const x0 = proj.x(Math.min(b.lonMin, b.lonMax)), x1 = proj.x(Math.max(b.lonMin, b.lonMax));
    const y0 = proj.y(Math.max(b.latMin, b.latMax)), y1 = proj.y(Math.min(b.latMin, b.latMax));
    octx.strokeStyle = DOMAIN_COLORS[k] || '#000'; octx.lineWidth = 2; octx.setLineDash(drag && k === all.length - 1 ? [5, 3] : []);
    octx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    octx.fillStyle = (DOMAIN_COLORS[k] || '#000') + '18'; octx.fillRect(x0, y0, x1 - x0, y1 - y0);
    const g = gridFor(norm(b), res / NEST_RATIO ** k);
    octx.font = 'bold 12px system-ui'; octx.fillStyle = DOMAIN_COLORS[k] || '#000';
    octx.fillText(`d0${k + 1}  ${+(res / NEST_RATIO ** k).toFixed(2)} km  ${g.nx}×${g.ny}`, x0 + 4, y0 + 14);
  });
  renderDomainList();
}

const norm = (b) => ({ latMin: Math.min(b.latMin, b.latMax), latMax: Math.max(b.latMin, b.latMax), lonMin: Math.min(b.lonMin, b.lonMax), lonMax: Math.max(b.lonMin, b.lonMax) });
const r2 = (x) => Math.round(x * 100) / 100;

function renderDomainList() {
  const res = Number($('rs-resolution').value);
  $('domain-list').innerHTML = domains.length ? domains.map((b, k) => {
    const g = gridFor(b, res / NEST_RATIO ** k);
    const tooBig = g.nx > MAX_CELLS_PER_SIDE || g.ny > MAX_CELLS_PER_SIDE;
    return `<div class="domain-item"><span class="swatch" style="background:${DOMAIN_COLORS[k]}"></span>
      <b>d0${k + 1}</b> ${b.latMin.toFixed(1)}–${b.latMax.toFixed(1)}°N, ${b.lonMin.toFixed(1)}–${b.lonMax.toFixed(1)}°E ·
      <span class="${tooBig ? 'err' : ''}">${g.nx}×${g.ny} cells</span>
      <button class="link" data-del="${k}">remove${k < domains.length - 1 ? ' (and nests)' : ''}</button></div>`;
  }).join('') : '<p class="muted">Drag on the map to draw the outer domain d01, then up to two nested domains inside it.</p>';
  $('domain-list').querySelectorAll('[data-del]').forEach((b) => b.onclick = () => { domains = domains.slice(0, Number(b.dataset.del)); drawOverlay(); });
}

function markChanged() {
  document.querySelectorAll('#setup-form [data-key]').forEach((el) => {
    const k = el.dataset.key;
    const changed = parent && String(parent.config.settings[k]).slice(0, 16) !== String(readSettings()[k]).slice(0, 16);
    el.closest('label').classList.toggle('changed', !!changed);
  });
}

function setParent(r) {
  parent = r;
  $('derive-banner').classList.toggle('hidden', !r);
  if (r) {
    $('derive-parent').textContent = r.config.id + (r.config.name !== r.config.id ? ` (${r.config.name})` : '');
    fillSettings(r.config.settings);
    domains = r.config.domains.map((d) => ({ ...d.box }));
    $('rs-name').value = `${r.config.name}-child`;
    $('launch').textContent = 'Launch child simulation';
  } else {
    $('launch').textContent = 'Launch simulation';
  }
  markChanged();
  drawOverlay();
}

export function initSetup() {
  const { options, region } = state.meta;
  const opt = (id, values, suffix = '') => { $(id).innerHTML = values.map((v) => `<option value="${v}">${v}${suffix}</option>`).join(''); };
  opt('rs-icbc', options.icbc); opt('rs-resolution', options.resolution, ' km'); opt('rs-microphysics', options.microphysics);
  opt('rs-cumulus', options.cumulus); opt('rs-pbl', options.pbl);
  fillSettings(defaultSettings());

  const base = $('domain-map');
  overlay = $('domain-overlay');
  proj = projection(region, 720, 480);
  drawTerrainMap(base, proj); // domain_map
  const dpr = window.devicePixelRatio || 1;
  overlay.width = proj.w * dpr; overlay.height = proj.h * dpr; overlay.style.width = proj.w + 'px'; overlay.style.height = proj.h + 'px';
  $('map-wrap').style.width = proj.w + 'px'; $('map-wrap').style.height = proj.h + 'px';
  octx = overlay.getContext('2d');

  // process 1: human select domain_regions — drag rectangles on the map
  const pt = (e) => { const r = overlay.getBoundingClientRect(); return { lat: r2(proj.lat(e.clientY - r.top)), lon: r2(proj.lon(e.clientX - r.left)) }; };
  overlay.addEventListener('mousedown', (e) => {
    if (domains.length >= 3) { toast('At most three domains: remove one first', 'error'); return; }
    const p = pt(e); drag = { box: { latMin: p.lat, latMax: p.lat, lonMin: p.lon, lonMax: p.lon } };
  });
  overlay.addEventListener('mousemove', (e) => {
    const p = pt(e);
    $('map-coords').textContent = `${p.lat.toFixed(2)}°N ${p.lon.toFixed(2)}°E`;
    if (!drag) return;
    drag.box.latMax = p.lat; drag.box.lonMax = p.lon; drawOverlay();
  });
  const finish = () => {
    if (!drag) return;
    const b = norm(drag.box); drag = null;
    if (b.latMax - b.latMin > 0.3 && b.lonMax - b.lonMin > 0.3) domains.push(b);
    drawOverlay();
  };
  overlay.addEventListener('mouseup', finish);
  overlay.addEventListener('mouseleave', finish);

  // process 1: human specify run_settings
  document.querySelectorAll('#setup-form [data-key]').forEach((el) => el.addEventListener('change', () => { markChanged(); drawOverlay(); }));
  $('clear-domains').onclick = () => { domains = []; drawOverlay(); };
  $('cancel-derive').onclick = () => setParent(null);

  // tool_1 compose → translate → tool_2 delegate → tool_1 compose runs_graph → tool_3 execute (server side)
  $('setup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('setup-error').textContent = '';
    try {
      $('launch').disabled = true;
      const run = await api('/api/runs', { body: { name: $('rs-name').value.trim() || null, run_settings: readSettings(), domain_regions: domains, parentId: parent ? parent.config.id : null } });
      const reused = run.workflow.nodes.filter((n) => n.reuseFrom).map((n) => n.id);
      toast(`${run.config.id} launched${reused.length ? ` — reusing ${reused.join(', ')}` : ''}`);
      setParent(null);
      await refreshGraph();
      selectRun(run.config.id);
    } catch (err) {
      $('setup-error').textContent = err.message;
    } finally { $('launch').disabled = false; }
  });

  // process 4: human select parent_run → human modify simulation_config
  bus.on('derive', (r) => setParent(r));
  drawOverlay();
}
