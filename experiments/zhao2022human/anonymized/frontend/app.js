// System X frontend. Identifiers in comments (r1…r35) refer to design.json.
const $ = (s) => document.querySelector(s);
const NS = 'http://www.w3.org/2000/svg';
const CLASS_COLORS = ['#2f5fd0', '#e08a1e', '#1f8a4c', '#a23bc2', '#c23b3b', '#3aa6b0', '#7a6a1e', '#555'];

let S = null;                 // server state
let colorMode = 'true';
let brushed = [];             // r11
let picked = new Set();       // r12
let activeRound = null;       // which version of r18/r19 is shown
let polling = null;

// ------------------------------------------------------------------ helpers
async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.body !== undefined || opts.method === 'POST' ? 'POST' : (opts.method || 'GET'),
    headers: opts.form ? undefined : { 'Content-Type': 'application/json' },
    body: opts.form || (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || res.statusText);
  return data;
}
function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.style.display = 'block';
  clearTimeout(t._h); t._h = setTimeout(() => (t.style.display = 'none'), 4000);
}
const safe = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };
const pct = (v) => (v == null ? '–' : `${Math.round(v * 100)}%`);
const el = (tag, attrs = {}, html) => { const e = document.createElement(tag); Object.assign(e, attrs); if (html != null) e.innerHTML = html; return e; };
const classColor = (c) => CLASS_COLORS[S.classes.indexOf(c) % CLASS_COLORS.length];
const scoreColor = (s) => `hsl(265, ${Math.round(20 + 60 * s)}%, ${Math.round(92 - 55 * s)}%)`;
const patchById = () => Object.fromEntries(S.patches.map((p) => [p.id, p]));
const imageById = () => Object.fromEntries(S.images.map((i) => [i.id, i]));
const conceptName = () => $('#conceptName').value.trim();
const concept = () => S.concepts[conceptName()];
function round() {
  const c = concept(); if (!c || !c.rounds.length) return null;
  return c.rounds[(activeRound ?? c.rounds.length) - 1] || c.rounds[c.rounds.length - 1];
}

function tile(p, { badge, cls, onclick, acts } = {}) {
  const t = el('div', { className: 'tile ' + (cls || '') });
  t.title = p.id + (p.image_id ? ` (from ${p.image_id})` : '');
  t.append(el('img', { src: `/files/patches/${p.file}`, loading: 'lazy' }));
  if (badge != null) t.append(el('div', { className: 'badge' }, badge));
  if (acts) { const a = el('div', { className: 'acts' }); acts.forEach((b) => a.append(b)); t.append(a); }
  if (onclick) t.onclick = onclick;
  return t;
}
function imgTile(img, badge, wrong) {
  const t = el('div', { className: 'tile' + (wrong ? ' wrong' : '') });
  t.title = `${img.id}: true ${img.true_label}, predicted ${img.pred_label || '–'}`;
  t.append(el('img', { src: `/files/images/${img.file}` }));
  if (badge != null) t.append(el('div', { className: 'badge' }, badge));
  return t;
}

// ------------------------------------------------------------------ load / job polling
async function refresh() {
  S = await api('/api/state');
  renderAll();
  if (S.job.status === 'running') startPolling();
}
function startPolling() {
  if (polling) return;
  polling = setInterval(async () => {
    const j = await api('/api/job');
    renderJob(j);
    if (j.status !== 'running') {
      clearInterval(polling); polling = null;
      if (j.status === 'error') toast(`${j.name} failed: ${j.error}`, true);
      else toast(`${j.name} finished`);
      activeRound = null;
      await refresh();
    }
  }, 1000);
}
function renderJob(j) {
  const busy = j.status === 'running';
  document.querySelectorAll('#btnProcess1,#btnTrain,#btnRetrain,#btnCompare,#btnGenerate,#btnUpload')
    .forEach((b) => (b.disabled = busy));
  if (!busy) { $('#job').innerHTML = j.status === 'error' ? `<span class="bad">last job failed</span>` : ''; return; }
  const frac = j.total ? j.done / j.total : 0;
  $('#job').innerHTML = `${j.stage || j.name} ${j.total ? `${j.done}/${j.total}` : ''}<span class="bar"><i style="width:${frac * 100}%"></i></span>`;
}

function renderAll() {
  renderJob(S.job);
  renderDataset();
  renderConfusion();
  renderMap();
  renderBrushed();
  renderConceptPanel();
  renderImpact();
  renderComparison();
}

// ------------------------------------------------------------------ P1: dataset + classifier
function renderDataset() {
  const n = S.images.length;
  const done = S.images.filter((i) => i.pred_label).length;
  $('#datasetInfo').textContent = `${n} images · classes: ${S.classes.join(', ')} · ` +
    (S.patches.length ? `${S.patches.length} patches embedded` : done ? 'classified' : 'not yet classified');
  const strip = $('#imageStrip'); strip.innerHTML = '';
  S.images.forEach((img) => strip.append(imgTile(img, img.pred_label ? img.pred_label.slice(0, 4) : null,
    img.pred_label && img.pred_label !== img.true_label)));
}

$('#btnGenerate').onclick = safe(async () => {
  if (!confirm('Replace the dataset and discard all analysis?')) return;
  S = await api('/api/dataset/generate', { body: { per_class: +$('#perClass').value } });
  brushed = []; picked.clear(); renderAll();
});
$('#btnUpload').onclick = safe(async () => {
  const files = [...$('#upFiles').files];
  const classes = $('#upClasses').value.split(',').map((s) => s.trim()).filter(Boolean);
  if (!files.length || !classes.length) throw new Error('Enter classes and choose files');
  const labels = files.map((f) => f.name.split(/[_\-.]/)[0].toLowerCase());
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  form.append('labels', JSON.stringify(labels)); form.append('classes', classes.join(','));
  S = await api('/api/dataset/upload', { form, method: 'POST' });
  brushed = []; picked.clear(); renderAll();
});
$('#btnProcess1').onclick = safe(async () => {
  if (S.patches.length && !confirm('Re-run the classifier and rebuild the map? Concepts will be cleared.')) return;
  renderJob(await api('/api/process1', { method: 'POST' })); startPolling();
});

// ------------------------------------------------------------------ P2: confusion matrix (r8 -> r9)
async function renderConfusion() {
  const box = $('#confusion');
  if (!S.images.some((i) => i.pred_label)) { box.innerHTML = '<p class="hint">Run the classifier first.</p>'; return; }
  const cm = await api('/api/confusion');
  const max = Math.max(1, ...cm.matrix.flat());
  let h = `<p>Accuracy <b>${pct(cm.accuracy)}</b> on ${cm.n} images</p><table class="cm"><tr><th>true \\ pred</th>${cm.classes.map((c) => `<th>${c}</th>`).join('')}</tr>`;
  cm.matrix.forEach((row, i) => {
    h += `<tr><th>${cm.classes[i]}</th>` + row.map((v, j) => {
      const a = v / max; const hue = i === j ? 145 : 0;
      return `<td style="background:hsla(${hue},55%,45%,${0.08 + a * 0.8});color:${a > 0.5 ? '#fff' : '#222'}">${v}</td>`;
    }).join('') + '</tr>';
  });
  box.innerHTML = h + '</table>';
}

// ------------------------------------------------------------------ P1 r7 / P4 r20: patch map
const W = 1000, H = 600, PAD = 24, TS = 26;
const toPx = (xy) => [PAD + xy[0] * (W - 2 * PAD - TS), PAD + xy[1] * (H - 2 * PAD - TS)];
const toNorm = (px, py) => [(px - PAD) / (W - 2 * PAD - TS), (py - PAD) / (H - 2 * PAD - TS)];

function patchColor(p) {
  const img = imageById()[p.image_id];
  if (colorMode === 'true') return classColor(img.true_label);
  if (colorMode === 'pred') return img.pred_label ? classColor(img.pred_label) : '#999';
  if (colorMode === 'correct') return img.pred_label === img.true_label ? '#1f8a4c' : '#c23b3b';
  const r = round(); return r ? scoreColor(r.scores[p.id] ?? 0) : '#ccc';
}

function renderMap() {
  const svg = $('#map'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = '';
  document.querySelectorAll('#colorMode button').forEach((b) => b.classList.toggle('active', b.dataset.mode === colorMode));
  if (!S.patches.length) {
    const t = document.createElementNS(NS, 'text'); t.setAttribute('x', W / 2); t.setAttribute('y', H / 2);
    t.setAttribute('text-anchor', 'middle'); t.setAttribute('fill', '#999');
    t.textContent = 'Run the classifier to build the patch map'; svg.append(t); renderLegend(); return;
  }
  const r = colorMode === 'score' ? round() : null;
  const ordered = r ? [...S.patches].sort((a, b) => (r.scores[a.id] ?? 0) - (r.scores[b.id] ?? 0)) : S.patches;
  const brushedIds = new Set(brushed.map((p) => p.id));
  const exampleLabels = Object.fromEntries((concept()?.examples || []).map((e) => [e.patch_id, e.label]));
  for (const p of ordered) {
    const [x, y] = toPx(p.xy);
    const g = document.createElementNS(NS, 'g');
    const rect = document.createElementNS(NS, 'rect');
    Object.entries({ x: x - 3, y: y - 3, width: TS + 6, height: TS + 6, rx: 3, fill: patchColor(p) }).forEach(([k, v]) => rect.setAttribute(k, v));
    if (brushedIds.has(p.id)) { rect.setAttribute('stroke', '#000'); rect.setAttribute('stroke-width', 2); }
    if (exampleLabels[p.id]) { rect.setAttribute('stroke', exampleLabels[p.id] === 'positive' ? '#1f8a4c' : '#c23b3b'); rect.setAttribute('stroke-width', 4); }
    const im = document.createElementNS(NS, 'image');
    Object.entries({ x, y, width: TS, height: TS, href: `/files/patches/${p.file}` }).forEach(([k, v]) => im.setAttribute(k, v));
    if (r) im.setAttribute('opacity', 0.5 + 0.5 * (r.scores[p.id] ?? 0));
    const title = document.createElementNS(NS, 'title');
    const img = imageById()[p.image_id];
    title.textContent = `${p.id} from ${p.image_id} · true ${img.true_label} · pred ${img.pred_label}` + (r ? ` · score ${(r.scores[p.id] ?? 0).toFixed(2)}` : '');
    g.append(rect, im, title); svg.append(g);
  }
  renderLegend();
}
function renderLegend() {
  const L = $('#legend');
  if (colorMode === 'true' || colorMode === 'pred') L.innerHTML = S.classes.map((c) => `<span><i style="background:${classColor(c)}"></i>${c}</span>`).join('');
  else if (colorMode === 'correct') L.innerHTML = '<span><i style="background:#1f8a4c"></i>correctly classified image</span><span><i style="background:#c23b3b"></i>misclassified image</span>';
  else {
    const r = round();
    L.innerHTML = r ? `<span>concept score:</span>${[0, .25, .5, .75, 1].map((s) => `<span><i style="background:${scoreColor(s)}"></i>${s}</span>`).join('')}<span>(${conceptName()} · round ${r.round})</span>`
      : '<span>Train a concept to colour by its score.</span>';
  }
}
document.querySelectorAll('#colorMode button').forEach((b) => (b.onclick = () => { colorMode = b.dataset.mode; renderMap(); }));

// r10 brush -> [tool_2 select] -> r11
(function brush() {
  const svg = $('#map'); let start = null, box = null;
  const pt = (e) => { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); };
  svg.addEventListener('mousedown', (e) => {
    if (!S?.patches.length) return;
    start = pt(e); box = document.createElementNS(NS, 'rect');
    box.setAttribute('fill', 'rgba(47,95,208,.12)'); box.setAttribute('stroke', '#2f5fd0'); box.setAttribute('stroke-dasharray', '4 3');
    svg.append(box);
  });
  svg.addEventListener('mousemove', (e) => {
    if (!start) return; const p = pt(e);
    box.setAttribute('x', Math.min(p.x, start.x)); box.setAttribute('y', Math.min(p.y, start.y));
    box.setAttribute('width', Math.abs(p.x - start.x)); box.setAttribute('height', Math.abs(p.y - start.y));
  });
  window.addEventListener('mouseup', safe(async (e) => {
    if (!start) return; const p = pt(e); const s = start; start = null;
    if (Math.abs(p.x - s.x) < 4 && Math.abs(p.y - s.y) < 4) { box.remove(); return; }
    const [x0, y0] = toNorm(s.x - TS / 2, s.y - TS / 2), [x1, y1] = toNorm(p.x - TS / 2, p.y - TS / 2);
    brushed = await api('/api/select_region', { body: { x0, y0, x1, y1 } });  // r10 -> r11
    picked = new Set(brushed.map((q) => q.id));
    renderMap(); renderBrushed();
  }));
})();

// ------------------------------------------------------------------ P3: pick, name, assign
function renderBrushed() {
  const g = $('#brushed'); g.innerHTML = '';
  const imgs = imageById();
  brushed.forEach((p) => g.append(tile(p, {
    cls: picked.has(p.id) ? 'picked' : '',
    badge: imgs[p.image_id].true_label.slice(0, 4),
    onclick: () => { picked.has(p.id) ? picked.delete(p.id) : picked.add(p.id); renderBrushed(); },
  })));
  $('#brushedInfo').textContent = brushed.length
    ? `${brushed.length} patches brushed · ${picked.size} picked (click to toggle)`
    : 'Brush the map to list patches here; click patches to pick them.';
}

async function assign(ids, label) {
  const name = conceptName();
  if (!name) throw new Error('Name the concept first');
  if (!ids.length) throw new Error('Pick at least one patch');
  const c = await api(`/api/concepts/${encodeURIComponent(name)}/examples`, { body: { patch_ids: ids, label, description: $('#conceptDesc').value } });
  S.concepts[name] = c;
  renderConceptPanel(); renderMap();
}
$('#btnPos').onclick = safe(() => assign([...picked], 'positive'));
$('#btnNeg').onclick = safe(() => assign([...picked], 'negative'));
$('#conceptName').addEventListener('input', () => { activeRound = null; renderConceptPanel(); renderMap(); renderImpact(); renderComparison(); });

function renderConceptPanel() {
  $('#conceptList').innerHTML = Object.keys(S.concepts).map((n) => `<option value="${n}">`).join('');
  const c = concept();
  if (c && document.activeElement !== $('#conceptDesc')) $('#conceptDesc').value = c.description || '';
  const ex = $('#examples'); ex.innerHTML = '';
  const pb = patchById();
  (c?.examples || []).forEach((e) => {
    const p = pb[e.patch_id]; if (!p) return;
    ex.append(tile(p, { cls: e.label, badge: e.label === 'positive' ? '+' : '−', onclick: safe(() => assign([e.patch_id], 'remove')) }));
  });
  const npos = (c?.examples || []).filter((e) => e.label === 'positive').length;
  $('#exCount').textContent = c ? `(${npos} positive, ${c.examples.length - npos} negative · click to remove)` : '';
  renderRounds();
}

// ------------------------------------------------------------------ P4: train, score, refine (loop)
const train = safe(async () => {
  const name = conceptName(); if (!concept()) throw new Error('Add examples for this concept first');
  renderJob(await api(`/api/concepts/${encodeURIComponent(name)}/train`, { method: 'POST' }));
  colorMode = 'score'; startPolling();
});
$('#btnTrain').onclick = train;
$('#btnRetrain').onclick = train;

function renderRounds() {
  const c = concept(); const box = $('#rounds'); box.innerHTML = '';
  $('#refine').hidden = !(c && c.rounds.length);
  if (!c || !c.rounds.length) return;
  const cur = round();
  [...c.rounds].reverse().forEach((r) => {
    const d = el('div', { className: 'round' + (r === cur ? ' active' : '') });
    const w = r.vector.weights;
    const top = S.attributes.map((a, i) => [a, w[i]]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 6);
    d.innerHTML = `<b>Round ${r.round}</b> · ${r.n_pos}+ / ${r.n_neg}− examples (${r.n_augmented} after augmentation)
      <div class="hint">${r.vector.summary || ''}</div>
      <div class="wbars">${top.map(([a, v]) => `<span>${a}</span><span class="wbar"><i style="left:${v < 0 ? 50 + (v / 3) * 50 : 50}%;width:${Math.abs(v) / 3 * 50}%;background:${v < 0 ? '#c23b3b' : '#1f8a4c'}"></i></span>`).join('')}</div>
      ${r.feedback ? `<div class="hint">Feedback: ${r.feedback}</div>` : ''}`;
    d.onclick = () => { activeRound = r.round; renderRounds(); renderMap(); renderFiltered(); };
    box.append(d);
  });
  $('#btnTrain').textContent = 'Train concept (new round)';
  if (document.activeElement !== $('#feedback')) $('#feedback').value = cur.feedback || '';
  renderFiltered();
}

// r21 score range -> [tool_2 select] -> r22
async function renderFiltered() {
  const c = concept(); const r = round(); if (!c || !r) return;
  $('#sMinV').textContent = $('#sMin').value; $('#sMaxV').textContent = $('#sMax').value;
  const sel = await api(`/api/concepts/${encodeURIComponent(c.name)}/select_by_score`,
    { body: { min: +$('#sMin').value, max: +$('#sMax').value, round: r.round } });
  const labels = Object.fromEntries(c.examples.map((e) => [e.patch_id, e.label]));
  const g = $('#filtered'); g.innerHTML = '';
  sel.forEach((p) => {
    const plus = el('button', { className: 'pos', title: 'positive' }, '+');
    const minus = el('button', { className: 'neg', title: 'negative' }, '−');
    plus.onclick = safe(async (e) => { e.stopPropagation(); await assign([p.id], 'positive'); });
    minus.onclick = safe(async (e) => { e.stopPropagation(); await assign([p.id], 'negative'); });
    g.append(tile(p, { cls: labels[p.id] || '', badge: p.score.toFixed(2), acts: [plus, minus] }));
  });
  if (!sel.length) g.innerHTML = '<p class="hint">No patches in this score range.</p>';
}
['#sMin', '#sMax'].forEach((s) => $(s).addEventListener('change', safe(renderFiltered)));
$('#btnFeedback').onclick = safe(async () => {
  const r = round();
  await api(`/api/concepts/${encodeURIComponent(conceptName())}/feedback`, { body: { text: $('#feedback').value, round: r.round } });
  r.feedback = $('#feedback').value; renderRounds(); toast('Feedback saved');
});

// ------------------------------------------------------------------ tabs
document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tab').forEach((t) => (t.hidden = t.id !== `tab-${b.dataset.tab}`));
}));

function barChart(groups, series) {
  // groups: [{label, values:[v|null...]}], series: [{name,color}]
  const w = 360, h = 160, pad = 26, gw = (w - pad) / groups.length, bw = (gw - 12) / series.length;
  let s = `<svg viewBox="0 0 ${w} ${h + 34}" width="100%" style="max-width:440px">`;
  [0, .5, 1].forEach((t) => { const y = h - t * (h - 10); s += `<line x1="${pad}" x2="${w}" y1="${y}" y2="${y}" stroke="#eee"/><text x="${pad - 4}" y="${y + 3}" font-size="9" text-anchor="end" fill="#888">${t * 100}%</text>`; });
  groups.forEach((g, i) => {
    g.values.forEach((v, j) => {
      const x = pad + i * gw + 6 + j * bw;
      if (v == null) { s += `<text x="${x + bw / 2}" y="${h - 3}" font-size="9" text-anchor="middle" fill="#aaa">n/a</text>`; return; }
      const bh = v * (h - 10);
      s += `<rect x="${x}" y="${h - bh}" width="${bw - 2}" height="${bh}" fill="${series[j].color}"><title>${series[j].name}: ${pct(v)}</title></rect>`;
    });
    s += `<text x="${pad + i * gw + gw / 2}" y="${h + 12}" font-size="10" text-anchor="middle">${g.label}</text>`;
  });
  s += `<g font-size="10">${series.map((x, j) => `<rect x="${pad + j * 130}" y="${h + 20}" width="10" height="10" fill="${x.color}"/><text x="${pad + j * 130 + 14}" y="${h + 29}">${x.name}</text>`).join('')}</g>`;
  return s + '</svg>';
}

// ------------------------------------------------------------------ P5: concept impact
$('#btnImpact').onclick = safe(async () => {
  const c = concept(); const r = round(); if (!c || !r) throw new Error('Train the concept first');
  c.impact = await api(`/api/concepts/${encodeURIComponent(c.name)}/impact`, { body: { threshold: +$('#threshold').value, round: r.round } });
  delete c.comparison;
  renderImpact(); renderComparison();
});
function renderImpact() {
  const c = concept(); const im = c?.impact;
  ['#impactTable', '#impactChart', '#impactImages'].forEach((s) => ($(s).innerHTML = ''));
  if (!im) { $('#impactInfo').textContent = c?.rounds?.length ? '' : 'Train a concept first.'; $('#impactNotes').value = ''; return; }
  $('#impactInfo').textContent = `${conceptName()} · round ${im.round} · threshold ${im.threshold} · ${im.patch_ids.length} patches in ${im.image_ids.length} images`;
  $('#impactTable').innerHTML = `<table><tr><th>class</th><th>images with concept</th><th>accuracy with</th><th>images without</th><th>accuracy without</th></tr>` +
    im.table.map((r) => `<tr><th>${r.class}</th><td>${r.n_with}</td><td>${pct(r.acc_with)}</td><td>${r.n_without}</td><td>${pct(r.acc_without)}</td></tr>`).join('') + '</table>';
  $('#impactChart').innerHTML = barChart(im.table.map((r) => ({ label: r.class, values: [r.acc_with, r.acc_without] })),
    [{ name: 'with concept', color: '#7b4bd0' }, { name: 'without concept', color: '#bbb' }]);
  const imgs = imageById();
  im.image_ids.map((id) => imgs[id]).sort((a, b) => im.image_scores[b.id] - im.image_scores[a.id]).forEach((img) =>
    $('#impactImages').append(imgTile(img, `${img.pred_label?.slice(0, 4)} ${im.image_scores[img.id].toFixed(2)}`, img.pred_label !== img.true_label)));
  if (document.activeElement !== $('#impactNotes')) $('#impactNotes').value = im.notes || '';
}
$('#btnImpactNotes').onclick = safe(async () => {
  await api(`/api/concepts/${encodeURIComponent(conceptName())}/impact_notes`, { body: { text: $('#impactNotes').value } });
  concept().impact.notes = $('#impactNotes').value; toast('Insights saved');
});

// ------------------------------------------------------------------ P6: second-model comparison
$('#btnCompare').onclick = safe(async () => {
  const c = concept(); if (!c?.impact) throw new Error('Run the impact analysis first');
  renderJob(await api(`/api/concepts/${encodeURIComponent(c.name)}/compare`, { body: { model: $('#m3model').value, guidance: $('#m3guidance').value } }));
  startPolling();
});
function renderComparison() {
  const cmp = concept()?.comparison;
  ['#cmpTable', '#cmpSummary', '#cmpChart'].forEach((s) => ($(s).innerHTML = ''));
  if (!cmp) { $('#cmpNotes').value = ''; return; }
  const mark = (ok) => (ok ? '<span class="ok">✓</span>' : '<span class="bad">✗</span>');
  $('#cmpTable').innerHTML = `<div style="max-height:260px;overflow:auto"><table><tr><th>image</th><th>true</th><th>model_1</th><th>model_3 (${cmp.config.model})</th></tr>` +
    cmp.rows.map((r) => `<tr><td><img src="/files/images/${r.file}" width="36" height="36"></td><td>${r.true}</td><td>${r.model_1} ${mark(r.model_1_correct)}</td><td>${r.model_3} ${mark(r.model_3_correct)}</td></tr>`).join('') + '</table></div>';
  $('#cmpSummary').innerHTML = `<table><tr><th>class</th><th>n</th><th>model_1</th><th>model_3</th></tr>` +
    cmp.summary.map((r) => `<tr><th>${r.class}</th><td>${r.n}</td><td>${pct(r.model_1_acc)}</td><td>${pct(r.model_3_acc)}</td></tr>`).join('') + '</table>' +
    (cmp.config.guidance ? `<p class="hint">Guidance: ${cmp.config.guidance}</p>` : '');
  $('#cmpChart').innerHTML = barChart(cmp.summary.map((r) => ({ label: r.class, values: [r.model_1_acc, r.model_3_acc] })),
    [{ name: 'model_1 (audited)', color: '#2f5fd0' }, { name: `model_3 (${cmp.config.model})`, color: '#e08a1e' }]);
  if (document.activeElement !== $('#cmpNotes')) $('#cmpNotes').value = cmp.notes || '';
}
$('#btnCmpNotes').onclick = safe(async () => {
  await api(`/api/concepts/${encodeURIComponent(conceptName())}/comparison_notes`, { body: { text: $('#cmpNotes').value } });
  concept().comparison.notes = $('#cmpNotes').value; toast('Conclusions saved');
});

refresh().catch((e) => toast(e.message, true));
