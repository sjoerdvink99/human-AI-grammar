// Frontend for the System X concept workbench. Identifiers in comments refer to design.json.
import { normalizeMatrix } from './shared/matrix.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ui = {
  state: null,
  norm: 'count',              // r18
  selectedConcept: null,      // r21
  selectedSlice: null,        // r26
  mergeSelection: new Set(),  // r40
  suggestions: [],            // r41 / r43*
  pollTimer: null,
  lastJobRunning: false,
};

async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
function toast(msg) { alert(msg); }

// ---------- state sync ----------
async function refresh() {
  const s = await api('GET', '/api/state');
  const wasRunning = ui.lastJobRunning;
  ui.state = s;
  ui.lastJobRunning = s.job.running;
  render();
  if (s.job.running) schedulePoll();
  else if (wasRunning) refreshDetail(); // job finished: re-extract the open detail panel
}
function setState(s) { ui.state = s; ui.lastJobRunning = s.job.running; render(); if (s.job.running) schedulePoll(); }
function schedulePoll() {
  clearTimeout(ui.pollTimer);
  ui.pollTimer = setTimeout(refresh, 1200);
}

// ---------- rendering ----------
function render() {
  const s = ui.state;
  renderJob(s.job);
  renderDataset(s);
  renderConfig(s);
  renderSliceForm(s);
  renderMatrix();
  renderRounds(s);
  const busy = s.job.running;
  $('#runBtn').disabled = busy || !s.dataset.rows.length;
  document.querySelectorAll('#newConceptForm button, #detail .needs-idle').forEach((b) => { b.disabled = busy; });
  $('#mergeBtn').disabled = busy || ui.mergeSelection.size < 2;
}

function renderJob(job) {
  const el = $('#job');
  el.className = 'job ' + (job.running ? 'running' : job.error ? 'error' : 'idle');
  el.textContent = job.running ? `${job.stage} — ${job.detail}` : job.error ? `${job.stage}: ${job.error}` : job.stage;
}

function renderDataset(s) {
  const { columns, rows } = s.dataset;
  $('#datasetInfo').textContent = `${rows.length} rows · columns: ${columns.join(', ')}`;
  const head = columns.map((c) => `<th>${esc(c)}</th>`).join('');
  const body = rows.slice(0, 100).map((r) => `<tr>${columns.map((c) => `<td>${esc(r[c])}</td>`).join('')}</tr>`).join('');
  $('#datasetPreview').innerHTML = `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function renderConfig(s) {
  const f = $('#configForm');
  if (f.contains(document.activeElement)) return; // don't clobber while typing
  f.textColumn.innerHTML = s.dataset.columns.map((c) => `<option ${c === s.config.textColumn ? 'selected' : ''}>${esc(c)}</option>`).join('');
  for (const k of ['seed', 'batchSize', 'maxConceptsPerRound', 'rounds']) f[k].value = s.config[k];
  $('#threshold').value = s.config.threshold;
  $('#thresholdOut').textContent = s.config.threshold;
}

function renderSliceForm(s) {
  const f = $('#sliceForm');
  if (f.contains(document.activeElement)) return;
  const cols = s.dataset.columns.filter((c) => c !== s.config.textColumn && c !== s.config.idColumn);
  const opts = (sel) => ['<option value="">—</option>', ...cols.map((c) => `<option ${c === sel ? 'selected' : ''}>${esc(c)}</option>`)].join('');
  f.groupBy.innerHTML = opts(s.sliceSpec.groupBy);
  f.filterColumn.innerHTML = opts(s.sliceSpec.filterColumn);
  f.filterValue.value = s.sliceSpec.filterValue || '';
  document.querySelectorAll('#normToggle button').forEach((b) => b.classList.toggle('active', b.dataset.mode === ui.norm));
}

function scoreColor(v) {
  if (v === null || v === undefined) return '#ccc';
  const t = Number(v);
  return `hsl(215, ${30 + t * 50}%, ${85 - t * 40}%)`;
}

/** P3 tool_3 translate / P4 tool_3 modify / P5 tool_3 translate: r15|r19 -> r16|r20 */
function renderMatrix() {
  const svg = $('#matrix');
  const m = normalizeMatrix(ui.state.matrix, ui.norm); // P5 tool_3 modify (r15 + r18 -> r19)
  if (!m.concepts.length) {
    svg.setAttribute('width', 400); svg.setAttribute('height', 40);
    svg.innerHTML = `<text x="8" y="24" fill="#888">No concepts yet. Run concept induction or add a concept.</text>`;
    return;
  }
  const labelW = 250, colW = 92, rowH = 30, headH = 46;
  const W = labelW + colW * m.slices.length + 10, H = headH + rowH * m.concepts.length + 6;
  svg.setAttribute('width', W); svg.setAttribute('height', H);
  let out = '';
  m.slices.forEach((s, j) => {
    const x = labelW + j * colW + colW / 2;
    const sel = ui.selectedSlice === s.id ? 'selected' : '';
    out += `<text class="clickable ${sel}" data-slice="${esc(s.id)}" x="${x}" y="18" text-anchor="middle">${esc(s.name.length > 13 ? s.name.slice(0, 12) + '…' : s.name)}<title>${esc(s.name)}</title></text>`;
    out += `<text x="${x}" y="34" text-anchor="middle" fill="#888" style="font-size:10px">n=${s.size}</text>`;
  });
  m.concepts.forEach((c, i) => {
    const y = headH + i * rowH;
    const checked = ui.mergeSelection.has(c.id);
    out += `<foreignObject x="2" y="${y + 6}" width="18" height="18"><input xmlns="http://www.w3.org/1999/xhtml" type="checkbox" data-merge="${esc(c.id)}" ${checked ? 'checked' : ''}/></foreignObject>`;
    const sel = ui.selectedConcept === c.id ? 'selected' : '';
    const name = c.name.length > 32 ? c.name.slice(0, 31) + '…' : c.name;
    out += `<text class="clickable ${sel}" data-concept="${esc(c.id)}" x="24" y="${y + 19}">${esc(name)}<title>${esc(c.name)}</title></text>`;
    m.cells[i].forEach((cell, j) => {
      const x = labelW + j * colW;
      const r = 3 + Math.sqrt(cell.value) * 10;
      out += `<g class="cell clickable" data-concept="${esc(c.id)}" data-cellslice="${esc(cell.sliceId)}">
        <rect x="${x + 2}" y="${y + 2}" width="${colW - 4}" height="${rowH - 4}" rx="4" fill="${i % 2 ? '#fafafa' : '#f4f6fa'}" stroke="transparent"/>
        <circle cx="${x + 24}" cy="${y + rowH / 2}" r="${r}" fill="${scoreColor(cell.value)}" stroke="#2f6fdb" stroke-opacity="${cell.count ? 0.6 : 0.15}"/>
        <text x="${x + 42}" y="${y + 19}">${esc(cell.display)}</text>
        <title>${esc(c.name)} · ${esc(cell.sliceId)}: ${cell.count}/${cell.size}</title></g>`;
    });
  });
  svg.innerHTML = out;
}

function renderRounds(s) {
  $('#rounds').innerHTML = s.rounds.length
    ? s.rounds.map((r) => `<div>Round ${r.round}: ${r.batchSize} docs → ${r.bullets} bullets → ${r.clusters} clusters → <b>${r.newConcepts}</b> new concepts; ${r.uncovered} docs uncovered</div>`).join('')
    : '<span class="muted">No induction rounds yet.</span>';
  $('#log').textContent = s.log.map((l) => `${l.t.slice(11, 19)} ${l.msg}`).join('\n');
  $('#history').innerHTML = [...s.conceptsHistory, { version: s.conceptsVersion, reason: '(current)', names: s.concepts.map((c) => c.name) }]
    .filter((h) => h.version > 0)
    .map((h) => `<div><b>v${h.version}</b> ${esc(h.reason || '')}: ${h.names.map(esc).join(', ')}</div>`).join('') || '<span class="muted">none</span>';
}

// ---------- detail panels ----------
function highlight(text, quote) {
  if (!quote) return esc(text);
  const i = text.toLowerCase().indexOf(quote.toLowerCase());
  if (i < 0) return esc(text);
  return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + quote.length)) + '</mark>' + esc(text.slice(i + quote.length));
}
const scoreBadge = (v) => `<span class="score" style="background:${v === null ? '#bbb' : v >= ui.state.config.threshold ? '#1f8a4c' : v >= 0.5 ? '#b5860b' : '#999'}">${v === null ? '–' : v}</span>`;

function docHtml(d) {
  return `<div class="doc">
    <div class="meta">${scoreBadge(d.score)} <span>#${esc(d.id)}</span></div>
    <div>${highlight(d.text, d.highlight)}</div>
    ${d.rationale ? `<div class="rationale">${esc(d.rationale)}</div>` : ''}
    ${d.quotes?.length ? `<div class="quotes">${d.quotes.map((q) => `<span title="extracted quote (r5)">“${esc(q)}”</span>`).join('')}</div>` : ''}
  </div>`;
}

/** P6: human select r21 -> tool_3 extract (r22, r23, r24) -> tool_3 compose (r25) */
async function showConcept(id, sliceId) {
  ui.selectedConcept = id; ui.selectedSlice = null;
  renderMatrix();
  const detail = await api('GET', `/api/concepts/${encodeURIComponent(id)}/detail`);
  let { matches, nonMatches } = detail;
  let sliceNote = '';
  if (sliceId && sliceId !== 'all') {
    const ids = new Set((await api('GET', `/api/slices/${encodeURIComponent(sliceId)}/detail`)).rows.map((r) => r.id));
    matches = matches.filter((d) => ids.has(d.id)); nonMatches = nonMatches.filter((d) => ids.has(d.id));
    sliceNote = ` <span class="tag">slice: ${esc(sliceId)}</span>`;
  }
  const c = detail.concept;
  $('#detail').className = '';
  $('#detail').innerHTML = `
    <h3>${esc(c.name)}${sliceNote}</h3>
    <div class="muted small">${esc(c.origin || '')} · ${matches.length} matches</div>
    <p>${esc(c.prompt)}</p>
    ${c.examples?.length ? `<details><summary class="small">Induced from</summary><ul class="small">${c.examples.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></details>` : ''}
    <div class="row">
      <button id="editBtn" class="needs-idle">Edit concept</button>
      <button id="splitBtn" class="needs-idle">Suggest split</button>
    </div>
    <form id="editForm" hidden>
      <span class="tag">P9 · r35</span>
      <label>Name<input name="name" value="${esc(c.name)}" maxlength="80" required /></label>
      <label>Criterion prompt<textarea name="prompt" rows="3" required>${esc(c.prompt)}</textarea></label>
      <div class="row"><button type="submit" class="primary needs-idle">Save &amp; re-score</button><button type="button" id="cancelEdit">Cancel</button></div>
    </form>
    <div id="splitOut"></div>
    <h2 style="margin-top:14px">Matches <span class="tag">r23</span></h2>
    ${matches.map(docHtml).join('') || '<p class="muted">No matching documents at this threshold.</p>'}
    <details><summary><h2 style="display:inline">Non-matches (${nonMatches.length}) <span class="tag">r24</span></h2></summary>
      ${nonMatches.map(docHtml).join('')}
    </details>`;
  const busy = ui.state.job.running;
  document.querySelectorAll('#detail .needs-idle').forEach((b) => { b.disabled = busy; });
  $('#editBtn').onclick = () => { $('#editForm').hidden = false; };
  $('#cancelEdit').onclick = () => { $('#editForm').hidden = true; };
  // P9 human modify r35_1 -> r35_2, then model_1 evaluate (server)
  $('#editForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try { setState(await api('PUT', `/api/concepts/${encodeURIComponent(id)}`, { name: f.name.value, prompt: f.prompt.value })); }
    catch (err) { toast(err.message); }
  };
  // P11 human select r42 -> model_4 decompose~ -> r43*
  $('#splitBtn').onclick = async () => {
    const out = $('#splitOut');
    out.innerHTML = '<p class="muted">Asking the model for sub-concepts…</p>';
    try {
      const subs = await api('POST', `/api/concepts/${encodeURIComponent(id)}/split`);
      out.innerHTML = '<h2 style="margin-top:10px">Split suggestions <span class="tag">r43</span></h2>' + subs.map((s, k) => suggestionHtml(s, `split${k}`)).join('')
        + `<div class="row"><button id="resplit">Regenerate</button></div>`;
      subs.forEach((s, k) => bindSuggestion(s, `split${k}`));
      $('#resplit').onclick = () => $('#splitBtn').click();
    } catch (err) { out.innerHTML = `<p class="error-text">${esc(err.message)}</p>`; }
  };
}

/** P7: human select r26 -> tool_3 extract (r27, r28) -> tool_3 compose (r29) */
async function showSlice(id) {
  ui.selectedSlice = id; ui.selectedConcept = null;
  renderMatrix();
  const d = await api('GET', `/api/slices/${encodeURIComponent(id)}/detail`);
  const legend = d.concepts.map((c, k) => `<span title="${esc(c.name)}">${k + 1}. ${esc(c.name)}</span>`).join(' · ');
  $('#detail').className = '';
  $('#detail').innerHTML = `
    <h3>Slice: ${esc(d.slice.name)}</h3>
    <div class="muted small">${d.slice.size} documents. Squares show the score for each concept, in order: ${legend || 'none'}</div>
    ${d.rows.map((r) => `<div class="doc">
      <div class="meta"><span>#${esc(r.id)}</span><span class="dots">${r.scores.map((v, k) => `<i title="${esc(d.concepts[k].name)}: ${v ?? '–'}" style="background:${scoreColor(v)};outline:${v !== null && v >= ui.state.config.threshold ? '1px solid #2f6fdb' : 'none'}"></i>`).join('')}</span></div>
      <div>${esc(r.text)}</div></div>`).join('')}`;
}

function refreshDetail() {
  if (ui.selectedConcept && ui.state.concepts.some((c) => c.id === ui.selectedConcept)) showConcept(ui.selectedConcept);
  else if (ui.selectedSlice && ui.state.slices.some((s) => s.id === ui.selectedSlice)) showSlice(ui.selectedSlice);
}

// ---------- suggestions (P10 r41, P11 r43) ----------
function suggestionHtml(s, key) {
  return `<div class="suggestion" id="sg-${key}"><b>${esc(s.name)}</b><div class="small">${esc(s.prompt)}</div>
    <div class="row"><button data-use="${key}">Use in “New concept”</button><button data-dismiss="${key}">Dismiss</button></div></div>`;
}
function bindSuggestion(s, key) {
  document.querySelector(`[data-use="${key}"]`).onclick = () => {
    const f = $('#newConceptForm');
    f.name.value = s.name; f.prompt.value = s.prompt;
    f.scrollIntoView({ behavior: 'smooth' }); f.name.focus();
  };
  document.querySelector(`[data-dismiss="${key}"]`).onclick = () => document.getElementById(`sg-${key}`).remove();
}

// ---------- events ----------
$('#loadSample').onclick = async () => { try { setState(await api('POST', '/api/dataset', { sample: true })); reset(); } catch (e) { toast(e.message); } };
$('#csvFile').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try { setState(await api('POST', '/api/dataset', { csv: await file.text() })); reset(); } catch (err) { toast(err.message); }
  e.target.value = '';
};
function reset() {
  ui.selectedConcept = ui.selectedSlice = null; ui.mergeSelection.clear();
  $('#detail').className = 'muted'; $('#detail').textContent = 'Select a concept or a slice in the matrix.';
  $('#suggestions').innerHTML = '';
}

// P1 human specify r2, then tool_1 select + P2 (server)
$('#configForm').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target;
  const cfg = { seed: f.seed.value, textColumn: f.textColumn.value, batchSize: +f.batchSize.value, maxConceptsPerRound: +f.maxConceptsPerRound.value, rounds: +f.rounds.value };
  try {
    await api('POST', '/api/config', cfg);
    f.querySelector('button').focus();
    setState(await api('POST', '/api/run'));
  } catch (err) { toast(err.message); }
};

// P12 human modify r2 (threshold) -> tool_1 assign r13_2
$('#threshold').oninput = (e) => { $('#thresholdOut').textContent = e.target.value; };
$('#threshold').onchange = async (e) => {
  try { setState(await api('POST', '/api/threshold', { threshold: +e.target.value })); refreshDetail(); } catch (err) { toast(err.message); }
};

// P4 human specify r17 -> tool_3 select/compose/modify
$('#sliceForm').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    setState(await api('POST', '/api/slices', { groupBy: f.groupBy.value, filterColumn: f.filterColumn.value, filterValue: f.filterValue.value }));
    f.querySelector('button').focus();
  } catch (err) { toast(err.message); }
};

// P5 human specify r18 -> tool_3 modify/translate
document.querySelectorAll('#normToggle button').forEach((b) => {
  b.onclick = () => { ui.norm = b.dataset.mode; renderSliceForm(ui.state); renderMatrix(); };
});

// Matrix clicks: P6 (concept / cell), P7 (slice header), P10 selection (checkbox)
$('#matrix').addEventListener('click', (e) => {
  const merge = e.target.closest('[data-merge]');
  if (merge) {
    const id = merge.dataset.merge;
    if (merge.checked) ui.mergeSelection.add(id); else ui.mergeSelection.delete(id);
    $('#mergeBtn').disabled = ui.state.job.running || ui.mergeSelection.size < 2;
    return;
  }
  const cell = e.target.closest('[data-cellslice]');
  if (cell) return showConcept(cell.dataset.concept, cell.dataset.cellslice).catch((err) => toast(err.message));
  const concept = e.target.closest('[data-concept]');
  if (concept) return showConcept(concept.dataset.concept).catch((err) => toast(err.message));
  const slice = e.target.closest('[data-slice]');
  if (slice) showSlice(slice.dataset.slice).catch((err) => toast(err.message));
});

// P10 human select r40 -> model_4 compose~ -> r41
$('#mergeBtn').onclick = async () => {
  const out = $('#suggestions');
  out.innerHTML = '<p class="muted">Asking the model to merge the selected concepts…</p>';
  try {
    const s = await api('POST', '/api/concepts/merge', { ids: [...ui.mergeSelection] });
    out.innerHTML = '<h2 style="margin-top:10px">Merge suggestion <span class="tag">r41</span></h2>' + suggestionHtml(s, 'merge')
      + `<div class="row"><button id="remerge">Regenerate</button></div>`;
    bindSuggestion(s, 'merge');
    $('#remerge').onclick = () => $('#mergeBtn').click();
  } catch (err) { out.innerHTML = `<p class="error-text">${esc(err.message)}</p>`; }
};

// P8 human specify r30 -> model_1 evaluate (server) -> r4_3 + r34
$('#newConceptForm').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    setState(await api('POST', '/api/concepts', { name: f.name.value, prompt: f.prompt.value }));
    f.reset();
  } catch (err) { toast(err.message); }
};

refresh().catch((e) => toast(e.message));
