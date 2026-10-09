// Frontend for System X. Names follow the design: rN = representation, toolN/humanop = transformation.
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const short = (s, n = 90) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const PALETTE = ['#2f5bd3', '#d9822b', '#1a9e8f', '#c2410c', '#7c3aed', '#0891b2', '#be185d', '#65a30d', '#a16207', '#475569', '#db2777', '#4d7c0f'];

const state = {
  config: null,
  ds: null,          // { id, r4, r5, r6, r7, r8 }
  r12: null,         // filter instruction record
  r13: null,         // Set of ids passing the filter (null = no filter)
  r17: new Set(),    // seed selection
  r28: [],           // brushed rectangles [{space, x0, y0, x1, y1}] in data coords
  r29: null,         // Set of brushed ids
  r19: [],           // neighbour records (with r20 similarities)
  r32: new Set(),    // selected neighbour-table rows (keys)
};

// ───────────────────────── Process 1 ─────────────────────────
let csvText = '';
function setCsv(t) { csvText = t; $('#csv').value = t; $('#run-p1').disabled = !t.trim(); }
$('#file').addEventListener('change', async e => { const f = e.target.files[0]; if (f) setCsv(await f.text()); });
$('#use-sample').addEventListener('click', async () => setCsv(await (await fetch('/api/sample')).text()));
$('#csv').addEventListener('input', e => setCsv(e.target.value));

const P1_STAGES = [
  ['tool_1 select', 'tool_1', 'select rows (r1 → r2)'],
  ['tool_2 extract', 'tool_2', 'extract text + metadata columns (r2 → r3)'],
  ['tool_3 modify', 'tool_3', 'clean texts (r3 → r4)'],
  ['model_1 translate', 'model_1', 'model_1 scores each row → vectors r5'],
  ['model_2 translate', 'model_2', 'model_2 scores each row → vectors r6'],
  ['tool_4 translate', 'tool_4', 'project r5, r6 to 2-D (r7, r8)'],
];
function renderP1Steps(job) {
  const idx = P1_STAGES.findIndex(s => s[0] === job.stage);
  const doneAll = job.stage === 'done';
  $('#p1-steps').innerHTML = P1_STAGES.map(([stage, key, label], i) => {
    const cls = doneAll || i < idx ? 'done' : i === idx ? 'active' : '';
    const spin = i === idx && !job.error ? '<span class="spinner"></span>' : '';
    const det = job.steps?.[key] ? `<span class="detail">${esc(job.steps[key])}</span>` : '';
    return `<li class="${cls}">${esc(label)}${spin}${det}</li>`;
  }).join('');
}

$('#run-p1').addEventListener('click', async () => {
  $('#p1-error').textContent = '';
  $('#run-p1').disabled = true;
  try {
    const res = await fetch('/api/process1', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ csv: csvText }) });
    const { jobId, error } = await res.json();
    if (error) throw new Error(error);
    for (;;) {
      const job = await (await fetch(`/api/jobs/${jobId}`)).json();
      renderP1Steps(job);
      if (job.error) throw new Error(job.error);
      if (job.stage === 'done') { loadDataset(job.dataset); break; }
      await new Promise(r => setTimeout(r, 1000));
    }
  } catch (e) { $('#p1-error').textContent = e.message; }
  $('#run-p1').disabled = false;
});

function loadDataset(ds) {
  Object.assign(state, { ds, r12: null, r13: null, r17: new Set(), r28: [], r29: null, r19: [], r32: new Set() });
  ds.byId = new Map(ds.r4.rows.map((r, i) => [r.id, i]));
  const g = ds.r4.groupColumn;
  const groups = g ? [...new Set(ds.r4.rows.map(r => r[g]))].sort() : [];
  ds.color = id => (g ? PALETTE[groups.indexOf(ds.r4.rows[ds.byId.get(id)][g]) % PALETTE.length] : PALETTE[0]);
  $('#group-label').textContent = g || 'group';
  $('#filter-form select[name=group]').innerHTML = '<option value="">(any)</option>' + groups.map(v => `<option>${esc(v)}</option>`).join('');
  $('#filter-form select[name=group]').disabled = !g;
  $('#legend').innerHTML = groups.map((v, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(v)}</span>`).join('');
  $('#dataset-info').textContent = `${ds.r4.rows.length} rows · text column “${ds.r4.textColumn}”${g ? ` · grouped by “${g}”` : ''}`;
  $('#tabs').hidden = false; $('#workspace').hidden = false;
  $('#neighbour-table').innerHTML = '<p class="muted">Select seeds in the Overview tab and run “Find neighbours”.</p>';
  $('#scatter-neighbours').innerHTML = ''; $('#export-panel').hidden = true;
  renderOverview();
  showTab('overview');
}

// ───────────────────────── Tabs ─────────────────────────
function showTab(name) {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach(t => (t.hidden = t.id !== `tab-${name}`));
}
document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

// ───────────────────────── Shared rendering (tool_5 translate) ─────────────────────────
const W = 400, H = 340, PAD = 18;
const sx = x => PAD + ((x + 1) / 2) * (W - 2 * PAD);
const sy = y => H - PAD - ((y + 1) / 2) * (H - 2 * PAD);
const ix = px => ((px - PAD) / (W - 2 * PAD)) * 2 - 1;
const iy = py => ((H - PAD - py) / (H - 2 * PAD)) * 2 - 1;

const tip = $('#tooltip');
function showTip(e, id) {
  const r = state.ds.r4.rows[state.ds.byId.get(id)];
  const g = state.ds.r4.groupColumn;
  tip.innerHTML = `<b>#${esc(id)}</b>${g ? ` · ${esc(r[g])}` : ''}<br>${esc(r.text)}`;
  tip.hidden = false; tip.style.left = e.clientX + 12 + 'px'; tip.style.top = e.clientY + 12 + 'px';
}
document.addEventListener('mouseover', e => { if (e.target.matches?.('circle.pt')) showTip(e, e.target.dataset.id); });
document.addEventListener('mousemove', e => { if (!tip.hidden) { tip.style.left = e.clientX + 12 + 'px'; tip.style.top = e.clientY + 12 + 'px'; } });
document.addEventListener('mouseout', e => { if (e.target.matches?.('circle.pt')) tip.hidden = true; });

/**
 * Draw the Space A / Space B scatter pair.
 * opts: ids (visible), highlight (Set|null), seeds (Set), links ([{space, from, to, both}]), brushable, rects
 */
function renderScatterPair(container, opts) {
  const { ds } = state;
  const spaces = [['A', ds.r7, state.config.model1.label], ['B', ds.r8, state.config.model2.label]];
  container.innerHTML = spaces.map(([s, , label]) => `<div><div class="title">${esc(label)}</div><svg viewBox="0 0 ${W} ${H}" data-space="${s}"></svg></div>`).join('');
  spaces.forEach(([s, pos]) => {
    const svg = container.querySelector(`svg[data-space=${s}]`);
    let html = `<line x1="${sx(0)}" x2="${sx(0)}" y1="${PAD}" y2="${H - PAD}" stroke="#eceef2"/><line y1="${sy(0)}" y2="${sy(0)}" x1="${PAD}" x2="${W - PAD}" stroke="#eceef2"/>`;
    for (const l of opts.links || []) {
      if (l.space !== s) continue;
      const a = pos[ds.byId.get(l.from)], b = pos[ds.byId.get(l.to)];
      html += `<line x1="${sx(a.x)}" y1="${sy(a.y)}" x2="${sx(b.x)}" y2="${sy(b.y)}" stroke="${l.both ? 'var(--both)' : 'var(--a)'}" stroke-width="1.5" opacity=".8"/>`;
    }
    for (const id of opts.ids) {
      const p = pos[ds.byId.get(id)];
      const cls = opts.highlight ? (opts.highlight.has(id) ? 'pt hl' : 'pt dim') : 'pt';
      html += `<circle class="${cls}" data-id="${esc(id)}" cx="${sx(p.x)}" cy="${sy(p.y)}" r="5" fill="${ds.color(id)}"/>`;
    }
    for (const id of opts.seeds || []) {
      const p = pos[ds.byId.get(id)];
      if (p) html += `<circle class="seed" cx="${sx(p.x)}" cy="${sy(p.y)}" r="9"/>`;
    }
    for (const r of opts.rects || []) {
      if (r.space !== s) continue;
      html += `<rect class="brush" x="${sx(Math.min(r.x0, r.x1))}" y="${sy(Math.max(r.y0, r.y1))}" width="${Math.abs(sx(r.x1) - sx(r.x0))}" height="${Math.abs(sy(r.y1) - sy(r.y0))}"/>`;
    }
    svg.innerHTML = html;
    if (opts.brushable) attachBrush(svg, s);
  });
  container.querySelectorAll('circle.pt').forEach(c => c.addEventListener('click', () => opts.onPointClick?.(c.dataset.id)));
}

function renderTable(el, columns, rows, opts = {}) {
  if (!rows.length) { el.innerHTML = '<p class="muted">No rows.</p>'; return; }
  const head = (opts.selectable ? '<th></th>' : '') + columns.map(c => `<th>${esc(c.label)}</th>`).join('');
  const body = rows.map(r => {
    const key = opts.key?.(r);
    const sel = opts.selectable && opts.selected.has(key);
    const cells = columns.map(c => `<td class="${c.cls || ''}">${c.html ? c.html(r) : esc(c.get(r))}</td>`).join('');
    const box = opts.selectable ? `<td><input type="checkbox" data-key="${esc(key)}" ${sel ? 'checked' : ''}></td>` : '';
    return `<tr class="${sel ? 'selected' : ''}">${box}${cells}</tr>`;
  }).join('');
  el.innerHTML = `<div class="tablewrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  if (opts.selectable) el.querySelectorAll('input[type=checkbox]').forEach(cb => cb.addEventListener('change', () => opts.onToggle(cb.dataset.key, cb.checked)));
}

const simBar = v => `<span class="bar" style="width:${Math.max(0, v) * 50}px"></span>${v.toFixed(3)}`;

// ───────────────────────── Process 2: overview, filter ─────────────────────────
/** tool_5 translate: r4 + r7 + r8 -> r9 (points table rows) */
function pointsTable(ids) {
  const { ds } = state;
  return ids.map(id => {
    const i = ds.byId.get(id), r = ds.r4.rows[i];
    return { ...r, xA: ds.r7[i].x, yA: ds.r7[i].y, xB: ds.r8[i].x, yB: ds.r8[i].y };
  });
}
/** tool_5 translate: r4 + r7 + r8 -> r11 (group summary: count, centroid and spread per space) */
function groupSummary(ids) {
  const { ds } = state;
  const g = ds.r4.groupColumn;
  const groups = new Map();
  for (const id of ids) {
    const key = g ? ds.r4.rows[ds.byId.get(id)][g] : '(all)';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(ds.byId.get(id));
  }
  const stat = (pos, idx) => {
    const cx = idx.reduce((s, i) => s + pos[i].x, 0) / idx.length, cy = idx.reduce((s, i) => s + pos[i].y, 0) / idx.length;
    const spread = idx.reduce((s, i) => s + Math.hypot(pos[i].x - cx, pos[i].y - cy), 0) / idx.length;
    return { cx, cy, spread };
  };
  return [...groups].sort().map(([group, idx]) => ({ group, count: idx.length, A: stat(ds.r7, idx), B: stat(ds.r8, idx) }));
}

/** tool_5 select: r12 -> r13 (ids of rows matching the filter record) */
function tool5SelectFilter(r12) {
  const { ds } = state;
  const g = ds.r4.groupColumn;
  const text = (r12.text || '').toLowerCase();
  return new Set(ds.r4.rows.filter(r =>
    (!text || r.text.toLowerCase().includes(text) || ds.r4.metaColumns.some(c => String(r[c]).toLowerCase().includes(text))) &&
    (!r12.group || (g && r[g] === r12.group))).map(r => r.id));
}

function visibleIds() {
  const all = state.ds.r4.rows.map(r => r.id);
  return state.r13 ? all.filter(id => state.r13.has(id)) : all;
}

function renderOverview() {
  const { ds } = state;
  const ids = visibleIds();
  const filtered = !!state.r13;
  $('#vis-tag').textContent = filtered ? 'r15' : 'r10';
  $('#summary-tag').textContent = filtered ? 'r16' : 'r11';
  $('#points-tag').textContent = filtered ? 'r14' : 'r9';
  $('#filter-status').textContent = filtered ? `${ids.length} of ${ds.r4.rows.length} rows match` : '';

  // r10 / r15 (and r31 when brushed): scatter pair
  renderScatterPair($('#scatter-overview'), {
    ids, highlight: state.r29, seeds: state.r17, rects: state.r28, brushable: true,
    onPointClick: id => toggleSeed(id, !state.r17.has(id)),
  });

  // r11 / r16
  const f = v => v.toFixed(2);
  renderTable($('#summary-table'), [
    { label: ds.r4.groupColumn || 'group', get: r => r.group },
    { label: 'n', get: r => r.count, cls: 'num' },
    { label: 'centroid A', get: r => `${f(r.A.cx)}, ${f(r.A.cy)}`, cls: 'num' },
    { label: 'spread A', get: r => f(r.A.spread), cls: 'num' },
    { label: 'centroid B', get: r => `${f(r.B.cx)}, ${f(r.B.cy)}`, cls: 'num' },
    { label: 'spread B', get: r => f(r.B.spread), cls: 'num' },
  ], groupSummary(ids));

  // r9 / r14
  renderTable($('#points-table'), rowColumns(true), pointsTable(ids), {
    selectable: true, selected: state.r17, key: r => r.id, onToggle: toggleSeed,
  });
  renderBrushPanel();
  $('#seed-list').textContent = state.r17.size ? [...state.r17].map(id => `#${id}`).join(', ') : 'none';
}

function rowColumns(withCoords) {
  const { ds } = state;
  const f = v => v.toFixed(2);
  const cols = [{ label: 'id', get: r => r.id }, { label: ds.r4.textColumn, get: r => r.text, cls: 'text' }];
  for (const c of ds.r4.metaColumns) cols.push({ label: c, get: r => r[c] });
  if (withCoords) cols.push({ label: 'A (x, y)', get: r => `${f(r.xA)}, ${f(r.yA)}`, cls: 'num' }, { label: 'B (x, y)', get: r => `${f(r.xB)}, ${f(r.yB)}`, cls: 'num' });
  return cols;
}

$('#filter-form').addEventListener('submit', e => {
  e.preventDefault();
  const fd = new FormData(e.target);
  state.r12 = { text: fd.get('text').trim(), group: fd.get('group') }; // human specify -> r12
  state.r13 = state.r12.text || state.r12.group ? tool5SelectFilter(state.r12) : null;
  clearBrush(false);
  renderOverview();
});
$('#filter-clear').addEventListener('click', () => { $('#filter-form').reset(); state.r12 = null; state.r13 = null; clearBrush(false); renderOverview(); });

// ───────────────────────── Process 5: brushing ─────────────────────────
let brushing = null; // { svg, space, start, rectEl }
const svgPt = (svg, e) => { const b = svg.getBoundingClientRect(); return { x: ((e.clientX - b.left) / b.width) * W, y: ((e.clientY - b.top) / b.height) * H }; };
function attachBrush(svg, space) {
  svg.addEventListener('mousedown', e => {
    if (e.target.matches('circle.pt')) return;
    const rectEl = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rectEl.setAttribute('class', 'brush'); svg.appendChild(rectEl);
    brushing = { svg, space, start: svgPt(svg, e), rectEl };
    e.preventDefault();
  });
}
window.addEventListener('mousemove', e => {
  if (!brushing) return;
  const { svg, start, rectEl } = brushing, p = svgPt(svg, e);
  rectEl.setAttribute('x', Math.min(start.x, p.x)); rectEl.setAttribute('y', Math.min(start.y, p.y));
  rectEl.setAttribute('width', Math.abs(p.x - start.x)); rectEl.setAttribute('height', Math.abs(p.y - start.y));
});
window.addEventListener('mouseup', e => {
  if (!brushing) return;
  const { svg, space, start: s } = brushing, p = svgPt(svg, e);
  brushing = null;
  if (Math.hypot(p.x - s.x, p.y - s.y) < 4) { clearBrush(true); return; } // click on background clears
  const r28 = { space, x0: ix(s.x), y0: iy(s.y), x1: ix(p.x), y1: iy(p.y) };   // human select -> r28
  state.r28 = e.shiftKey ? [...state.r28, r28] : [r28];
  state.r29 = tool5MatchBrush(state.r28);
  renderOverview();
});

/** tool_5 match: r28 rectangles + r9 -> r29 ids whose position lies inside any rectangle */
function tool5MatchBrush(rects) {
  const { ds } = state;
  const out = new Set();
  for (const id of visibleIds()) {
    const i = ds.byId.get(id);
    for (const r of rects) {
      const p = (r.space === 'A' ? ds.r7 : ds.r8)[i];
      if (p.x >= Math.min(r.x0, r.x1) && p.x <= Math.max(r.x0, r.x1) && p.y >= Math.min(r.y0, r.y1) && p.y <= Math.max(r.y0, r.y1)) out.add(id);
    }
  }
  return out;
}

function clearBrush(render) { state.r28 = []; state.r29 = null; if (render) renderOverview(); }
$('#brush-clear').addEventListener('click', () => clearBrush(true));

/** tool_5 translate: r29 + r9 -> r30 (table); r31 is the overview scatter re-rendered with r29 highlighted in both spaces */
function renderBrushPanel() {
  if (!state.r29) { $('#brush-panel').hidden = true; return; }
  $('#brush-panel').hidden = false;
  const ids = visibleIds().filter(id => state.r29.has(id));
  $('#brush-count').textContent = `${ids.length} rows · brushed in Space ${[...new Set(state.r28.map(r => r.space))].join(' + ')}; highlighted in both spaces (r31)`;
  renderTable($('#brush-table'), rowColumns(true), pointsTable(ids), {
    selectable: true, selected: state.r17, key: r => r.id, onToggle: toggleSeed,
  });
}

// ───────────────────────── Process 3: neighbours ─────────────────────────
function toggleSeed(id, on) { on ? state.r17.add(id) : state.r17.delete(id); renderOverview(); } // human select -> r17
$('#seed-clear').addEventListener('click', () => { state.r17.clear(); renderOverview(); });

$('#neighbour-form').addEventListener('submit', async e => {
  e.preventDefault();
  $('#neighbour-error').textContent = '';
  const r18 = { k: Number(new FormData(e.target).get('k')), metric: 'cosine' }; // human specify -> r18
  const btn = e.target.querySelector('button.primary');
  btn.disabled = true;
  try {
    const res = await fetch('/api/neighbors', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ datasetId: state.ds.id, r17: [...state.r17], r18 }) });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    state.r19 = data.r19; state.r32 = new Set(); state.r18 = r18; state.seedsForR19 = new Set(state.r17);
    renderNeighbours();
    showTab('neighbours');
  } catch (err) { $('#neighbour-error').textContent = err.message; }
  btn.disabled = false;
});

const nKey = r => `${r.seed}→${r.neighbor}`;
/** tool_5 translate: r19 + r20 + r7 + r8 -> r21 (table) + r22 (visual) */
function renderNeighbours() {
  const { ds } = state;
  const text = id => ds.r4.rows[ds.byId.get(id)].text;
  const links = state.r19.flatMap(r => [
    ...(r.inA ? [{ space: 'A', from: r.seed, to: r.neighbor, both: r.inA && r.inB }] : []),
    ...(r.inB ? [{ space: 'B', from: r.seed, to: r.neighbor, both: r.inA && r.inB }] : []),
  ]);
  const hl = new Set([...state.seedsForR19, ...state.r19.map(r => r.neighbor)]);
  renderScatterPair($('#scatter-neighbours'), { ids: ds.r4.rows.map(r => r.id), highlight: hl, seeds: state.seedsForR19, links });

  const where = r => (r.inA && r.inB ? '<span class="badge both">both</span>' : r.inA ? '<span class="badge a">A only</span>' : '<span class="badge b">B only</span>');
  const seeds = [...state.seedsForR19];
  const overlap = seeds.map(s => {
    const rows = state.r19.filter(r => r.seed === s);
    return `#${s}: ${rows.filter(r => r.inA && r.inB).length}/${state.r18.k} shared`;
  }).join(' · ');
  renderTable($('#neighbour-table'), [
    { label: 'seed', html: r => `<b>#${esc(r.seed)}</b> ${esc(short(text(r.seed), 60))}`, cls: 'text' },
    { label: 'neighbour', html: r => `<b>#${esc(r.neighbor)}</b> ${esc(short(text(r.neighbor)))}`, cls: 'text' },
    { label: 'in', html: where },
    { label: 'rank A', get: r => r.rankA, cls: 'num' },
    { label: 'sim A', html: r => simBar(r.simA), cls: 'num' },
    { label: 'rank B', get: r => r.rankB, cls: 'num' },
    { label: 'sim B', html: r => simBar(r.simB), cls: 'num' },
  ], [...state.r19].sort((a, b) => (a.seed === b.seed ? Math.min(a.rankA, a.rankB) - Math.min(b.rankA, b.rankB) : seeds.indexOf(a.seed) - seeds.indexOf(b.seed))), {
    selectable: true, selected: state.r32, key: nKey,
    onToggle: (key, on) => { on ? state.r32.add(key) : state.r32.delete(key); $('#export-btn').disabled = !state.r32.size; renderNeighbours(); }, // human select -> r32
  });
  $('#neighbour-table').insertAdjacentHTML('afterbegin', `<p class="muted">Neighbourhood overlap: ${esc(overlap)}</p>`);
  $('#export-btn').disabled = !state.r32.size;
}

// ───────────────────────── Process 6: export ─────────────────────────
/** tool_7 translate: r32 -> r33 (JSON records) */
function tool7Translate(r32) {
  const { ds } = state;
  const row = id => ds.r4.rows[ds.byId.get(id)];
  return state.r19.filter(r => r32.has(nKey(r))).map(r => ({
    seed: row(r.seed), neighbor: row(r.neighbor),
    spaceA: { rank: r.rankA, similarity: +r.simA.toFixed(4), isNeighbor: r.inA },
    spaceB: { rank: r.rankB, similarity: +r.simB.toFixed(4), isNeighbor: r.inB },
    k: state.r18.k,
  }));
}
$('#export-btn').addEventListener('click', () => {
  const r33 = tool7Translate(state.r32);
  const json = JSON.stringify(r33, null, 2);
  $('#export-json').textContent = json;
  $('#export-download').href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  $('#export-panel').hidden = false;
});

// ───────────────────────── Process 4: query ─────────────────────────
$('#query-form').addEventListener('submit', async e => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const r23 = { query: fd.get('query').trim(), k: Number(fd.get('k')) }; // human specify -> r23
  $('#query-error').textContent = '';
  if (!r23.query) { $('#query-error').textContent = 'Enter a query.'; return; }
  const btn = e.target.querySelector('button');
  btn.disabled = true;
  $('#query-table').innerHTML = '<p class="muted">model_1 is scoring the query<span class="spinner"></span></p>';
  $('#query-vector').innerHTML = '';
  try {
    const res = await fetch('/api/query', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ datasetId: state.ds.id, r23 }) });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    renderQuery(data);
  } catch (err) { $('#query-error').textContent = err.message; $('#query-table').innerHTML = ''; }
  btn.disabled = false;
});

/** tool_5 translate: r25 + r26 -> r27 */
function renderQuery({ r24, r25 }) {
  const { ds } = state;
  $('#query-vector').innerHTML = 'Query vector r24 (model_1 axes): ' + state.config.model1.axes.map((a, i) =>
    `<span title="${esc(a)}" style="margin-right:10px;white-space:nowrap">${esc(a)} <span class="bar" style="width:${r24[i] * 30}px"></span>${r24[i].toFixed(2)}</span>`).join('');
  const rows = r25.map(m => ({ ...ds.r4.rows[ds.byId.get(m.id)], rank: m.rank, sim: m.sim }));
  renderTable($('#query-table'), [
    { label: '#', get: r => r.rank, cls: 'num' },
    ...rowColumns(false),
    { label: 'similarity (r26)', html: r => simBar(r.sim), cls: 'num' },
  ], rows);
}

// ───────────────────────── init ─────────────────────────
state.config = await (await fetch('/api/config')).json();
