// System X frontend. Every view is named after the design representation it renders.
const OPS = ['relu', 'tanh', 'sigmoid', 'residual', 'identity'];
const OP_LABEL = { relu: 'ReLU', tanh: 'tanh', sigmoid: 'sigm', residual: 'res', identity: 'id' };
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (v) => (v == null ? '–' : (100 * v).toFixed(1) + '%');
const clone = (o) => JSON.parse(JSON.stringify(o));

let S = null;                       // latest server snapshot
const ui = {
  tab: 'setup',
  draft: null, draftVersion: null, dirty: false,   // template being edited (human modify, process 1)
  focusedKey: null,                                 // focused_candidate_1 (process 3)
  selectedPaths: new Set(),                         // selected_paths_1* (process 5) as "layer:op"
  sig: {},
};

// ---------- API ----------
async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
}
async function act(path, body) {
  try {
    const r = await api(path, body ?? {});
    if (r && r.datasets) { S = r; render(); } else await refresh();
    return r;
  } catch (e) { toast(e.message); throw e; }
}
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 4000);
}
async function refresh() { S = await api('/api/state'); render(); }
async function poll() {
  try { await refresh(); } catch { /* server restarting */ }
  const busy = S && (S.training.status === 'running' || S.search?.status === 'running' || S.final?.status === 'running');
  setTimeout(poll, busy ? 400 : 1500);
}
// Re-render a panel only when the data it shows changed (keeps hover/brush/input state intact).
function changed(key, value) {
  const s = JSON.stringify(value);
  if (ui.sig[key] === s) return false;
  ui.sig[key] = s; return true;
}

// ---------- colour ----------
const SEQ = [[0xdc, 0xeb, 0xfb], [0x25, 0x7d, 0xe0], [0x0f, 0x4c, 0x97]];
function seqColor(t) {
  t = Math.max(0, Math.min(1, t));
  const [a, b, u] = t < 0.5 ? [SEQ[0], SEQ[1], t * 2] : [SEQ[1], SEQ[2], (t - 0.5) * 2];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * u)).join(',')})`;
}

// ---------- tooltip ----------
const tip = $('tooltip');
function showTip(html, x, y) { tip.innerHTML = html; tip.classList.remove('hidden'); tip.style.left = x + 14 + 'px'; tip.style.top = y + 12 + 'px'; }
function hideTip() { tip.classList.add('hidden'); }
document.addEventListener('pointerover', (e) => {
  const t = e.target.closest?.('[data-tip]');
  if (t) showTip(t.dataset.tip, e.clientX, e.clientY);
});
document.addEventListener('pointerout', (e) => { if (e.target.closest?.('[data-tip]')) hideTip(); });

// ---------- template graph (template_*, template_overlay_1, path_frequency_1) ----------
function templateSVG(template, { freq = null, overlay = null, selected = null, interactive = false, compact = false } = {}) {
  const L = template.layers.length;
  const colW = compact ? 44 : 96, boxW = compact ? 34 : 70, boxH = compact ? 11 : 24, gap = compact ? 3 : 7;
  const top = compact ? 4 : 22, left = compact ? 8 : 34;
  const H = top + OPS.length * (boxH + gap) + (compact ? 2 : 10);
  const jx = (l) => left + l * colW;
  const jy = top + (OPS.length * (boxH + gap) - gap) / 2;
  const box = (l, k) => ({ x: jx(l) + (colW - boxW) / 2, y: top + k * (boxH + gap) });
  const W = jx(L) + (compact ? 8 : 34);
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" role="img" aria-label="supernet template">`;
  // edges
  template.layers.forEach((layer, l) => layer.ops.forEach((o, k) => {
    if (!o.enabled) return;
    const b = box(l, k);
    s += `<path d="M${jx(l)},${jy} L${b.x},${b.y + boxH / 2} M${b.x + boxW},${b.y + boxH / 2} L${jx(l + 1)},${jy}" stroke="#d8d8d4" stroke-width="1" fill="none"/>`;
  }));
  // overlay path (focused candidate)
  if (overlay) {
    const pts = [[jx(0), jy]];
    overlay.forEach((op, l) => { const b = box(l, OPS.indexOf(op)); pts.push([b.x, b.y + boxH / 2], [b.x + boxW, b.y + boxH / 2], [jx(l + 1), jy]); });
    s += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#f47230" stroke-width="${compact ? 2 : 3}" stroke-linejoin="round" stroke-linecap="round"/>`;
  }
  // boxes
  template.layers.forEach((layer, l) => {
    if (!compact) s += `<text x="${jx(l) + colW / 2}" y="12" text-anchor="middle" font-size="11" fill="#666">layer ${l + 1}</text>`;
    layer.ops.forEach((o, k) => {
      const b = box(l, k);
      const f = freq?.[l]?.[k];
      const sel = selected?.has(`${l}:${o.kind}`);
      const onPath = overlay && overlay[l] === o.kind;
      const fill = !o.enabled ? '#fafaf8' : f ? (f.frequency > 0 ? seqColor(0.08 + 0.92 * f.frequency) : '#ffffff') : '#ffffff';
      const dark = f && f.frequency > 0.45 && o.enabled;
      const stroke = sel ? '#191919' : onPath ? '#f47230' : o.enabled ? '#b5b5b0' : '#d0d0cc';
      const tipText = `<b>layer ${l + 1} · ${o.kind}</b><br>${o.enabled ? 'enabled' : 'disabled'}` +
        (f ? `<br>path frequency ${pct(f.frequency)}<br>mean path fitness ${f.meanFitness == null ? '–' : f.meanFitness.toFixed(3)}` : '');
      s += `<g ${interactive ? `data-layer="${l}" data-op="${o.kind}" style="cursor:pointer"` : ''} data-tip="${esc(tipText)}">` +
        `<rect x="${b.x}" y="${b.y}" width="${boxW}" height="${boxH}" rx="${compact ? 2 : 4}" fill="${fill}" stroke="${stroke}" stroke-width="${sel || onPath ? 2.5 : 1}" ${o.enabled ? '' : 'stroke-dasharray="3 2"'}/>`;
      if (!compact) {
        const label = OP_LABEL[o.kind] + (f && o.enabled ? ` ${Math.round(100 * f.frequency)}%` : '');
        s += `<text x="${b.x + boxW / 2}" y="${b.y + boxH / 2 + 4}" text-anchor="middle" font-size="11" fill="${!o.enabled ? '#aaa' : dark ? '#fff' : '#191919'}" ${o.enabled ? '' : 'text-decoration="line-through"'}>${label}</text>`;
      }
      s += '</g>';
    });
  });
  // junction nodes
  for (let l = 0; l <= L; l++) s += `<circle cx="${jx(l)}" cy="${jy}" r="${compact ? 2.5 : 5}" fill="#191919"/>`;
  if (!compact) {
    s += `<text x="${jx(0) - 8}" y="${jy - 9}" text-anchor="middle" font-size="10" fill="#666">stem</text>`;
    s += `<text x="${jx(L) + 8}" y="${jy - 9}" text-anchor="middle" font-size="10" fill="#666">head</text>`;
  }
  return s + '</svg>';
}

// ---------- line chart (training_loss_1, fitness history) ----------
function lineChart(el, series, { yLabel = '', xLabel = '', yDomain = null, height = 190 } = {}) {
  const W = 520, H = height, m = { l: 44, r: 12, t: 22, b: 30 };
  const n = Math.max(...series.map((s) => s.values.length), 1);
  const all = series.flatMap((s) => s.values).filter(Number.isFinite);
  let [lo, hi] = yDomain || [Math.min(...all), Math.max(...all)];
  if (!all.length) [lo, hi] = [0, 1];
  if (hi - lo < 1e-9) { lo -= 0.05; hi += 0.05; }
  const pad = (hi - lo) * 0.06; lo = lo >= 0 ? Math.max(0, lo - pad) : lo - pad; hi += pad;
  const x = (i) => m.l + (n <= 1 ? 0 : (i / (n - 1)) * (W - m.l - m.r));
  const y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);
  let s = `<svg viewBox="0 0 ${W} ${H}">`;
  for (let k = 0; k <= 4; k++) {
    const v = lo + ((hi - lo) * k) / 4;
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="#ececea"/><text x="${m.l - 6}" y="${y(v) + 4}" font-size="10" text-anchor="end" fill="#666">${v.toFixed(Math.abs(hi - lo) < 0.2 ? 3 : 2)}</text>`;
  }
  s += `<text x="${m.l}" y="${H - 6}" font-size="10" fill="#666">${esc(xLabel)} 1</text><text x="${W - m.r}" y="${H - 6}" font-size="10" text-anchor="end" fill="#666">${n}</text>`;
  s += `<text x="${(W + m.l) / 2}" y="${H - 6}" font-size="10" text-anchor="middle" fill="#666">${esc(xLabel)}</text>`;
  s += `<text x="4" y="11" font-size="10" fill="#666">${esc(yLabel)}</text>`;
  for (const ser of series) {
    if (!ser.values.length) continue;
    s += `<polyline fill="none" stroke="${ser.color}" stroke-width="2" stroke-linejoin="round" points="${ser.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/>`;
    const last = ser.values.length - 1;
    s += `<circle cx="${x(last)}" cy="${y(ser.values[last])}" r="3" fill="${ser.color}"/>`;
  }
  s += `<line class="xh" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" stroke="#191919" stroke-width="1" opacity="0"/>`;
  s += `<rect class="hit" x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="transparent"/></svg>`;
  const legend = series.length > 1 ? `<div class="legend">${series.map((q) => `<span><span class="sw" style="background:${q.color}"></span>${esc(q.name)}</span>`).join('')}</div>` : '';
  el.innerHTML = s + legend;
  const svg = el.querySelector('svg'), xh = svg.querySelector('.xh');
  svg.querySelector('.hit').addEventListener('pointermove', (e) => {
    const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
    const q = p.matrixTransform(svg.getScreenCTM().inverse());
    const i = Math.round(((q.x - m.l) / (W - m.l - m.r)) * (n - 1));
    if (i < 0 || i >= n) return;
    xh.setAttribute('x1', x(i)); xh.setAttribute('x2', x(i)); xh.setAttribute('opacity', 0.35);
    showTip(`<b>${esc(xLabel)} ${i + 1}</b>` + series.map((q2) => `<br>${esc(q2.name)}: ${q2.values[i] == null ? '–' : q2.values[i].toFixed(3)}`).join(''), e.clientX, e.clientY);
  });
  svg.querySelector('.hit').addEventListener('pointerleave', () => { xh.setAttribute('opacity', 0); hideTip(); });
}

const pathChips = (ops) => ops.map((o) => `<span class="chip">${OP_LABEL[o]}</span>`).join('');

// ================= Process 1 =================
function miniScatter(points) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const C = ['#257de0', '#f47230', '#00b894', '#6a4ce2'];
  const sx = (v) => 6 + ((v - x0) / (x1 - x0 || 1)) * 162, sy = (v) => 6 + (1 - (v - y0) / (y1 - y0 || 1)) * 78;
  return `<svg width="174" height="90">${points.map((p) => `<circle cx="${sx(p[0]).toFixed(1)}" cy="${sy(p[1]).toFixed(1)}" r="1.6" fill="${p[2] < 4 ? C[p[2]] : '#888'}"/>`).join('')}</svg>`;
}

function renderDatasets() {
  if (!changed('datasets', [S.datasets.map((d) => d.id), S.dataset])) return;
  // datasets_1* gallery — human select
  $('dataset-gallery').innerHTML = S.datasets.map((d) => `
    <div class="card ${d.id === S.dataset ? 'selected' : ''}" data-ds="${esc(d.id)}">
      ${miniScatter(d.scatter)}
      <h3>${esc(d.name)}</h3>
      <p>${esc(d.description)}</p>
      <p>${d.rows} rows · ${d.features.length} features · ${d.classes.length} classes</p>
    </div>`).join('') + `
    <label class="card" style="display:flex;flex-direction:column;justify-content:center;align-items:center;gap:6px">
      <span style="font-size:22px">＋</span><span>Upload CSV</span>
      <p>numeric features, last column = class label</p>
      <input type="file" id="csv-input" accept=".csv,text/csv" hidden />
    </label>`;
  $('csv-input').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const r = await act('/api/datasets/upload', { name: f.name.replace(/\.csv$/i, ''), csv: await f.text() });
    if (r?.dataset) await act('/api/dataset/select', { id: r.dataset.id });
  });
  const d = S.datasets.find((x) => x.id === S.dataset);
  $('dataset-detail').innerHTML = !d ? 'No dataset selected.' : `
    <div class="kv"><b>name</b><span>${esc(d.name)}</span><b>split</b><span>${d.split.train} train · ${d.split.val} validation · ${d.split.test} test</span>
    <b>classes</b><span>${d.classes.map((c, i) => `${esc(c)} (${d.classCounts[i]})`).join(', ')}</span></div>
    <div class="table-wrap"><table><tr>${[...d.features, 'label'].map((f) => `<th>${esc(f)}</th>`).join('')}</tr>
    ${d.preview.map((r) => `<tr>${r.map((v, i) => `<td class="${i < r.length - 1 ? 'num' : ''}">${esc(v)}</td>`).join('')}</tr>`).join('')}</table></div>
    <p class="hint">Features are standardised before training.</p>`;
}
$('dataset-gallery').addEventListener('click', async (e) => {
  const c = e.target.closest('[data-ds]'); if (!c) return;
  if (S.search && !confirm('Selecting a dataset discards the current supernet and search. Continue?')) return;
  ui.focusedKey = null; ui.selectedPaths.clear();
  await act('/api/dataset/select', { id: c.dataset.ds });
});

function renderTemplateEditor() {
  const t = S.template;
  if (!t) { $('template-editor-graph').innerHTML = '<p class="hint">Select a dataset to get a default template.</p>'; $('template-editor-form').innerHTML = ''; return; }
  if (!ui.dirty && ui.draftVersion !== t.version) { ui.draft = clone(t); ui.draftVersion = t.version; ui.sig.editor = null; }
  if (!changed('editor', [ui.draft, ui.dirty])) return;
  const d = ui.draft;
  $('template-version').textContent = `template v${t.version}${ui.dirty ? ' (edited, unsaved)' : ''} · ${t.source}`;
  $('template-editor-form').innerHTML = `
    <label>layers <input type="number" id="ed-layers" min="1" max="8" value="${d.layers.length}"/></label>
    <label>hidden width <select id="ed-hidden">${[4, 8, 16, 32, 64].map((h) => `<option ${h === d.hidden ? 'selected' : ''}>${h}</option>`).join('')}</select></label>
    <label>epochs <input type="number" id="ed-epochs" min="1" max="200" value="${d.epochs}"/></label>
    <label>learning rate <input type="number" id="ed-lr" min="0.0001" max="1" step="0.001" value="${d.lr}"/></label>
    <label>batch <input type="number" id="ed-batch" min="4" max="512" value="${d.batch}"/></label>`;
  $('template-editor-graph').innerHTML = templateSVG(d, { interactive: true });
  $('template-dirty').textContent = ui.dirty ? 'Unsaved edits. Saving creates a new template version and requires retraining.' : '';
  $('btn-save-template').disabled = !ui.dirty;
  $('btn-reset-template').disabled = !ui.dirty;
  const bind = (id, fn) => $(id).addEventListener('change', (e) => { fn(e.target.value); ui.dirty = true; renderTemplateEditor(); });
  bind('ed-layers', (v) => {
    const n = Math.max(1, Math.min(8, Math.round(+v) || 1));
    while (d.layers.length < n) d.layers.push(clone(d.layers[d.layers.length - 1] || { ops: OPS.map((kind) => ({ kind, enabled: true })) }));
    d.layers.length = n;
  });
  bind('ed-hidden', (v) => (d.hidden = +v));
  bind('ed-epochs', (v) => (d.epochs = +v));
  bind('ed-lr', (v) => (d.lr = +v));
  bind('ed-batch', (v) => (d.batch = +v));
}
$('template-editor-graph').addEventListener('click', (e) => {
  const g = e.target.closest('[data-layer]'); if (!g || !ui.draft) return;
  const o = ui.draft.layers[+g.dataset.layer].ops.find((x) => x.kind === g.dataset.op);
  o.enabled = !o.enabled;
  if (!ui.draft.layers[+g.dataset.layer].ops.some((x) => x.enabled)) { o.enabled = true; return toast('each layer needs at least one enabled op'); }
  ui.dirty = true; renderTemplateEditor();
});
async function saveDraft() {
  if (S.search && !confirm('Saving template edits discards the trained weights and the current search. Continue?')) return false;
  await act('/api/template', { template: ui.draft });
  ui.dirty = false; ui.draftVersion = null; ui.focusedKey = null; ui.selectedPaths.clear();
  return true;
}
$('btn-save-template').onclick = () => saveDraft().catch(() => {});
$('btn-reset-template').onclick = () => { ui.dirty = false; ui.draftVersion = null; renderTemplateEditor(); };
$('btn-train').onclick = async () => {
  try { if (ui.dirty && !(await saveDraft())) return; await act('/api/train'); } catch { /* toasted */ }
};
$('btn-go-search').onclick = () => setTab('search');

function renderTraining() {
  const tr = S.training;
  $('btn-train').disabled = !S.dataset || tr.status === 'running' || S.search?.status === 'running';
  $('btn-go-search').disabled = !S.weightsReady;
  $('train-progress').firstElementChild.style.width = (tr.epochs ? (100 * tr.epoch) / tr.epochs : 0) + '%';
  $('train-label').textContent = tr.status === 'running' ? `epoch ${tr.epoch}/${tr.epochs}` :
    tr.status === 'done' ? `trained template v${tr.templateVersion} · final loss ${tr.loss.at(-1)?.toFixed(3)}` : S.dataset ? 'not trained yet' : '';
  if (changed('loss', tr.loss)) {
    if (tr.loss.length) lineChart($('loss-chart'), [{ name: 'training loss', values: tr.loss, color: '#257de0' }], { yLabel: 'mean cross-entropy loss', xLabel: 'epoch' });
    else $('loss-chart').innerHTML = '';
  }
}

// ================= Processes 2–6 =================
function focusedArch() {
  if (!ui.focusedKey || !S.space) return null;
  return S.space.sampled.find((a) => a.key === ui.focusedKey) || null;
}

// Process 5 (path_frequency_1, selected_paths_1) + process 3 (template_overlay_1)
function renderSearchTemplate() {
  const t = S.template; if (!t) return;
  const f = focusedArch();
  const freq = S.search?.pathFrequency ?? null;
  if (!changed('stemplate', [t, freq, f?.key, [...ui.selectedPaths]])) return;
  $('search-template-version').textContent = `v${t.version}`;
  $('template-search-graph').innerHTML = templateSVG(t, { freq, overlay: f?.ops, selected: ui.selectedPaths, interactive: true });
  const fi = f && S.space.sampled.indexOf(f);
  $('focused-detail').innerHTML = f ? `Focused: ${pathChips(f.ops)} · validation ${pct(S.space.scores[fi])}${S.space.inPopulation[fi] ? ' · in population' : ''} <button class="ghost" id="btn-unfocus">clear</button>` : 'No focused candidate.';
  $('btn-unfocus')?.addEventListener('click', () => { ui.focusedKey = null; renderAll(); });
  $('btn-prune').disabled = $('btn-keep').disabled = !ui.selectedPaths.size;
  $('template-history').innerHTML = S.templates.map((x) => `<li>v${x.version} — ${esc(x.source)} · ${x.layers.length} layers · ${x.layers.reduce((a, l) => a + l.ops.filter((o) => o.enabled).length, 0)} enabled ops</li>`).join('');
}
$('template-search-graph').addEventListener('click', (e) => {
  const g = e.target.closest('[data-layer]'); if (!g) return;
  const k = `${g.dataset.layer}:${g.dataset.op}`;
  ui.selectedPaths.has(k) ? ui.selectedPaths.delete(k) : ui.selectedPaths.add(k);
  renderSearchTemplate();
});
const selectedList = () => [...ui.selectedPaths].map((k) => { const [layer, op] = k.split(':'); return { layer: +layer, op }; });
$('btn-prune').onclick = async () => { await act('/api/template/prune', { selectedPaths: selectedList(), mode: 'prune' }).catch(() => {}); ui.selectedPaths.clear(); renderAll(); };
$('btn-keep').onclick = async () => { await act('/api/template/prune', { selectedPaths: selectedList(), mode: 'keep' }).catch(() => {}); ui.selectedPaths.clear(); renderAll(); };
$('btn-clear-sel').onclick = () => { ui.selectedPaths.clear(); renderSearchTemplate(); };

// Process 3/4 — search_view_1 composed from search_positions_1 + validation scores; brushing → search_region_1
const VW = 520, VH = 440, VP = 14;
const vx = (p) => VP + p[0] * (VW - 2 * VP), vy = (p) => VP + p[1] * (VH - 2 * VP);
function composeSearchView() {
  const sp = S.space;
  if (!sp) { $('space-view').innerHTML = `<p class="hint" style="padding:40px;text-align:center">Project the architecture space to see sampled paths laid out by similarity.</p>`; $('space-legend').innerHTML = ''; return; }
  if (ui.brushing) return;
  if (!changed('space', [sp, ui.focusedKey])) return;
  const scored = sp.scores.filter((v) => v != null);
  const lo = Math.min(...scored), hi = Math.max(...scored);
  const norm = (v) => (hi > lo ? (v - lo) / (hi - lo) : 1);
  const region = new Set(sp.regionCandidates);
  const order = sp.sampled.map((_, i) => i).sort((a, b) => (sp.scores[a] != null) - (sp.scores[b] != null));
  let s = `<svg viewBox="0 0 ${VW} ${VH}" id="space-svg">`;
  if (sp.region) {
    const r = sp.region;
    s += `<rect x="${vx([Math.min(r.x0, r.x1), 0])}" y="${vy([0, Math.min(r.y0, r.y1)])}" width="${Math.abs(r.x1 - r.x0) * (VW - 2 * VP)}" height="${Math.abs(r.y1 - r.y0) * (VH - 2 * VP)}" fill="rgba(37,125,224,.06)" stroke="#257de0" stroke-dasharray="4 3"/>`;
  }
  for (const i of order) {
    const p = sp.positions[i], v = sp.scores[i];
    const inReg = region.has(i);
    if (v == null) s += `<circle cx="${vx(p)}" cy="${vy(p)}" r="${inReg ? 3.5 : 2.8}" fill="${inReg ? '#8a8a85' : '#cfcfca'}"/>`;
    else s += `<circle cx="${vx(p)}" cy="${vy(p)}" r="${sp.inPopulation[i] ? 6 : 4.5}" fill="${seqColor(0.15 + 0.85 * norm(v))}" stroke="${sp.inPopulation[i] ? '#191919' : '#fff'}" stroke-width="${sp.inPopulation[i] ? 1.3 : 1.5}"/>`;
  }
  const f = sp.sampled.findIndex((a) => a.key === ui.focusedKey);
  if (f >= 0) s += `<circle cx="${vx(sp.positions[f])}" cy="${vy(sp.positions[f])}" r="10" fill="none" stroke="#f47230" stroke-width="2.5"/>`;
  s += `<rect id="brush" x="0" y="0" width="0" height="0" fill="rgba(25,25,25,.05)" stroke="#191919" stroke-dasharray="3 3" visibility="hidden"/></svg>`;
  $('space-view').innerHTML = s;
  $('space-legend').innerHTML = scored.length
    ? `<span>validation accuracy</span><span>${pct(lo)}</span><span class="ramp"></span><span>${pct(hi)}</span><span>● ring = current population</span><span style="color:#999">● grey = not evaluated</span>`
    : `<span>No evaluated paths yet: start the search to colour points by validation accuracy.</span>`;
  $('space-label').textContent = `${sp.sampled.length} paths · template v${sp.templateVersion}${sp.generation != null ? ` · population of generation ${sp.generation}` : ''}`;
  bindSpaceInteractions();
}
function bindSpaceInteractions() {
  const svg = $('space-svg'), brush = $('brush');
  const toSvg = (e) => { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); };
  const nearest = (q, maxD) => {
    let best = -1, bd = maxD;
    S.space.positions.forEach((p, i) => { const d = Math.hypot(vx(p) - q.x, vy(p) - q.y); if (d < bd) { bd = d; best = i; } });
    return best;
  };
  let start = null;
  svg.addEventListener('pointerdown', (e) => { start = toSvg(e); ui.brushing = true; svg.setPointerCapture(e.pointerId); });
  svg.addEventListener('pointermove', (e) => {
    const q = toSvg(e);
    if (start) {
      brush.setAttribute('visibility', 'visible');
      brush.setAttribute('x', Math.min(start.x, q.x)); brush.setAttribute('y', Math.min(start.y, q.y));
      brush.setAttribute('width', Math.abs(q.x - start.x)); brush.setAttribute('height', Math.abs(q.y - start.y));
      hideTip(); return;
    }
    const i = nearest(q, 9);
    if (i < 0) return hideTip();
    const a = S.space.sampled[i], v = S.space.scores[i];
    showTip(`<b>path ${a.key}</b><br>${a.ops.map((o) => OP_LABEL[o]).join(' → ')}<br>validation ${pct(v)}${S.space.inPopulation[i] ? '<br>in current population' : ''}`, e.clientX, e.clientY);
  });
  svg.addEventListener('pointerleave', hideTip);
  svg.addEventListener('pointerup', async (e) => {
    if (!start) return;
    const q = toSvg(e), st = start; start = null; ui.brushing = false;
    brush.setAttribute('visibility', 'hidden');
    if (Math.hypot(q.x - st.x, q.y - st.y) < 5) {         // click → [human select] focused_candidate_1
      const i = nearest(q, 12);
      ui.focusedKey = i >= 0 ? S.space.sampled[i].key : null;
      renderAll();
      return;
    }
    const inv = (x, y) => [(x - VP) / (VW - 2 * VP), (y - VP) / (VH - 2 * VP)];
    const [x0, y0] = inv(st.x, st.y), [x1, y1] = inv(q.x, q.y);  // drag → [human select] search_region_1
    await act('/api/space/region', { region: { x0, x1, y0, y1 }, n: 8 }).catch(() => {});
  });
}
$('btn-space').onclick = () => act('/api/space', { n: +$('space-n').value }).catch(() => {});

// Process 4 — focused_candidates_1*
function renderCandidates() {
  const sp = S.space;
  const fc = sp?.focusedCandidates ?? [];
  if (!changed('cands', [fc, sp?.regionCandidates?.length, S.template?.version])) return;
  $('region-label').textContent = sp?.region ? `${sp.regionCandidates.length} paths in region → ${fc.length} new candidates` : '';
  $('focused-candidates').innerHTML = !sp?.region ? '<p class="hint">Drag a rectangle on the architecture space view.</p>' :
    !fc.length ? '<p class="hint">The region contains no paths.</p>' :
    fc.map((a) => `<div class="card">${templateSVG(S.template, { overlay: a.ops, compact: true })}<p style="margin-top:4px">${pathChips(a.ops)}</p></div>`).join('') +
    `<p class="hint" style="flex-basis:100%">These candidate masks seed the initial population the next time you press “Start search”.</p>`;
}
$('btn-clear-region').onclick = () => act('/api/space/region/clear').catch(() => {});

// Process 2 — population_1*, validation_scores_1*, path_fitness_1*
function renderSearch() {
  const sr = S.search;
  const running = sr?.status === 'running', paused = sr?.status === 'paused';
  $('btn-start').disabled = !S.weightsReady || running || S.training.status === 'running';
  $('btn-start').textContent = sr ? 'Restart search' : 'Start search';
  $('btn-pause').disabled = !running;
  $('btn-resume').disabled = !paused;
  $('btn-step').disabled = !paused;
  $('btn-stop').disabled = !sr || sr.status === 'stopped';
  $('search-label').textContent = !S.weightsReady ? 'Train the supernet first.' : !sr ? (S.candidateMasks2 ? `Ready. ${S.candidateMasks2.length} region candidates will seed the population.` : 'Ready.') :
    `${sr.status} · generation ${sr.generation} · best validation ${pct(Math.max(...sr.population.map((p) => p.score)))}${sr.seeded ? ` · seeded with ${sr.seeded} region candidates` : ''}${sr.note ? ' · ' + sr.note : ''}`;
  if (!sr) { $('fitness-chart').innerHTML = ''; $('population-table').innerHTML = ''; return; }
  if (changed('hist', sr.history.length + ':' + sr.generation)) {
    lineChart($('fitness-chart'), [
      { name: 'best path fitness', values: sr.history.map((h) => h.bestFitness), color: '#257de0' },
      { name: 'mean path fitness', values: sr.history.map((h) => h.meanFitness), color: '#f47230' },
    ], { yLabel: 'path fitness = val. accuracy − λ·complexity', xLabel: 'generation', height: 170 });
  }
  if (changed('pop', [sr.population, sr.generation])) {
    const rows = sr.population.map((p, i) => ({ ...p, i })).sort((a, b) => b.fitness - a.fitness);
    $('population-table').innerHTML = `<tr><th>#</th><th>path</th><th class="num">val. acc.</th><th class="num">fitness</th><th class="num">complexity</th></tr>` +
      rows.map((p, r) => `<tr><td>${r + 1}${r < sr.config.elite ? ' <span class="chip">elite</span>' : ''}</td><td>${pathChips(p.ops)}</td><td class="num">${pct(p.score)}</td><td class="num">${p.fitness.toFixed(3)}</td><td class="num">${p.complexity.toFixed(2)}</td></tr>`).join('');
  }
}
const searchConfig = () => ({ populationSize: +$('cfg-pop').value, elite: +$('cfg-elite').value, mutationRate: +$('cfg-mut').value, lambda: +$('cfg-lambda').value });
$('btn-start').onclick = () => act('/api/search/start', { config: searchConfig() }).catch(() => {});
$('btn-pause').onclick = () => act('/api/search/pause').catch(() => {});
$('btn-resume').onclick = () => act('/api/search/resume').then(poll).catch(() => {});
$('btn-step').onclick = () => act('/api/search/step').catch(() => {});
// Process 6 — [human specify] search_stop_1
$('btn-stop').onclick = () => { if (confirm('Stop the search and train the best architecture from scratch?')) act('/api/search/stop').then(poll).catch(() => {}); };

function renderFinal() {
  const f = S.final;
  if (!changed('final', f)) return;
  if (!f) { $('final-detail').innerHTML = 'Stop the search to select and evaluate the best architecture.'; $('final-chart').innerHTML = ''; return; }
  $('final-detail').innerHTML = `
    ${templateSVG(S.template, { overlay: f.arch.ops, compact: true })}
    <div class="kv" style="margin-top:8px">
      <b>path</b><span>${pathChips(f.arch.ops)}</span>
      <b>selected at</b><span>generation ${f.generation} (best validation accuracy ${pct(f.validationScore)} with shared weights)</span>
      <b>status</b><span>${f.status === 'running' ? `training from scratch, epoch ${f.epoch}/${f.epochs}` : f.status}</span>
      ${f.status === 'done' ? `<b>parameters</b><span>${f.params.toLocaleString()}</span><b>test, shared weights</b><span>${pct(f.supernetTestAccuracy)}</span>` : ''}
    </div>
    ${f.status === 'done' ? `<p style="margin:8px 0 0">final test accuracy (trained from scratch)</p><div class="big">${pct(f.testAccuracy)}</div>` : ''}`;
  if (f.loss.length) lineChart($('final-chart'), [{ name: 'standalone training loss', values: f.loss, color: '#257de0' }], { yLabel: 'standalone training loss', xLabel: 'epoch', height: 150 });
}

// ---------- shell ----------
function setTab(tab) {
  ui.tab = tab;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $('setup').classList.toggle('hidden', tab !== 'setup');
  $('search').classList.toggle('hidden', tab !== 'search');
  ui.sig = {}; render();
}
document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => !b.disabled && setTab(b.dataset.tab)));

function renderStatus() {
  const d = S.datasets.find((x) => x.id === S.dataset);
  $('tab-search').disabled = !S.weightsReady && !S.search;
  $('status').textContent = [d ? d.name : 'no dataset', S.template ? `template v${S.template.version}` : null,
    S.training.status === 'running' ? 'training…' : S.weightsReady ? 'supernet trained' : null,
    S.search ? `search ${S.search.status} (gen ${S.search.generation})` : null,
    S.final?.status === 'done' ? `final ${pct(S.final.testAccuracy)}` : null].filter(Boolean).join(' · ');
}
function renderAll() { ui.sig.stemplate = null; ui.sig.space = null; render(); }
function render() {
  if (!S) return;
  renderStatus();
  if (ui.tab === 'setup') { renderDatasets(); renderTemplateEditor(); renderTraining(); }
  else { renderSearchTemplate(); composeSearchView(); renderSearch(); renderCandidates(); renderFinal(); }
  if (ui.tab === 'search' && !S.weightsReady && !S.search) setTab('setup');
}
poll();
