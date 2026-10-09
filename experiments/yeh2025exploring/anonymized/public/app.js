// Frontend for System X. State names follow the design identifiers (r1, r2, …).
const $ = s => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === 'class' ? (e.className = v) : k.startsWith('on') ? e.addEventListener(k.slice(2), v) : e.setAttribute(k, v);
  kids.flat().forEach(c => e.append(c?.nodeType ? c : document.createTextNode(c ?? '')));
  return e;
};
const SVGNS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const PALETTE = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac', '#2f4b7c', '#a05195'];
const SET_STYLE = { steer: { color: '#d62728', shape: 'diamond', name: 'Steered (P5 → P8)' }, interp: { color: '#9467bd', shape: 'square', name: 'Interpolated (P6 → P9)' }, rewrite: { color: '#17becf', shape: 'triangle', name: 'Rewrites (P7 → P10)' } };

const state = {
  axes: [], r1: [], r2: [], r3: [], r7: null, r8: null,
  features: null,
  selected: null,      // { i, r5, r6 }
  highlight: null,     // indices from filter (r10)
  r22: null,           // brushed region in data coords
  resultSets: [],      // processes 8–10: { id, kind, origin, items: [{text, coord, removed}] }
  r16: null,
};

// ---------- helpers ----------
let busy = 0;
function status(msg) { $('#status').textContent = msg || ''; }
async function api(path, body) {
  busy++; status('Working… (model calls can take a few seconds)'); document.body.classList.add('busy');
  try {
    const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    return data;
  } catch (e) { alert('Error: ' + e.message); throw e; }
  finally { if (--busy === 0) { status(''); document.body.classList.remove('busy'); } }
}
function withSpinner(btn, fn) {
  return async () => { btn.disabled = true; const t = btn.textContent; btn.textContent = '…' + t; try { await fn(); } catch { /* reported */ } finally { btn.disabled = false; btn.textContent = t; } };
}
const lines = s => s.split('\n').map(x => x.trim()).filter(Boolean);

// ---------- tabs ----------
document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
function showTab(name) {
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('active', x.dataset.tab === name));
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x.id === 'tab-' + name));
}

// ---------- map: tool_2 translate (r3 → r4) and tool_2 compose (overlays → r36/r40/r44) ----------
const svg = $('#map');
let scale = null;
function extent() {
  const pts = [...state.r3, ...state.resultSets.flatMap(s => s.items.filter(i => !i.removed).map(i => i.coord))];
  if (!pts.length) return null;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const pad = v => (v[1] - v[0]) * 0.08 || 0.1;
  const ex = [Math.min(...xs), Math.max(...xs)], ey = [Math.min(...ys), Math.max(...ys)];
  return [[ex[0] - pad(ex), ex[1] + pad(ex)], [ey[0] - pad(ey), ey[1] + pad(ey)]];
}
function colorFor(i) {
  const by = $('#colorBy').value;
  if (by === 'cluster') return state.r7 ? PALETTE[state.r7[i] % PALETTE.length] : '#4e79a7';
  const a = state.axes.indexOf(by), v = state.r2[i][a];
  return `hsl(${220 - 220 * v}, 70%, ${45 + 10 * (1 - v)}%)`;
}
function marker(kind, x, y, r, attrs) {
  if (kind === 'square') return sv('rect', { x: x - r, y: y - r, width: 2 * r, height: 2 * r, ...attrs });
  const pts = kind === 'diamond' ? [[x, y - r * 1.3], [x + r * 1.3, y], [x, y + r * 1.3], [x - r * 1.3, y]] : [[x, y - r * 1.4], [x + r * 1.3, y + r], [x - r * 1.3, y + r]];
  return sv('polygon', { points: pts.map(p => p.join(',')).join(' '), ...attrs });
}
function renderMap() {
  svg.innerHTML = '';
  const W = svg.clientWidth, H = svg.clientHeight;
  const ex = extent();
  if (!ex) { const t = sv('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', class: 'empty' }); t.textContent = 'Embed a corpus to see the map'; svg.append(t); scale = null; return; }
  const sx = v => 30 + ((v - ex[0][0]) / (ex[0][1] - ex[0][0])) * (W - 60);
  const sy = v => H - 30 - ((v - ex[1][0]) / (ex[1][1] - ex[1][0])) * (H - 60);
  scale = { sx, sy, ix: px => ex[0][0] + ((px - 30) / (W - 60)) * (ex[0][1] - ex[0][0]), iy: py => ex[1][0] + ((H - 30 - py) / (H - 60)) * (ex[1][1] - ex[1][0]) };

  if (state.r22) {
    const { x0, y0, x1, y1 } = state.r22;
    svg.append(sv('rect', { x: Math.min(sx(x0), sx(x1)), y: Math.min(sy(y0), sy(y1)), width: Math.abs(sx(x1) - sx(x0)), height: Math.abs(sy(y1) - sy(y0)), class: 'region' }));
  }
  // corpus points
  state.r3.forEach(([x, y], i) => {
    const dim = state.highlight && !state.highlight.includes(i);
    const c = sv('circle', { cx: sx(x), cy: sy(y), r: state.selected?.i === i ? 8 : 5.5, fill: colorFor(i), class: 'pt' + (dim ? ' dim' : '') + (state.selected?.i === i ? ' sel' : '') });
    c.addEventListener('mouseenter', e => tip(e, state.r1[i] + (state.r8 && state.r7 ? `\n— ${state.r8[state.r7[i]]}` : '')));
    c.addEventListener('mouseleave', () => tip());
    c.addEventListener('click', () => mode() === 'point' && selectPoint(i));
    svg.append(c);
  });
  // overlays: composed results with a line from the origin point
  state.resultSets.forEach(set => {
    const st = SET_STYLE[set.kind];
    set.items.forEach(it => {
      if (it.removed) return;
      if (set.originCoord) svg.append(sv('line', { x1: sx(set.originCoord[0]), y1: sy(set.originCoord[1]), x2: sx(it.coord[0]), y2: sy(it.coord[1]), stroke: st.color, class: 'link' }));
    });
    if (set.kind === 'interp' && set.path) {
      svg.append(sv('polyline', { points: set.path.map(p => `${sx(p[0])},${sy(p[1])}`).join(' '), stroke: st.color, class: 'path' }));
    }
    set.items.forEach(it => {
      if (it.removed) return;
      const m = marker(st.shape, sx(it.coord[0]), sy(it.coord[1]), 6, { fill: st.color, class: 'ov' });
      m.addEventListener('mouseenter', e => tip(e, `[${st.name}]\n${it.text}`));
      m.addEventListener('mouseleave', () => tip());
      svg.append(m);
    });
  });
  renderLegend();
}
function renderLegend() {
  const L = $('#legend'); L.innerHTML = '';
  if ($('#colorBy').value === 'cluster' && state.r8) state.r8.forEach((n, j) => L.append(el('span', { class: 'lg' }, el('i', { style: `background:${PALETTE[j % PALETTE.length]}` }), n)));
  else if ($('#colorBy').value !== 'cluster') L.append(el('span', { class: 'lg' }, el('i', { class: 'grad' }), `${$('#colorBy').value}: low → high`));
  const kinds = new Set(state.resultSets.map(s => s.kind));
  kinds.forEach(k => L.append(el('span', { class: 'lg' }, el('i', { style: `background:${SET_STYLE[k].color}` }), SET_STYLE[k].name)));
}
const tipEl = $('#tooltip');
function tip(e, text) {
  if (!e) return tipEl.classList.add('hidden');
  tipEl.textContent = text; tipEl.classList.remove('hidden');
  tipEl.style.left = e.clientX + 12 + 'px'; tipEl.style.top = e.clientY + 12 + 'px';
}
const mode = () => document.querySelector('input[name=mode]:checked').value;
window.addEventListener('resize', renderMap);
$('#colorBy').addEventListener('change', renderMap);
$('#clearOverlay').addEventListener('click', () => { state.highlight = null; state.r22 = null; renderMap(); });

// ---------- process 6: human select (spatial) — brush a region (r22) ----------
let drag = null;
svg.addEventListener('mousedown', e => { if (mode() !== 'region' || !scale) return; const r = svg.getBoundingClientRect(); drag = { x: e.clientX - r.left, y: e.clientY - r.top }; });
svg.addEventListener('mousemove', e => {
  if (!drag) return; const r = svg.getBoundingClientRect();
  state.r22 = { x0: scale.ix(drag.x), y0: scale.iy(drag.y), x1: scale.ix(e.clientX - r.left), y1: scale.iy(e.clientY - r.top) };
  renderMap();
});
window.addEventListener('mouseup', async () => {
  if (!drag) return; drag = null;
  if (!state.r22) return;
  const { r23 } = await api('/api/region', { r22: state.r22 });
  const ul = $('#regionList'); ul.innerHTML = '';
  if (!r23.length) ul.append(el('li', { class: 'muted' }, 'No texts in region.'));
  r23.forEach(t => ul.append(el('li', { onclick: ev => { $('#target').value = t; ul.querySelectorAll('li').forEach(x => x.classList.remove('on')); ev.currentTarget.classList.add('on'); } }, t)));
  showTab('interp');
});

// ---------- process 1: human select (point) → r5 + r6 ----------
function selectPoint(i) {
  state.selected = { i, r5: state.r1[i], r6: state.r2[i] };
  $('#selectedBox').classList.remove('hidden');
  $('#selText').textContent = state.selected.r5;
  bars($('#selVec'), state.selected.r6);
  document.querySelectorAll('.needsel').forEach(x => x.classList.add('hidden'));
  state.r16 = null; $('#steerOut').innerHTML = ''; $('#variations').innerHTML = ''; $('#rewriteOut').innerHTML = '';
  renderMap();
  loadSteerControls();
}
function bars(container, vec, compare) {
  container.innerHTML = '';
  state.axes.forEach((a, d) => container.append(el('div', { class: 'bar' },
    el('span', { class: 'bl' }, a),
    el('span', { class: 'bt' }, el('span', { class: 'bf', style: `width:${(vec[d] * 100).toFixed(0)}%` }), compare ? el('span', { class: 'bc', style: `left:${(compare[d] * 100).toFixed(0)}%` }) : ''),
    el('span', { class: 'bv' }, vec[d].toFixed(2)))));
}

// ---------- process 1: embed & map ----------
$('#loadSample').addEventListener('click', loadSample);
async function loadSample() {
  const s = await api('/api/sample');
  $('#corpus').value = s.corpus.join('\n');
  $('#training').value = s.training.join('\n');
}
$('#embed').addEventListener('click', withSpinner($('#embed'), async () => {
  const d = await api('/api/corpus', { texts: lines($('#corpus').value) });
  Object.assign(state, { r1: d.r1, r2: d.r2, r3: d.r3, r7: null, r8: null, selected: null, highlight: null, r22: null, resultSets: [] });
  $('#selectedBox').classList.add('hidden'); document.querySelectorAll('.needsel').forEach(x => x.classList.remove('hidden'));
  $('#clusterList').innerHTML = ''; renderResults(); renderMap(); fillClusterFilter();
}));

// ---------- process 2: clusters ----------
$('#cluster').addEventListener('click', withSpinner($('#cluster'), async () => {
  const d = await api('/api/clusters', { k: +$('#k').value });
  state.r7 = d.r7; state.r8 = d.r8;
  $('#colorBy').value = 'cluster';
  const ul = $('#clusterList'); ul.innerHTML = '';
  d.r8.forEach((n, j) => ul.append(el('li', {}, el('i', { class: 'sw', style: `background:${PALETTE[j % PALETTE.length]}` }), el('b', {}, n), ` — ${d.r7.filter(l => l === j).length} texts`)));
  fillClusterFilter(); renderMap();
}));
function fillClusterFilter() {
  const s = $('#fClusters'); s.innerHTML = '';
  (state.r8 || []).forEach((n, j) => s.append(el('option', { value: j }, n)));
}

// ---------- process 3: filter (r9 → r10) ----------
$('#applyFilter').addEventListener('click', withSpinner($('#applyFilter'), async () => {
  const r9 = { keyword: $('#fKeyword').value, clusters: [...$('#fClusters').selectedOptions].map(o => +o.value), axis: $('#fAxis').value || null, min: +$('#fMin').value, max: +$('#fMax').value };
  const d = await api('/api/filter', { r9 });
  state.highlight = d.indices; renderMap();
  const ul = $('#filterList'); ul.innerHTML = '';
  ul.append(el('li', { class: 'muted' }, `${d.r10.length} of ${state.r1.length} texts match`));
  d.indices.forEach(i => ul.append(el('li', { onclick: () => selectPoint(i) }, state.r1[i])));
}));
$('#clearFilter').addEventListener('click', () => { state.highlight = null; $('#filterList').innerHTML = ''; renderMap(); });

// ---------- process 4: features ----------
$('#train').addEventListener('click', withSpinner($('#train'), async () => {
  const d = await api('/api/features/train', { texts: lines($('#training').value), k: +$('#nFeat').value });
  state.features = d.features; renderFeatures(); loadSteerControls();
}));
function renderFeatures() {
  const ul = $('#featureList'); ul.innerHTML = '';
  (state.features || []).forEach((f, j) => ul.append(el('li', {}, el('b', {}, `#${j} ${f.label}`),
    el('details', {}, el('summary', {}, `top texts (${f.top.length})`), el('ul', {}, f.top.map(t => el('li', {}, t)))))));
}

// ---------- process 5: steer ----------
async function loadSteerControls() {
  const box = $('#steerControls'); box.innerHTML = '';
  if (!state.selected) return;
  if (!state.features) { box.append(el('p', { class: 'hint' }, 'Train features in tab 4 to enable steering.')); return; }
  const { r16 } = await api('/api/steer/match', { r6: state.selected.r6 });
  state.r16 = r16;
  const max = Math.max(1, ...r16.map(f => f.activation)) * 1.5;
  r16.slice().sort((a, b) => b.activation - a.activation).forEach(f => {
    const out = el('span', { class: 'bv' }, f.activation.toFixed(2));
    const input = el('input', { type: 'range', min: 0, max: max.toFixed(2), step: 0.01, value: f.activation, 'data-feature': f.feature, 'data-orig': f.activation });
    input.addEventListener('input', () => { out.textContent = (+input.value).toFixed(2); input.parentElement.classList.toggle('changed', Math.abs(input.value - f.activation) > 1e-3); });
    box.append(el('div', { class: 'feat' }, el('span', { class: 'bl', title: f.label }, f.label), input, out));
  });
}
$('#runSteer').addEventListener('click', withSpinner($('#runSteer'), async () => {
  if (!state.selected) return alert('Select a point first.');
  const r17 = [...document.querySelectorAll('#steerControls input[type=range]')].filter(i => Math.abs(i.value - i.dataset.orig) > 1e-3).map(i => ({ feature: +i.dataset.feature, target: +i.value }));
  const origin = state.selected;
  const d = await api('/api/steer/run', { r6: origin.r6, r17, r18: +$('#strength').value });
  const out = $('#steerOut');
  const round = el('div', { class: 'card round' },
    el('h4', {}, 'Edits: ', r17.map(e => `${state.r16[e.feature].label} → ${e.target.toFixed(2)}`).join('; ')),
    el('details', {}, el('summary', {}, 'steered embedding (r19) vs. original'), (() => { const b = el('div', { class: 'bars' }); bars(b, d.r19, origin.r6); return b; })()),
    el('p', { class: 'raw' }, el('small', {}, 'raw decode (r20): '), d.r20),
    el('ol', {}, d.r21.map(t => el('li', {}, t))));
  out.prepend(round);
  await placeResults('steer', origin, d.r21);
}));

// ---------- process 6: interpolate ----------
$('#runInterp').addEventListener('click', withSpinner($('#runInterp'), async () => {
  if (!state.selected) return alert('Select a start point first.');
  const origin = state.selected;
  const d = await api('/api/interpolate', { r6: origin.r6, r24: $('#target').value, r25: +$('#steps').value });
  $('#interpOut').prepend(el('div', { class: 'card round' },
    el('h4', {}, 'From: ', origin.r5), el('h4', {}, 'To: ', $('#target').value),
    el('ol', {}, d.r29.map((t, i) => el('li', {}, t, el('br'), el('small', { class: 'raw' }, 'raw: ' + d.r28[i]))))));
  await placeResults('interp', origin, d.r29, { targetVec: d.r26 });
}));

// ---------- process 7: rewrite ----------
$('#suggest').addEventListener('click', withSpinner($('#suggest'), async () => {
  if (!state.selected) return alert('Select a point first.');
  const { r30 } = await api('/api/variations', { r5: state.selected.r5 });
  const ul = $('#variations'); ul.innerHTML = '';
  r30.forEach(t => ul.append(el('li', {}, t)));
}));
$('#runRewrite').addEventListener('click', withSpinner($('#runRewrite'), async () => {
  if (!state.selected) return alert('Select a point first.');
  const origin = state.selected;
  const d = await api('/api/rewrite', { r5: origin.r5, r31: $('#instruction').value, r32: +$('#count').value });
  $('#rewriteOut').prepend(el('div', { class: 'card round' }, el('h4', {}, 'Instruction: ', $('#instruction').value), el('ol', {}, d.r33.map(t => el('li', {}, t)))));
  await placeResults('rewrite', origin, d.r33);
}));

// ---------- processes 8–10: embed + project + compose + human modify ----------
async function placeResults(kind, origin, texts, extra = {}) {
  const d = await api('/api/place', { texts });
  const set = { id: Date.now(), kind, origin: origin.r5, originCoord: state.r3[origin.i], items: texts.map((t, i) => ({ text: t, coord: d.coords[i], removed: false })) };
  if (kind === 'interp') {
    // path: origin → interpolated texts → target (target projected with the same PCA on the server)
    const tgt = extra.targetVec ? (await api('/api/project', { vecs: [extra.targetVec] })).coords[0] : null;
    set.path = [set.originCoord, ...set.items.map(i => i.coord), ...(tgt ? [tgt] : [])];
    set.originCoord = null;
  }
  state.resultSets.push(set);
  renderResults(); renderMap();
}
function renderResults() {
  const box = $('#resultSets'); box.innerHTML = '';
  if (!state.resultSets.length) box.append(el('p', { class: 'muted' }, 'No results yet.'));
  state.resultSets.slice().reverse().forEach(set => {
    const st = SET_STYLE[set.kind];
    box.append(el('div', { class: 'card' },
      el('h4', {}, el('i', { class: 'sw', style: `background:${st.color}` }), st.name, el('small', {}, ' from: ' + set.origin)),
      set.items.map(it => {
        const ta = el('textarea', { rows: 2, class: it.removed ? 'removed' : '' }); ta.value = it.text;
        ta.addEventListener('change', () => (it.text = ta.value));
        return el('div', { class: 'res' }, ta, el('button', { class: 'ghost', onclick: () => { it.removed = !it.removed; renderResults(); renderMap(); } }, it.removed ? 'Restore' : 'Remove'));
      })));
  });
}
$('#export').addEventListener('click', () => {
  const data = state.resultSets.map(s => ({ kind: s.kind, origin: s.origin, texts: s.items.filter(i => !i.removed).map(i => i.text) }));
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: 'curated.json' });
  a.click();
});

// ---------- init: restore server state ----------
(async () => {
  const s = await api('/api/state');
  state.axes = s.axes;
  s.axes.forEach(a => { $('#colorBy').append(el('option', { value: a }, a)); $('#fAxis').append(el('option', { value: a }, a)); });
  if (s.r1.length) Object.assign(state, { r1: s.r1, r2: s.r2, r3: s.r3, r7: s.r7, r8: s.r8 });
  if (s.features) { state.features = s.features; renderFeatures(); }
  if (!s.r1.length) await loadSample(); else $('#corpus').value = s.r1.join('\n');
  if (!$('#training').value) $('#training').value = (await api('/api/sample')).training.join('\n');
  fillClusterFilter(); renderResults(); renderMap();
})();
