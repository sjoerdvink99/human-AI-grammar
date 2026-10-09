// System X front end. Names follow the design identifiers (r1..r9) and operations.
const $ = (id) => document.getElementById(id);
const SVGNS = 'http://www.w3.org/2000/svg';

const state = {
  config: null,
  raw: null,         // r1_1 artifact spatial (raw layout, raw units)
  layout: null,      // r1_2 artifact spatial (normalised, metres)
  threshold: null,   // r3_n instruction numeric
  thresholdVersion: 1,
  zones: [],         // r4_n artifact spatial*
  matches: [],       // r5_n artifact record*
  autoLabels: {},    // r6_1 / r9_1 label categorical* (as assigned by tool_2)
  labels: {},        // r6_2 label categorical* (after human modify)
  segVersion: 0,     // 1 = process 1 segmentation, >1 = process 2 re-segmentation
  edited: null,      // r1_3 artifact spatial
  warnings: [],
  rendering: null,   // r8_1 artifact visual (SVG)
  done: new Set(),
  view: 'raw',       // 'raw' | 'analyzed'
  selectedObject: null,
  selectedZone: null,
  busy: false,
};

const STEPS = [
  ['p1-normalize', 'tool_1 modify', 'P1'], ['p1-extract', 'tool_2 extract', 'P1'], ['p1-decompose', 'tool_2 decompose', 'P1'],
  ['p1-match', 'tool_2 match', 'P1'], ['p1-assign', 'tool_2 assign', 'P1'], ['p1-correct', 'human modify', 'P1'],
  ['p1-specify', 'human specify', 'P1'], ['p1-model', 'model modify~', 'P1'], ['p1-render', 'tool_3 translate', 'P1'],
  ['p2-threshold', 'human modify r3', 'P2'], ['p2-decompose', 'tool_2 decompose', 'P2'], ['p2-match', 'tool_2 match', 'P2'], ['p2-assign', 'tool_2 assign', 'P2'],
];

// ---------- helpers ----------
async function api(path, body) {
  const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
function setStatus(msg, kind = '') { const s = $('status'); s.textContent = msg; s.className = `status ${kind}`; }
function mark(...steps) { steps.forEach((s) => state.done.add(s)); renderStepper(); }
function setBusy(b, msg) { state.busy = b; if (msg) setStatus(msg, b ? 'busy' : ''); syncControls(); }
const typeById = (id) => state.config.zoneTypes.find((t) => t.id === id);
const labelColor = (id) => typeById(id)?.color ?? '#b5b5b5';
const labelName = (id) => typeById(id)?.name ?? 'Unassigned';
const labelsId = () => (state.segVersion > 1 ? 'r9_1' : state.done.has('p1-correct') ? 'r6_2' : 'r6_1');
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- drawing ----------
/** Draws a layout into an <svg>. opts: zones, labels, editable, diffBase */
function drawLayout(svg, layout, opts = {}) {
  svg.innerHTML = '';
  const pad = layout.width * 0.03;
  svg.setAttribute('viewBox', `${-pad} ${-pad} ${layout.width + 2 * pad} ${layout.height + 2 * pad}`);
  const unitPx = layout.width / 100; // relative stroke/font unit
  el('rect', { x: 0, y: 0, width: layout.width, height: layout.height, fill: '#fff', stroke: '#333', 'stroke-width': unitPx * 0.6 }, svg);

  if (opts.zones) {
    for (const z of opts.zones) {
      const m = unitPx * 0.8;
      const g = el('g', { class: 'zone', 'data-zone': z.id }, svg);
      const color = labelColor(opts.labels?.[z.id]);
      el('rect', {
        x: z.bbox.x - m, y: z.bbox.y - m, width: z.bbox.w + 2 * m, height: z.bbox.h + 2 * m, rx: m,
        fill: color, 'fill-opacity': 0.16, stroke: color, 'stroke-width': state.selectedZone === z.id ? unitPx * 0.6 : unitPx * 0.25,
        'stroke-dasharray': opts.labels?.[z.id] === 'unassigned' ? `${unitPx} ${unitPx}` : '',
      }, g);
      const t = el('text', { x: z.bbox.x - m, y: z.bbox.y - m - unitPx * 0.6, 'font-size': unitPx * 2.2, fill: color, 'font-weight': 700 }, g);
      t.textContent = `${z.id} · ${labelName(opts.labels?.[z.id])}`;
      g.addEventListener('click', () => selectZone(z.id));
    }
  }

  const before = opts.diffBase ? new Map(opts.diffBase.objects.map((o) => [o.id, o])) : null;
  for (const o of layout.objects) {
    const g = el('g', { class: `obj${state.selectedObject === o.id && opts.editable ? ' sel' : ''}`, 'data-id': o.id }, svg);
    let fill = '#dfe7f2', stroke = '#4a5a70';
    if (before) {
      const b = before.get(o.id);
      if (!b) { fill = '#d6f5dd'; stroke = '#2f8f4f'; }
      else if (b.x !== o.x || b.y !== o.y || b.w !== o.w || b.h !== o.h || b.kind !== o.kind) { fill = '#fff1c7'; stroke = '#c99a2e'; }
    }
    el('rect', { x: o.x, y: o.y, width: o.w, height: o.h, rx: unitPx * 0.3, fill, 'fill-opacity': o.kind === 'rug' ? 0.5 : 0.95, stroke, 'stroke-width': unitPx * 0.2 }, g);
    const fs = Math.min(unitPx * 1.8, (o.w / Math.max(3, o.kind.length)) * 1.7);
    const t = el('text', { x: o.x + o.w / 2, y: o.y + o.h / 2, 'font-size': fs, 'text-anchor': 'middle', 'dominant-baseline': 'middle', fill: '#223', 'pointer-events': 'none' }, g);
    t.textContent = o.kind.replace(/_/g, ' ');
    if (opts.editable) attachDrag(svg, g, o);
    else if (opts.zones) g.addEventListener('click', () => { const z = opts.zones.find((zz) => zz.objectIds.includes(o.id)); if (z) selectZone(z.id); });
  }
  if (before) {
    const now = new Set(layout.objects.map((o) => o.id));
    for (const b of opts.diffBase.objects) if (!now.has(b.id))
      el('rect', { x: b.x, y: b.y, width: b.w, height: b.h, fill: 'none', stroke: '#c0392b', 'stroke-dasharray': `${unitPx} ${unitPx}`, 'stroke-width': unitPx * 0.2 }, svg);
  }
}

function attachDrag(svg, g, o) {
  g.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    state.selectedObject = o.id; syncControls();
    g.classList.add('sel');
    const ctm = svg.getScreenCTM().inverse();
    const toLocal = (e) => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm); return p; };
    const start = toLocal(ev), ox = o.x, oy = o.y;
    let moved = false;
    const move = (e) => {
      const p = toLocal(e);
      o.x = Math.max(0, Math.min(state.raw.width - o.w, ox + p.x - start.x));
      o.y = Math.max(0, Math.min(state.raw.height - o.h, oy + p.y - start.y));
      g.setAttribute('transform', `translate(${o.x - ox} ${o.y - oy})`);
      moved = true;
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      o.x = Math.round(o.x * 100) / 100; o.y = Math.round(o.y * 100) / 100;
      if (moved) rawChanged(); else drawCanvas();
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  });
}

function drawCanvas() {
  const svg = $('canvas');
  if (state.view === 'analyzed' && state.layout) {
    drawLayout(svg, state.layout, { zones: state.zones, labels: state.labels });
    $('canvasTitle').innerHTML = `Normalised layout <code>r1_2</code> with zones <code>r4_${state.segVersion}</code> and labels <code>${labelsId()}</code> · <a href="#" id="toRaw">edit raw layout</a>`;
    $('toRaw').onclick = (e) => { e.preventDefault(); state.view = 'raw'; drawCanvas(); };
    const used = [...new Set(Object.values(state.labels))];
    $('canvasLegend').innerHTML = used.map((l) => `<span><i style="background:${labelColor(l)}"></i>${labelName(l)}</span>`).join('');
  } else if (state.raw) {
    drawLayout(svg, state.raw, { editable: true });
    $('canvasTitle').innerHTML = `Raw layout <code>r1_1</code> (${state.raw.width} × ${state.raw.height} ${state.raw.unit ?? 'm'})${state.layout ? ' · <a href="#" id="toAnalyzed">show analysis</a>' : ''}`;
    if (state.layout) $('toAnalyzed').onclick = (e) => { e.preventDefault(); state.view = 'analyzed'; drawCanvas(); };
    $('canvasLegend').innerHTML = '';
  }
}

function renderStepper() {
  const ol = $('stepper');
  ol.innerHTML = '';
  let lastProc = 'P1';
  for (const [key, label, proc] of STEPS) {
    if (proc !== lastProc) { const s = document.createElement('li'); s.className = 'sep'; s.textContent = '| process 2:'; ol.appendChild(s); lastProc = proc; }
    const li = document.createElement('li');
    li.textContent = label;
    li.className = `${state.done.has(key) ? 'done' : ''} ${proc === 'P2' ? 'p2' : ''}`;
    ol.appendChild(li);
  }
}

function renderZoneList() {
  const ul = $('zoneList');
  ul.innerHTML = '';
  $('zonesId').textContent = state.segVersion ? `r4_${state.segVersion}` : 'r4';
  $('labelsId').textContent = state.segVersion ? labelsId() : 'r6';
  $('zonesHint').textContent = state.zones.length
    ? `${state.zones.length} zones. Correct any wrong label with its menu or by clicking a zone on the canvas.`
    : 'Analyze a layout to find zones.';
  const byId = new Map((state.layout?.objects ?? []).map((o) => [o.id, o]));
  for (const z of state.zones) {
    const li = document.createElement('li');
    li.className = state.selectedZone === z.id ? 'sel' : '';
    li.style.borderLeftColor = labelColor(state.labels[z.id]);
    const corrected = state.labels[z.id] !== state.autoLabels[z.id];
    const opts = state.config.labelSet.map((l) => `<option value="${l}" ${l === state.labels[z.id] ? 'selected' : ''}>${labelName(l)}</option>`).join('');
    const match = state.matches.find((m) => m.zoneId === z.id);
    const bars = (match?.ranked ?? []).slice(0, 3).map((r) =>
      `<div class="bar"><span>${labelName(r.typeId)}</span><span class="track"><span class="fill" style="display:block;width:${Math.round(r.score * 100)}%;background:${labelColor(r.typeId)}"></span></span><span>${r.score.toFixed(2)}</span></div>`).join('');
    li.innerHTML = `
      <div class="zhead"><b>${z.id}</b><span>${corrected ? '<span class="corrected">corrected</span>' : ''}</span><select aria-label="Label for ${z.id}">${opts}</select></div>
      <div class="objs">${z.objectIds.map((id) => byId.get(id)?.kind.replace(/_/g, ' ') ?? id).join(', ')} · ${z.area} m²</div>
      <div class="bars" title="Match scores r5 against zone types r2">${bars}</div>`;
    li.querySelector('select').addEventListener('change', (e) => humanModifyLabel(z.id, e.target.value));
    li.addEventListener('click', (e) => { if (e.target.tagName !== 'SELECT' && e.target.tagName !== 'OPTION') selectZone(z.id); });
    ul.appendChild(li);
  }
  $('resetLabels').hidden = !state.zones.some((z) => state.labels[z.id] !== state.autoLabels[z.id]);
}

function syncControls() {
  const b = state.busy;
  const analyzed = !!state.layout && state.zones.length > 0;
  $('analyze').disabled = b || !state.raw;
  $('loadSample').disabled = b;
  $('addObject').disabled = b || !state.raw;
  $('deleteObject').disabled = b || !state.selectedObject || state.view !== 'raw';
  $('threshold').disabled = b || !analyzed;
  $('resegment').disabled = b || !analyzed || Number($('threshold').value) === state.threshold;
  $('instruction').disabled = b || !analyzed;
  $('applyEdit').disabled = b || !analyzed || !$('instruction').value.trim();
  $('regenerate').disabled = b || !state.edited;
  $('thresholdId').textContent = state.threshold == null ? 'r3' : `r3_${state.thresholdVersion}`;
}

function selectZone(id) {
  state.selectedZone = state.selectedZone === id ? null : id;
  drawCanvas(); renderZoneList();
}

// ---------- r1_1 input ----------
function setRaw(raw) {
  state.raw = structuredClone(raw);
  delete state.raw.name;
  $('rawUnit').textContent = state.raw.unit ?? 'm';
  resetAnalysis();
  state.view = 'raw';
  drawCanvas(); syncControls();
}
function rawChanged() { resetAnalysis(); state.view = 'raw'; drawCanvas(); syncControls(); setStatus('Raw layout changed — analyze again.'); }
function resetAnalysis() {
  Object.assign(state, { layout: null, threshold: null, thresholdVersion: 1, zones: [], matches: [], autoLabels: {}, labels: {}, segVersion: 0, edited: null, rendering: null, selectedZone: null });
  state.done.clear();
  $('resultSection').hidden = true;
  $('thresholdOut').textContent = '–';
  renderStepper(); renderZoneList();
}

// ---------- Process 1 ----------
async function analyze() {
  try {
    setBusy(true, 'tool_1 normalising layout…');
    resetAnalysis();
    const { layout } = await api('/api/normalize', { layout: state.raw });        // tool_1 modify: r1_1 -> r1_2
    state.layout = layout; mark('p1-normalize');
    setStatus('tool_2 extracting grouping distance…', 'busy');
    const { threshold } = await api('/api/extract', { layout });                  // tool_2 extract: -> r3_1
    state.threshold = threshold; state.thresholdVersion = 1; mark('p1-extract');
    $('threshold').value = threshold; $('thresholdOut').textContent = `${threshold.toFixed(2)} m`;
    await segment('p1');
    state.view = 'analyzed';
    setBusy(false, `Found ${state.zones.length} zones. Review the labels, then write an edit instruction.`);
  } catch (e) { setBusy(false); setStatus(e.message, 'err'); }
  drawCanvas(); renderZoneList(); syncControls();
}

/** tool_2 decompose -> match -> assign (shared by process 1 and process 2). */
async function segment(proc) {
  const { layout, threshold } = state;
  setStatus('tool_2 decomposing into zones…', 'busy');
  const { zones } = await api('/api/decompose', { layout, threshold });          // r1_2 + r3 -> r4
  state.zones = zones; state.segVersion += 1; mark(`${proc}-decompose`);
  setStatus('tool_2 matching zones to zone types…', 'busy');
  const { matches } = await api('/api/match', { layout, zones, zoneTypes: state.config.zoneTypes }); // r4 + r2 -> r5
  state.matches = matches; mark(`${proc}-match`);
  const { labels } = await api('/api/assign', { matches });                      // r5 -> r6_1 / r9_1
  state.autoLabels = labels; state.labels = { ...labels }; mark(`${proc}-assign`);
  state.selectedZone = null;
}

// human modify: r6_1 -> r6_2
function humanModifyLabel(zoneId, label) {
  state.labels[zoneId] = label;
  mark(state.segVersion > 1 ? 'p2-assign' : 'p1-correct');
  drawCanvas(); renderZoneList();
}

// model modify~: r1_2 + r4 + r6_2 + r7_1 -> r1_3, then tool_3 translate: r1_3 -> r8_1
async function applyEdit() {
  const instruction = $('instruction').value.trim();
  if (!instruction) return;
  mark('p1-specify');
  try {
    setBusy(true, 'Model is editing the layout… (this can take up to a minute)');
    const out = await api('/api/modify', { layout: state.layout, zones: state.zones, labels: state.labels, instruction });
    state.edited = out.layout; state.warnings = out.warnings ?? []; mark('p1-model');
    setStatus('tool_3 rendering image…', 'busy');
    const { svg } = await api('/api/render', { layout: state.edited, title: instruction.slice(0, 90) });
    state.rendering = svg; mark('p1-render');
    showResult();
    setBusy(false, 'Edit applied. Compare before and after below; regenerate if needed.');
  } catch (e) { setBusy(false); setStatus(`Model step failed: ${e.message}`, 'err'); }
}

function showResult() {
  $('resultSection').hidden = false;
  drawLayout($('beforeSvg'), state.layout, {});
  drawLayout($('afterSvg'), state.edited, { diffBase: state.layout });
  $('renderOut').innerHTML = '';
  const img = new Image();
  img.alt = 'Rendered edited layout (r8_1)';
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(state.rendering)}`;
  $('renderOut').appendChild(img);
  $('warnings').innerHTML = state.warnings.map((w) => `<li>${w.replace(/</g, '&lt;')}</li>`).join('');
  $('resultSection').scrollIntoView({ behavior: 'smooth' });
}

// ---------- Process 2 ----------
async function resegment() {
  const v = Number($('threshold').value);
  const corrected = state.zones.some((z) => state.labels[z.id] !== state.autoLabels[z.id]);
  if (corrected && !confirm('Re-segmenting replaces the zones and your corrected labels. Continue?')) return;
  try {
    setBusy(true);
    state.threshold = v; state.thresholdVersion += 1; mark('p2-threshold');  // human modify: r3_1 -> r3_2
    await segment('p2');                                                      // -> r4_2, r5_2, r9_1
    setBusy(false, `Re-segmented with ${v.toFixed(2)} m: ${state.zones.length} zones.`);
  } catch (e) { setBusy(false); setStatus(e.message, 'err'); }
  state.view = 'analyzed';
  drawCanvas(); renderZoneList(); syncControls();
}

// ---------- wiring ----------
async function init() {
  state.config = await api('/api/config');
  const { samples, objectKinds, zoneTypes } = state.config;
  $('sampleSelect').innerHTML = Object.entries(samples).map(([k, s]) => `<option value="${k}">${s.name}</option>`).join('');
  $('kindSelect').innerHTML = objectKinds.map((k) => `<option value="${k}">${k.replace(/_/g, ' ')}</option>`).join('');
  $('zoneTypeList').innerHTML = zoneTypes.map((t) => `<li><i style="background:${t.color}"></i><b>${t.name}</b> — ${t.kinds.join(', ').replace(/_/g, ' ')}; ${t.area[0]}–${t.area[1]} m²</li>`).join('');

  $('loadSample').onclick = () => setRaw(samples[$('sampleSelect').value]);
  $('fileInput').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const raw = JSON.parse(await f.text());
      if (!(raw.width > 0 && raw.height > 0 && Array.isArray(raw.objects))) throw new Error('Expected {width, height, unit?, objects:[{id,kind,x,y,w,h}]}');
      setRaw(raw); setStatus(`Imported ${f.name}`);
    } catch (err) { setStatus(`Import failed: ${err.message}`, 'err'); }
    e.target.value = '';
  };
  $('exportRaw').onclick = () => state.raw && download('layout.json', JSON.stringify(state.raw, null, 2), 'application/json');
  $('addObject').onclick = () => {
    const f = { m: 1, cm: 100, mm: 1000, ft: 3.28, in: 39.37 }[state.raw.unit ?? 'm'] ?? 1;
    const s = 0.6 * f;
    let n = state.raw.objects.length + 1; while (state.raw.objects.some((o) => o.id === `o${n}`)) n++;
    state.raw.objects.push({ id: `o${n}`, kind: $('kindSelect').value, x: state.raw.width / 2 - s / 2, y: state.raw.height / 2 - s / 2, w: s, h: s });
    state.selectedObject = `o${n}`; rawChanged();
  };
  $('deleteObject').onclick = () => {
    state.raw.objects = state.raw.objects.filter((o) => o.id !== state.selectedObject);
    state.selectedObject = null; rawChanged();
  };
  $('analyze').onclick = analyze;
  $('threshold').oninput = () => { $('thresholdOut').textContent = `${Number($('threshold').value).toFixed(2)} m`; syncControls(); };
  $('resegment').onclick = resegment;
  $('instruction').oninput = syncControls;
  $('applyEdit').onclick = applyEdit;
  $('regenerate').onclick = applyEdit;
  $('resetLabels').onclick = () => { state.labels = { ...state.autoLabels }; drawCanvas(); renderZoneList(); };
  $('downloadSvg').onclick = () => state.rendering && download('layout-edited.svg', state.rendering, 'image/svg+xml');
  $('downloadJson').onclick = () => state.edited && download('layout-edited.json', JSON.stringify(state.edited, null, 2), 'application/json');

  setRaw(samples[Object.keys(samples)[0]]);
  renderStepper();
}

init().catch((e) => setStatus(`Failed to start: ${e.message}`, 'err'));
