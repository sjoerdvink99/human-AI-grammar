// System X frontend: one page, three processes.
// Process 1 → header (dataset + "Build map") and the left column (map r8, table r7, brushing r9/r10).
// Process 2 → "Similarity search" tab. Process 3 → "Assisted labeling" tab.

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (x) => (x == null ? '–' : Math.round(x * 100) + '%');
const bar = (x, cls = '') => `<span class="bar ${cls}"><b style="width:${Math.round((x || 0) * 100)}%"></b></span>`;
const PALETTE = ['#2563eb', '#ea7a0c', '#059669', '#c026d3', '#dc2626', '#0891b2', '#65a30d', '#9333ea', '#a16207', '#475569'];

let S = null; // server state
let job = { running: false };
const ui = {
  tab: 'search',
  brush: 'r9', // which selection the map brush writes: r9 (working set) or r10 (focus set)
  colorBy: '',
  drafts: { search: null, review: null }, // r13 form drafts
  viewRound: { search: null, review: null },
  checked: new Set(), // results ticked in the review assign step
  reviewLabel: '',
  labelEdits: new Map(),
  error: '',
};

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

async function refresh() {
  const d = await api('/api/state');
  S = d.state;
  job = d.job;
  render();
  if (job.running) setTimeout(refresh, 1000);
}

async function act(path, body) {
  ui.error = '';
  try { await api(path, body); } catch (e) { ui.error = e.message; }
  await refresh();
}

const img = (id, cls = 'thumb') => `<img class="${cls}" src="/images/${encodeURIComponent(id)}" alt="${esc(id)}" loading="lazy">`;
const rowById = (id) => S?.r7?.rows.find((r) => r.id === id);
const metaColumns = () => (S?.r7?.columns || []).filter((c) => !c.group && c.type !== 'text');
const lastOf = (a) => (a && a.length ? a[a.length - 1] : null);

// ---------------------------------------------------------------- header / process 1 controls
function renderHeader() {
  const built = !!S?.r7;
  $('#dataset').innerHTML = `
    <div class="row">
      <button id="load-sample">Load sample</button>
      <label class="btn">Upload CSV + images…<input id="upload" type="file" multiple accept=".csv,image/*" hidden></label>
      <span>${S ? esc(S.dataset.name) + ` · ${S.r1.length} rows (r1) · ${S.r2.length} images (r2)` : 'no dataset'}</span>
      <button class="primary" id="build" ${!S || job.running ? 'disabled' : ''}>${built ? 'Rebuild map' : 'Build map'}</button>
    </div>`;
  $('#job').innerHTML = job.running
    ? `<span class="spin"></span>${esc(job.message)}`
    : job.error ? `<span class="err">Failed: ${esc(job.error)}</span>` : ui.error ? `<span class="err">${esc(ui.error)}</span>` : '';
  $('#load-sample').onclick = () => act('/api/dataset/sample', {});
  $('#build').onclick = () => act('/api/p1/run', {});
  $('#upload').onchange = async (e) => {
    const files = [...e.target.files];
    const csv = files.find((f) => f.name.endsWith('.csv'));
    if (!csv) { ui.error = 'choose one .csv file plus its images'; return render(); }
    const images = await Promise.all(files.filter((f) => f !== csv).map(async (f) => ({
      name: f.name,
      data: btoa(new Uint8Array(await f.arrayBuffer()).reduce((s, b) => s + String.fromCharCode(b), '')),
    })));
    act('/api/dataset/upload', { csv: await csv.text(), images, name: csv.name });
  };
}

// ---------------------------------------------------------------- map (r8) with brushing (r9, r10)
function colorFor() {
  const labels = new Map((S.labeling?.r19 || []).map((x) => [x.id, x.label]));
  if (ui.colorBy === '__label') {
    const set = S.labeling?.labelSet || [];
    return (id) => (labels.has(id) ? PALETTE[set.indexOf(labels.get(id)) % PALETTE.length] : '#c3c9d2');
  }
  const col = S.r7.columns.find((c) => c.name === ui.colorBy);
  if (!col) return () => '#8792a2';
  if (col.type === 'category') {
    const vals = [...new Set(S.r7.rows.map((r) => r[col.name]))];
    return (id) => PALETTE[vals.indexOf(rowById(id)[col.name]) % PALETTE.length];
  }
  const xs = S.r7.rows.map((r) => r[col.name]);
  const lo = Math.min(...xs), hi = Math.max(...xs);
  return (id) => `hsl(220, 70%, ${80 - 50 * ((rowById(id)[col.name] - lo) / (hi - lo || 1))}%)`;
}

function renderMap() {
  const el = $('#map-card');
  if (!S?.r8) {
    el.innerHTML = `<h2>Map <span class="tag">r8 spatial</span></h2>
      <p class="muted">${S ? 'Press <b>Build map</b>: the table is parsed into structure graphs (r3) and metadata (r4), both structures and images are embedded by a model (r5, r6), joined (r7) and projected to 2-D (r8).' : 'Load the sample dataset or upload a CSV with columns <code>id</code>, <code>image</code>, <code>structure</code> (edges like <code>a &gt; b; b &gt; c</code>) plus any metadata columns, together with the image files.'}</p>`;
    return;
  }
  const W = 600, H = 440, P = 24;
  const ws = new Set(S.r9.map((r) => r.id)), fo = new Set(S.r10.map((r) => r.id));
  const q = S.search?.r11?.id, rv = S.labeling?.r25?.id;
  const res = new Set((lastOf(S.search?.rounds)?.r17 || []).map((r) => r.id));
  const color = colorFor();
  const pts = S.r8.map((p) => ({ ...p, sx: P + p.x * (W - 2 * P), sy: H - P - p.y * (H - 2 * P) }));
  const opts = [['', 'none'], ['__label', 'label (r19)'], ...S.r7.columns.filter((c) => c.type !== 'text').map((c) => [c.name, c.axis ? `${c.group}: ${c.axis}` : c.name])];
  el.innerHTML = `
    <h2>Map <span class="tag">r8 spatial · PCA of r5+r6</span></h2>
    <div class="row">
      Brush writes to:
      <button data-brush="r9" class="${ui.brush === 'r9' ? 'on' : ''}">Working set (r9) · ${S.r9.length}</button>
      <button data-brush="r10" class="${ui.brush === 'r10' ? 'on' : ''}">Focus set (r10) · ${S.r10.length}</button>
      <span class="muted">drag to select · shift-drag adds · click empty space clears</span>
      <span style="margin-left:auto">Colour <select id="color-by">${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === ui.colorBy ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></span>
    </div>
    <svg class="map" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
      ${pts.map((p) => `
        <g class="pt" data-id="${esc(p.id)}">
          ${res.has(p.id) ? `<circle cx="${p.sx}" cy="${p.sy}" r="12" fill="none" stroke="var(--result)" stroke-width="2"/>` : ''}
          ${fo.has(p.id) ? `<circle cx="${p.sx}" cy="${p.sy}" r="9.5" fill="none" stroke="var(--focus)" stroke-width="2"/>` : ''}
          <circle cx="${p.sx}" cy="${p.sy}" r="6.5" fill="${color(p.id)}" stroke="${ws.has(p.id) ? 'var(--ws)' : '#fff'}" stroke-width="${ws.has(p.id) ? 2.5 : 1}"/>
          ${p.id === q || p.id === rv ? `<text x="${p.sx + 9}" y="${p.sy - 8}" font-size="15" fill="var(--query)">★</text>` : ''}
        </g>`).join('')}
      <rect id="brush" fill="rgba(37,99,235,0.08)" stroke="#2563eb" stroke-dasharray="4 3" visibility="hidden"/>
    </svg>
    <div class="legend">
      <span><i style="border:2.5px solid var(--ws)"></i>working set r9</span>
      <span><i style="border:2px solid var(--focus)"></i>focus set r10</span>
      <span><i style="border:2px solid var(--result)"></i>search results r17</span>
      <span style="color:var(--query)">★ query r11 / review item r25</span>
    </div>`;
  el.querySelectorAll('[data-brush]').forEach((b) => (b.onclick = () => { ui.brush = b.dataset.brush; renderMap(); }));
  $('#color-by').onchange = (e) => { ui.colorBy = e.target.value; renderMap(); };
  attachBrush(el.querySelector('svg'), pts);
}

function attachBrush(svg, pts) {
  const rect = svg.querySelector('#brush');
  const tip = $('#tooltip');
  const toLocal = (e) => { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); };
  let start = null;
  svg.onpointerdown = (e) => { start = toLocal(e); start.shift = e.shiftKey; svg.setPointerCapture(e.pointerId); };
  svg.onpointermove = (e) => {
    const g = e.target.closest('.pt');
    if (g && !start) {
      const r = rowById(g.dataset.id);
      tip.hidden = false;
      tip.style.left = e.clientX + 14 + 'px'; tip.style.top = e.clientY + 10 + 'px';
      tip.innerHTML = `${img(r.id, '')}<b>${esc(r.id)}</b> ${esc(r.name ?? '')}<br><span style="opacity:.75">${esc(r.structure)}</span>`;
    } else tip.hidden = true;
    if (!start) return;
    const p = toLocal(e);
    rect.setAttribute('x', Math.min(p.x, start.x)); rect.setAttribute('y', Math.min(p.y, start.y));
    rect.setAttribute('width', Math.abs(p.x - start.x)); rect.setAttribute('height', Math.abs(p.y - start.y));
    rect.setAttribute('visibility', 'visible');
  };
  svg.onpointerleave = () => (tip.hidden = true);
  svg.onpointerup = (e) => {
    if (!start) return;
    const p = toLocal(e);
    const x0 = Math.min(p.x, start.x), x1 = Math.max(p.x, start.x), y0 = Math.min(p.y, start.y), y1 = Math.max(p.y, start.y);
    const current = new Set(S[ui.brush].map((r) => r.id));
    let ids;
    if (x1 - x0 < 4 && y1 - y0 < 4) {
      // click: toggle a point, or clear when clicking empty space
      const g = e.target.closest('.pt');
      if (g) { current.has(g.dataset.id) ? current.delete(g.dataset.id) : current.add(g.dataset.id); ids = [...current]; }
      else ids = start.shift ? [...current] : [];
    } else {
      const inside = pts.filter((q) => q.sx >= x0 && q.sx <= x1 && q.sy >= y0 && q.sy <= y1).map((q) => q.id);
      ids = start.shift ? [...new Set([...current, ...inside])] : inside;
    }
    start = null;
    rect.setAttribute('visibility', 'hidden');
    act('/api/select', { kind: ui.brush, ids });
  };
}

// ---------------------------------------------------------------- table (r7)
function renderTable() {
  const el = $('#table-card');
  if (!S?.r7) { el.innerHTML = S ? `<h2>Table <span class="tag">r1 tabular</span></h2><div class="scroll"><table><tr>${Object.keys(S.r1[0]).map((k) => `<th>${esc(k)}</th>`).join('')}</tr>${S.r1.map((r) => `<tr>${Object.values(r).map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</table></div>` : ''; return; }
  const ws = new Set(S.r9.map((r) => r.id));
  const meta = S.r7.columns.filter((c) => !c.group);
  const g = S.r7.columns.filter((c) => c.group === 'structure'), v = S.r7.columns.filter((c) => c.group === 'image');
  const vecCell = (r, cols) => `<td title="${esc(cols.map((c) => `${c.axis}: ${r[c.name].toFixed(2)}`).join('\n'))}"><svg width="${cols.length * 7}" height="18">${cols.map((c, i) => `<rect x="${i * 7}" y="${18 - 18 * r[c.name]}" width="5" height="${18 * r[c.name]}" fill="#475569"/>`).join('')}</svg></td>`;
  el.innerHTML = `
    <h2>Enriched table <span class="tag">r7 tabular = r4 + r5 + r6</span></h2>
    <p class="muted" style="margin:0 0 6px">Structure axes (model_1): ${esc(S.r5.axes.join(' · '))}<br>Image axes (model_2): ${esc(S.r6.axes.join(' · '))}</p>
    <div class="scroll"><table>
      <tr><th></th>${meta.map((c) => `<th>${esc(c.name)}</th>`).join('')}<th>r5</th><th>r6</th></tr>
      ${S.r7.rows.map((r) => `<tr class="${ws.has(r.id) ? 'ws' : ''}"><td>${img(r.id)}</td>${meta.map((c) => `<td>${esc(r[c.name])}</td>`).join('')}${vecCell(r, g)}${vecCell(r, v)}</tr>`).join('')}
    </table></div>`;
}

// ---------------------------------------------------------------- shared: r13 form + search round view
function defaultR13() {
  return { weights: { structure: 1, image: 1, meta: 0.5 }, perChannel: 15, k: 8, filters: {}, criterion: '', minRelevance: 0.5 };
}

function specForm(key, title) {
  const d = ui.drafts[key];
  const cols = metaColumns();
  return `
    <form class="spec" data-form="${key}">
      ${['structure', 'image', 'meta'].map((c) => `<label>${c} weight</label><div class="row"><input type="range" min="0" max="1" step="0.1" name="w_${c}" value="${d.weights[c]}"><output>${d.weights[c]}</output></div>`).join('')}
      <label>candidates / channel</label><input type="number" name="perChannel" min="3" max="50" value="${d.perChannel}">
      <label>results (k)</label><input type="number" name="k" min="1" max="30" value="${d.k}">
      ${cols.map((c) => {
        const f = d.filters[c.name];
        if (c.type === 'category') {
          const vals = [...new Set(S.r7.rows.map((r) => r[c.name]))].sort();
          return `<label>filter ${esc(c.name)}</label><select name="f_${esc(c.name)}"><option value="">any</option>${vals.map((v) => `<option ${f === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
        }
        return `<label>filter ${esc(c.name)}</label><div class="row"><input type="number" step="any" placeholder="min" name="fmin_${esc(c.name)}" value="${f?.min ?? ''}"> – <input type="number" step="any" placeholder="max" name="fmax_${esc(c.name)}" value="${f?.max ?? ''}"></div>`;
      }).join('')}
      <label>relevance criterion</label><textarea name="criterion" placeholder="e.g. same symbol, any colours">${esc(d.criterion)}</textarea>
      <label>min relevance</label><div class="row"><input type="range" min="0" max="1" step="0.05" name="minRelevance" value="${d.minRelevance}"><output>${d.minRelevance}</output></div>
      <span></span><div><button class="primary" type="submit" ${job.running ? 'disabled' : ''}>${esc(title)}</button></div>
    </form>`;
}

function bindSpecForm(key, path) {
  const form = document.querySelector(`form[data-form="${key}"]`);
  if (!form) return;
  const read = () => {
    const d = ui.drafts[key];
    const fd = new FormData(form);
    for (const c of ['structure', 'image', 'meta']) d.weights[c] = Number(fd.get('w_' + c));
    d.perChannel = Number(fd.get('perChannel')); d.k = Number(fd.get('k'));
    d.criterion = fd.get('criterion'); d.minRelevance = Number(fd.get('minRelevance'));
    for (const c of metaColumns()) {
      if (c.type === 'category') d.filters[c.name] = fd.get('f_' + c.name) || '';
      else d.filters[c.name] = { min: fd.get('fmin_' + c.name), max: fd.get('fmax_' + c.name) };
    }
    form.querySelectorAll('input[type=range]').forEach((r) => (r.nextElementSibling.textContent = r.value));
  };
  form.oninput = read;
  form.onsubmit = (e) => { e.preventDefault(); read(); ui.viewRound[key] = null; act(path, { r13: ui.drafts[key] }); };
}

function candidatesView(r12) {
  return `<div class="cols3">${r12.map((t) => `<div><b>${esc(t.channel)}</b> <span class="muted">${t.rows.length}</span><ol>${t.rows.slice(0, 15).map((r) => `<li>${esc(r.id)} <span class="muted">${r.distance}</span></li>`).join('')}</ol></div>`).join('')}</div>`;
}

function metricsView(m) {
  const items = Object.entries(m).filter(([, v]) => typeof v !== 'object' || v === null);
  const nested = Object.entries(m).filter(([, v]) => v && typeof v === 'object');
  return `<div class="metrics">${items.map(([k, v]) => `<div><b>${typeof v === 'number' && v <= 1 && /Relevance|Agreement|coverage|Accuracy/i.test(k) ? pct(v) : esc(v ?? '–')}</b><span>${esc(k)}</span></div>`).join('')}
    ${nested.map(([k, v]) => `<div><span>${esc(k)}</span><div class="chips">${Object.entries(v).map(([a, b]) => `<span>${esc(a)}: ${typeof b === 'number' && b <= 1 && k !== 'labelDistribution' ? pct(b) : esc(b)}</span>`).join('')}</div></div>`).join('')}</div>`;
}

function roundsView(key, rounds) {
  if (rounds.length < 2) return '';
  const cur = ui.viewRound[key] ?? rounds.length - 1;
  return `<h3>Rounds (human modify → rerun)</h3>
    <table class="rounds-table"><tr><th>round</th><th>weights s/i/m</th><th>k</th><th>criterion</th><th>results</th><th>mean rel.</th><th>agreement</th><th></th></tr>
    ${rounds.map((r, i) => `<tr class="${i === cur ? 'sel' : ''}"><td>${i + 1}</td><td>${r.r13.weights.structure}/${r.r13.weights.image}/${r.r13.weights.meta}</td><td>${r.r13.k}</td><td>${esc(r.r13.criterion || '–')}</td><td>${r.r18.results}</td><td>${pct(r.r18.meanRelevance)}</td><td>${pct(r.r18.channelAgreement)}</td><td><button data-round="${key}:${i}">view</button></td></tr>`).join('')}
    </table>`;
}

function roundView(key, round, { pick = false, r9ids = null } = {}) {
  if (!round) return '';
  const kept = new Set(round.r17.map((r) => r.id));
  const judged = new Map(round.r16.map((j) => [j.id, j]));
  return `
    <h3>Results <span class="tag">r15 fused → r16 judged → r17 kept</span></h3>
    <table>
      <tr>${pick ? '<th></th>' : ''}<th></th><th>id</th><th>ranks s/i/m</th><th>relevance</th><th>reason (model_3)</th></tr>
      ${round.r15.map((r) => {
        const j = judged.get(r.id) || {};
        const inWs = !r9ids || r9ids.has(r.id);
        return `<tr class="${kept.has(r.id) ? '' : 'dropped'}">
          ${pick ? `<td>${kept.has(r.id) ? `<input type="checkbox" data-check="${esc(r.id)}" ${!inWs ? 'disabled title="outside the working set"' : ui.checked.has(r.id) ? 'checked' : ''}>` : ''}</td>` : ''}
          <td>${img(r.id)}</td><td>${esc(r.id)}<br><span class="muted">${esc(r.item.name ?? '')}</span></td>
          <td>${['structure', 'image', 'meta'].map((c) => r.ranks[c] ?? '·').join(' / ')}</td>
          <td>${bar(j.relevance, 'rel')} ${pct(j.relevance)}</td><td>${esc(j.reason)}</td></tr>`;
      }).join('') || '<tr><td colspan="6" class="muted">no candidates passed the filters</td></tr>'}
    </table>
    <h3>Metrics <span class="tag">r18 evaluation record (tool_4)</span></h3>
    ${metricsView(round.r18)}`;
}

// ---------------------------------------------------------------- process 2 panel
function renderSearch() {
  if (!S?.r7) return `<div class="card"><p class="muted">Build the map first (process 1).</p></div>`;
  const s = S.search;
  const focus = S.r10;
  let html = `<div class="card">
    <h2>Pick a query item <span class="tag">r10 → human select → r11</span></h2>
    ${focus.length ? `<div class="scroll" style="max-height:180px"><table>${focus.map((r) => `<tr class="click ${s?.r11?.id === r.id ? 'sel' : ''}" data-query="${esc(r.id)}"><td>${img(r.id)}</td><td>${esc(r.id)}</td><td>${esc(r.name ?? '')}</td><td class="muted">${esc(r.structure)}</td></tr>`).join('')}</table></div>`
      : `<p class="notice">Switch the brush to <b>Focus set (r10)</b> and drag on the map to choose candidates for a query.</p>`}
  </div>`;
  if (s?.r11) {
    if (!ui.drafts.search) ui.drafts.search = lastOf(s.rounds)?.r13 ? structuredClone(lastOf(s.rounds).r13) : defaultR13();
    for (const [k, v] of Object.entries(ui.drafts.search.filters)) if (v && v.eq != null) ui.drafts.search.filters[k] = v.eq;
    const cur = s.rounds[ui.viewRound.search ?? s.rounds.length - 1];
    html += `<div class="card">
      <div class="query">${img(s.r11.id, 'big')}<div><b>Query r11: ${esc(s.r11.id)} ${esc(s.r11.name ?? '')}</b><br><span class="muted">${esc(s.r11.structure)}</span></div></div>
      <h3>Candidates per channel <span class="tag">r12* (tool_3 match)</span></h3>${candidatesView(s.r12)}
      <h3>Search specification <span class="tag">r13 instruction record</span></h3>
      ${specForm('search', s.rounds.length ? 'Refine & rerun search' : 'Run search')}
      ${roundsView('search', s.rounds)}
      ${roundView('search', cur)}
    </div>`;
  }
  return html;
}

// ---------------------------------------------------------------- process 3 panel
function renderLabel() {
  if (!S?.r7) return `<div class="card"><p class="muted">Build the map first (process 1).</p></div>`;
  const ready = S.r9.length && lastOf(S.search?.rounds)?.r18;
  if (!ready) return `<div class="card"><h2>Assisted labeling</h2><p class="notice">Labeling starts from a working set (r9) and a finished search (r11, r13, r18).<br>${S.r9.length ? '✓' : '✗'} working set brushed on the map<br>${lastOf(S.search?.rounds)?.r18 ? '✓' : '✗'} similarity search run in tab 2</p></div>`;
  const L = S.labeling || { labelSet: [], r19: [], r19History: [], assist: [] };
  const labels = new Map(L.r19.map((x) => [x.id, x.label]));
  const A = lastOf(L.assist);
  const proposals = new Map((A?.r22 || []).map((x) => [x.id, x]));
  const opt = (sel) => `<option value="">–</option>${L.labelSet.map((l) => `<option ${l === sel ? 'selected' : ''}>${esc(l)}</option>`).join('')}`;
  let html = `<div class="card">
    <h2>Labels <span class="tag">human assign → r19</span></h2>
    <div class="row">Label set <input id="labelset" value="${esc(L.labelSet.join(', '))}" placeholder="e.g. royal, maritime, rural" style="flex:1"><button id="save-labelset">Set labels</button></div>
    ${L.labelSet.length ? `<div class="scroll" style="max-height:260px;margin-top:8px"><table>
      <tr><th></th><th>id</th><th>structure</th><th>label (r19)</th><th>model / kNN (r22)</th></tr>
      ${S.r9.map((r) => { const p = proposals.get(r.id); const v = ui.labelEdits.has(r.id) ? ui.labelEdits.get(r.id) : labels.get(r.id) || '';
        return `<tr><td>${img(r.id)}</td><td>${esc(r.id)}</td><td class="muted">${esc(r.structure)}</td><td><select data-label="${esc(r.id)}">${opt(v)}</select></td>
        <td>${p ? `${esc(p.modelLabel)} ${pct(p.modelConfidence)} / ${esc(p.knnLabel ?? '–')} <span class="${p.agree ? '' : 'agree-no'}">${p.agree ? '✓' : '≠'}</span>` : ''}</td></tr>`; }).join('')}
    </table></div>
    <div class="row" style="margin-top:8px"><button class="primary" id="save-labels" ${ui.labelEdits.size ? '' : 'disabled'}>Save ${ui.labelEdits.size || ''} label change(s)</button>
      <button id="assist" ${!L.r19.length || job.running ? 'disabled' : ''}>Run assist round (model_4 → kNN → model_5 → metrics)</button></div>` : '<p class="muted">Define a label set to start labeling the working set.</p>'}
  </div>`;
  if (A) {
    html += `<div class="card">
      <h2>Assist round ${L.assist.length} <span class="tag">r20 r21 → r22 → r23, r24</span></h2>
      <h3>Proposals vs executed kNN <span class="tag">r22</span></h3>
      <div class="scroll" style="max-height:200px"><table><tr><th>id</th><th>model_4 label</th><th>confidence (r21)</th><th>kNN</th><th>rationale</th></tr>
      ${A.r22.map((x) => `<tr><td>${esc(x.id)}</td><td>${esc(x.modelLabel)}</td><td>${bar(x.modelConfidence)} ${pct(x.modelConfidence)}</td><td class="${x.agree ? '' : 'agree-no'}">${esc(x.knnLabel ?? '–')} ${pct(x.knnConfidence)}</td><td class="muted">${esc(x.rationale)}</td></tr>`).join('') || '<tr><td colspan=5 class="muted">every working-set item is labeled</td></tr>'}
      </table></div>
      <h3>Review queue <span class="tag">r23 selected by model_5 → click to pick r25</span></h3>
      <table>${A.r23.map((x) => `<tr class="click ${L.r25?.id === x.id ? 'sel' : ''}" data-review="${esc(x.id)}"><td>${x.priority}</td><td>${img(x.id)}</td><td>${esc(x.id)}</td><td>${esc(x.why)}</td></tr>`).join('') || '<tr><td class="muted">nothing to review</td></tr>'}</table>
      <h3>Labeling metrics <span class="tag">r24 (tool_4)</span></h3>${metricsView(A.r24)}
    </div>`;
  }
  if (L.r25 && L.review) {
    if (!ui.drafts.review) {
      const base = lastOf(L.review.rounds)?.r13 || lastOf(S.search.rounds).r13; // r13_2 starts from r13_1
      ui.drafts.review = structuredClone(base);
      for (const [k, v] of Object.entries(ui.drafts.review.filters)) if (v && v.eq != null) ui.drafts.review.filters[k] = v.eq;
    }
    const R = lastOf(L.review.rounds);
    const p = proposals.get(L.r25.id);
    if (!ui.reviewLabel) ui.reviewLabel = labels.get(L.r25.id) || p?.modelLabel || L.labelSet[0];
    const cur = L.review.rounds[ui.viewRound.review ?? L.review.rounds.length - 1];
    html += `<div class="card">
      <div class="query">${img(L.r25.id, 'big')}<div><b>Review item r25: ${esc(L.r25.id)} ${esc(L.r25.name ?? '')}</b><br><span class="muted">${esc(L.r25.structure)}</span><br>${p ? `model: ${esc(p.modelLabel)} (${pct(p.modelConfidence)}) · kNN: ${esc(p.knnLabel)}` : ''}</div></div>
      <h3>Similar items <span class="tag">r12_2 (tool_3 match)</span></h3>${candidatesView(L.review.r12)}
      <h3>Search specification <span class="tag">r13_2</span></h3>${specForm('review', L.review.rounds.length ? 'Refine & rerun' : 'Find similar items')}
      ${roundsView('review', L.review.rounds)}
      ${roundView('review', cur, { pick: true, r9ids: new Set(S.r9.map((r) => r.id)) })}
      ${R ? `<h3>Assign <span class="tag">human assign → r19, back to labeling</span></h3>
        <div class="row">Label <select id="review-label">${L.labelSet.map((l) => `<option ${l === ui.reviewLabel ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
        to ${esc(L.r25.id)} and ${ui.checked.size} ticked result(s) <button class="primary" id="review-assign">Assign</button></div>` : ''}
    </div>`;
  }
  if (L.r19History.length) {
    html += `<div class="card"><h3 style="margin-top:0">Label history <span class="tag">r19 versions</span></h3>
      <table>${L.r19History.slice().reverse().map((h) => `<tr><td class="muted">${new Date(h.at).toLocaleTimeString()}</td><td>${esc(h.via)}</td><td>${h.r19.length} labeled</td></tr>`).join('')}</table></div>`;
  }
  return html;
}

function renderPanel() {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
  const panel = $('#panel');
  panel.innerHTML = ui.tab === 'search' ? renderSearch() : renderLabel();
  bindSpecForm('search', '/api/p2/run');
  bindSpecForm('review', '/api/p3/review/run');
  panel.querySelectorAll('[data-query]').forEach((tr) => (tr.onclick = () => { ui.drafts.search = null; ui.viewRound.search = null; act('/api/p2/query', { id: tr.dataset.query }); }));
  panel.querySelectorAll('[data-round]').forEach((b) => (b.onclick = () => { const [k, i] = b.dataset.round.split(':'); ui.viewRound[k] = Number(i); renderPanel(); }));
  panel.querySelectorAll('[data-label]').forEach((s) => (s.onchange = () => { ui.labelEdits.set(s.dataset.label, s.value); renderPanel(); }));
  panel.querySelectorAll('[data-review]').forEach((tr) => (tr.onclick = () => { ui.drafts.review = null; ui.viewRound.review = null; ui.checked.clear(); ui.reviewLabel = ''; act('/api/p3/review', { id: tr.dataset.review }); }));
  panel.querySelectorAll('[data-check]').forEach((c) => (c.onchange = () => { c.checked ? ui.checked.add(c.dataset.check) : ui.checked.delete(c.dataset.check); renderPanel(); }));
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  on('save-labelset', () => act('/api/p3/labels', { labelSet: $('#labelset').value.split(',') }));
  on('save-labels', () => { const edits = [...ui.labelEdits].map(([id, label]) => ({ id, label })); ui.labelEdits.clear(); act('/api/p3/labels', { edits }); });
  on('assist', () => act('/api/p3/assist', {}));
  const rl = $('#review-label'); if (rl) rl.onchange = () => (ui.reviewLabel = rl.value);
  on('review-assign', () => { const ids = [...ui.checked]; ui.checked.clear(); const label = ui.reviewLabel; ui.reviewLabel = ''; act('/api/p3/review/assign', { label, ids }); });
}

function render() {
  renderHeader();
  renderMap();
  renderTable();
  renderPanel();
}

document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => { ui.tab = b.dataset.tab; renderPanel(); }));
refresh();
