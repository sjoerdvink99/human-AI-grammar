// System X frontend. Names follow design.json identifiers; comments mark the process/step.
'use strict';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let S = null; // server state
const ui = {
  groupKind: 'none', groupMode: null, groups: null, groupInfo: '',  // P8-P10
  rankStrategy: 'original', ranked: null,                          // P11
  filter: '', selectedReviewId: null,
  selectedPattern: null,       // {id, list:'prediction'|'candidate'}
  preview: null,               // P5 live revised_matches (not yet saved)
  explore: null,               // P6 matching_items
  curatedSel: new Set(),       // P3 human select
  revising: false, pendingOps: [], reassignments: [],   // P7
  span: null,                  // P4 / P1 evidence span
  busy: false,
};

async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || res.statusText);
  return json;
}
function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), err ? 6000 : 2500);
}
function status(el, msg, kind = '') { el.textContent = msg; el.className = `status ${kind}`; }

async function refresh() {
  S = await api('GET', '/api/state');
  if (ui.rankStrategy !== 'original') await rank(true);
  render();
}

const codeById = () => Object.fromEntries(S.codebook.codes.map((c) => [c.id, c]));

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
function render() {
  renderCodebook();
  renderPatterns();
  renderReviews();
  renderPatternTab();
  renderCuratedTab();
  renderRunStatus();
}

function renderRunStatus() {
  const r = S.lastRun;
  if (ui.busy) return;
  if (!r) return status($('#run-status'), 'Pattern model not run yet');
  const t = new Date(r.at).toLocaleTimeString();
  if (r.warning) status($('#run-status'), `Ran ${t} — model_1 fell back to local training: ${r.warning}`, 'warn');
  else status($('#run-status'), `Ran ${t} (process ${r.process}, model_1 via ${r.provider})`);
}

function renderCodebook() {
  $('#codebook-version').textContent = `v${S.codebook.version}`;
  const ann = S.annotations.items, preds = S.codePredictions;
  const cb = codeById();
  $('#codebook').innerHTML = S.codebook.codes.map((c) => {
    const n = ann.filter((a) => a.codeId === c.id && a.polarity > 0).length;
    const p = preds.filter((x) => x.codeId === c.id && x.score >= 0.5).length;
    const others = S.codebook.codes.filter((o) => o.id !== c.id);
    const edit = ui.revising ? `<div class="edit">
        <input data-rename="${c.id}" value="${esc(c.name)}" title="Rename" />
        <select data-merge="${c.id}"><option value="">merge into…</option>${others.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select>
        <button class="small" data-delete="${c.id}" title="Delete code">🗑</button>
      </div>` : '';
    return `<li><span class="swatch" style="background:${c.color}"></span><span class="name">${esc(c.name)}</span>
      <span class="counts">${n} labelled · ${p} predicted</span>
      ${c.description ? `<div class="desc">${esc(c.description)}</div>` : ''}${edit}</li>`;
  }).join('') || '<li class="empty">No codes yet — add one above (process 1).</li>';
  $('#codebook-revision').hidden = !ui.revising;
  $('#btn-edit-codebook').textContent = ui.revising ? 'Revising…' : 'Revise…';
  $('#pending-ops').innerHTML = [
    ...ui.pendingOps.map((o) => `<li>${esc(describeOp(o, cb))}</li>`),
    ...ui.reassignments.map((r) => {
      const p = S.predictionPatterns.items.find((x) => x.id === r.patternId);
      return `<li>move pattern <code>${esc(p?.pattern)}</code> → ${esc(cb[r.toCodeId]?.name)}</li>`;
    }),
  ].join('') || '<li class="muted">none — rename, merge or delete codes above, or move prediction patterns to another code</li>';
}
function describeOp(o, cb) {
  if (o.type === 'rename') return `rename "${cb[o.codeId]?.name}" → "${o.name}"`;
  if (o.type === 'merge') return `merge "${cb[o.codeId]?.name}" into "${cb[o.intoId]?.name}"`;
  if (o.type === 'delete') return `delete "${cb[o.codeId]?.name}"`;
  if (o.type === 'add') return `add "${o.name}"`;
  return o.type;
}

function patternRow(p, list) {
  const c = codeById()[p.codeId];
  const sel = ui.selectedPattern && ui.selectedPattern.id === p.id ? ' selected' : '';
  const w = S.linearWeights?.codes?.[p.codeId]?.weights?.[p.id];
  const weight = list === 'prediction' && w !== undefined ? ` · w ${w.toFixed(2)}` : '';
  const move = list === 'prediction' && ui.revising
    ? `<select data-reassign="${p.id}"><option value="">move to code…</option>${S.codebook.codes.filter((o) => o.id !== p.codeId).map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select>` : '';
  return `<div class="pattern${sel}" data-pattern="${p.id}" data-list="${list}" title="precision ${p.precision} · recall ${p.recall} · ${p.coverage} reviews matched">
    <input type="checkbox" data-curate="${p.id}" ${ui.curatedSel.has(p.id) ? 'checked' : ''} title="Include in curated model (process 3)" />
    <code>${esc(p.pattern)}${p.pinned ? '<span class="tag">edited</span>' : ''}${p.source === 'span' ? '<span class="tag">span</span>' : ''}</code>
    <span class="stats">${p.pos}+/${p.neg}− · F1 ${p.f1.toFixed(2)}${weight}</span>
    <div class="bar"><span style="width:${Math.round(p.precision * 100)}%;background:${c?.color || '#999'}"></span></div>
    ${move}
  </div>`;
}

function renderPatternGroups(el, items, list, emptyMsg) {
  const codes = S.codebook.codes.filter((c) => items.some((p) => p.codeId === c.id));
  el.innerHTML = codes.map((c) => `<div class="group"><div class="group-title"><span class="swatch" style="background:${c.color}"></span>${esc(c.name)}</div>
    ${items.filter((p) => p.codeId === c.id).map((p) => patternRow(p, list)).join('')}</div>`).join('') || `<div class="empty">${emptyMsg}</div>`;
}

function renderPatterns() {
  $('#pp-version').textContent = `v${S.predictionPatterns.version}`;
  $('#cp-version').textContent = `v${S.candidatePatterns.version}`;
  renderPatternGroups($('#prediction-patterns'), S.predictionPatterns.items, 'prediction', 'Label a few reviews, then run the pattern model.');
  renderPatternGroups($('#candidate-patterns'), S.candidatePatterns.items, 'candidate', 'No candidates yet.');
}

/** Split text into highlighted segments. spans: [{start,end,color,cls,title}] */
function highlight(text, spans) {
  if (!spans.length) return esc(text);
  const cuts = new Set([0, text.length]);
  for (const s of spans) { cuts.add(s.start); cuts.add(s.end); }
  const pts = [...cuts].sort((a, b) => a - b);
  let html = '';
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const seg = esc(text.slice(a, b));
    const cover = spans.filter((s) => s.start <= a && s.end >= b);
    if (!cover.length) { html += seg; continue; }
    const top = cover.find((s) => s.cls === 'preview') || cover.find((s) => s.cls === 'ann') || cover[0];
    const title = [...new Set(cover.map((s) => s.title))].join('\n');
    html += `<mark class="${top.cls}" style="border-color:${top.color};background:${top.cls === 'preview' ? '' : top.color + '22'}" title="${esc(title)}">${seg}</mark>`;
  }
  return html;
}

function orderedReviews() {
  let rows = S.reviews.rows;
  if (ui.ranked) {
    const byId = new Map(rows.map((r) => [r.id, r]));
    rows = ui.ranked.map((x) => byId.get(x.reviewId)).filter(Boolean);
  }
  if (ui.filter) rows = rows.filter((r) => r.text.toLowerCase().includes(ui.filter.toLowerCase()));
  return rows;
}

function renderReview(r) {
  const cb = codeById();
  const anns = S.annotations.items.filter((a) => a.reviewId === r.id);
  const preds = S.codePredictions.filter((p) => p.reviewId === r.id && p.score >= 0.5 && !anns.some((a) => a.codeId === p.codeId));
  const spans = [];
  for (const m of S.matchedSpans.filter((m) => m.reviewId === r.id)) {
    const p = S.predictionPatterns.items.find((x) => x.id === m.patternId);
    spans.push({ start: m.start, end: m.end, color: cb[m.codeId]?.color || '#999', cls: 'match', title: `${cb[m.codeId]?.name}: ${p?.pattern || ''}` });
  }
  for (const a of anns) if (a.span && a.polarity > 0) spans.push({ start: a.span.start, end: a.span.end, color: cb[a.codeId]?.color || '#999', cls: 'ann', title: `evidence for ${a.codeName}` });
  const prev = ui.preview || ui.explore;
  if (prev) for (const m of (prev.revisedMatches || prev.matchingItems?.flatMap((x) => x.spans) || []).filter((m) => m.reviewId === r.id)) spans.push({ start: m.start, end: m.end, color: '#d4a600', cls: 'preview', title: 'selected pattern' });

  const extra = S.reviews.columns.filter((c) => c !== 'id' && c !== 'text').map((c) => `${esc(c)}: ${esc(r[c])}`).join(' · ');
  const annChips = anns.map((a) => {
    const c = cb[a.codeId];
    return `<span class="chip ann ${a.polarity < 0 ? 'neg' : ''}" style="background:${c?.color};border-color:${c?.color}" title="${a.polarity < 0 ? 'Rejected: not this code' : 'Labelled'}${a.span ? ` — evidence: “${esc(a.span.text)}”` : ''}">${esc(a.codeName)}${a.span ? ' ✎' : ''}<button data-unannotate="${a.id}" title="Remove label">×</button></span>`;
  }).join('');
  const predChips = preds.map((p) => {
    const c = cb[p.codeId];
    return `<span class="chip pred" style="border-color:${c?.color};color:${c?.color}" title="model_1 prediction from patterns: ${esc(p.matchedPatternIds.map((id) => S.predictionPatterns.items.find((x) => x.id === id)?.pattern).join(', '))}">
      ${esc(p.codeName)} <span class="score">${Math.round(p.score * 100)}%</span>
      <button data-decide="${r.id}|${p.codeId}|1" title="Accept">✓</button><button data-decide="${r.id}|${p.codeId}|0" title="Reject">✗</button></span>`;
  }).join('');
  const addBtns = S.codebook.codes.filter((c) => !anns.some((a) => a.codeId === c.id && a.polarity > 0))
    .map((c) => `<button class="add-code" data-annotate="${r.id}|${c.id}" style="border-color:${c.color}">+ ${esc(c.name)}</button>`).join('');
  return `<div class="review${ui.selectedReviewId === r.id ? ' selected' : ''}" data-review="${r.id}">
    <div class="meta"><b>${esc(r.id)}</b>${extra ? `<span>${extra}</span>` : ''}</div>
    <div class="text" data-text="${r.id}">${highlight(r.text, spans)}</div>
    <div class="chips">${annChips}${predChips}${addBtns}</div>
  </div>`;
}

function renderReviews() {
  const rows = orderedReviews();
  $('#group-info').textContent = ui.groupInfo || '';
  if (!rows.length) { $('#reviews').innerHTML = '<div class="empty">No reviews.</div>'; return; }
  if (ui.groups) {
    const order = [];
    const by = new Map();
    for (const r of rows) {
      const g = ui.groups.get(r.id) || 'Ungrouped';
      if (!by.has(g)) { by.set(g, []); order.push(g); }
      by.get(g).push(r);
    }
    order.sort((a, b) => by.get(b).length - by.get(a).length);
    $('#reviews').innerHTML = order.map((g) => `<div class="group-header">${esc(g)} <span class="muted small">${by.get(g).length}</span></div>${by.get(g).map(renderReview).join('')}`).join('');
  } else {
    $('#reviews').innerHTML = rows.map(renderReview).join('');
  }
}

// --- right tab: Pattern (P5 editor for prediction patterns, P6 explorer for candidates)
function renderStrip(matches) {
  const n = S.reviews.rows.length || 1;
  const labels = new Map();
  const codeId = currentPattern()?.codeId;
  for (const a of S.annotations.items) if (a.codeId === codeId) labels.set(a.reviewId, a.polarity);
  const index = new Map(S.reviews.rows.map((r, i) => [r.id, i]));
  const rowsSeen = new Set();
  const ticks = matches.filter((m) => !rowsSeen.has(m.reviewId) && rowsSeen.add(m.reviewId)).map((m) => {
    const i = index.get(m.reviewId);
    const l = labels.get(m.reviewId);
    return `<span class="tick ${l === 1 ? 'pos' : l === -1 ? 'neg' : ''}" data-goto="${m.reviewId}" style="left:calc(${(i / n) * 100}% )" title="${esc(m.reviewId)}"></span>`;
  }).join('');
  return `<div class="strip" title="Position of each matching review in the dataset">${ticks}</div>
    <div class="legend"><span><i style="background:#2e7d32"></i>labelled with code</span><span><i style="background:#c62828"></i>rejected for code</span><span><i style="background:#d4a600"></i>unlabelled</span></div>`;
}

function currentPattern() {
  if (!ui.selectedPattern) return null;
  const list = ui.selectedPattern.list === 'prediction' ? S.predictionPatterns.items : S.candidatePatterns.items;
  return list.find((p) => p.id === ui.selectedPattern.id) || null;
}

function renderPatternTab() {
  const el = $('#tab-pattern');
  const p = currentPattern();
  if (!p) { el.innerHTML = '<div class="empty">Click a prediction pattern to edit it, or a candidate pattern to see the reviews it matches.</div>'; return; }
  const c = codeById()[p.codeId];
  const head = `<div class="group-title"><span class="swatch" style="background:${c?.color}"></span>${esc(c?.name)}</div>
    <div class="kv"><span>precision</span><b>${p.precision}</b><span>recall</span><b>${p.recall}</b><span>labelled +/−</span><b>${p.pos} / ${p.neg}</b><span>reviews matched</span><b>${p.coverage}</b>${p.editedFrom ? `<span>original</span><code>${esc(p.editedFrom)}</code>` : ''}</div>`;
  if (ui.selectedPattern.list === 'prediction') {
    // Process 5: human modify -> tool_2 match -> revised_matches
    const matches = ui.preview?.revisedMatches || [];
    el.innerHTML = `<h3>Edit prediction pattern</h3>${head}
      <textarea id="pattern-edit" rows="2" spellcheck="false">${esc(ui.preview?.pattern ?? p.pattern)}</textarea>
      <div id="pattern-error" class="error"></div>
      <div class="row"><button id="btn-save-pattern" class="primary small">Save pattern</button><button id="btn-reset-pattern" class="small">Reset</button>
      <span class="muted small">${matches.length} matches in ${new Set(matches.map((m) => m.reviewId)).size} reviews</span></div>
      ${renderStrip(matches)}
      <table class="items">${matches.slice(0, 200).map((m) => `<tr data-goto="${m.reviewId}"><td>${esc(m.reviewId)}</td><td>…${esc(snippet(m))}…</td></tr>`).join('')}</table>`;
  } else {
    // Process 6: human select candidate -> tool_2 match -> matching_items
    const items = ui.explore?.matchingItems || [];
    el.innerHTML = `<h3>Candidate pattern</h3><code>${esc(p.pattern)}</code>${head}
      <div class="row muted small">${items.length} matching reviews</div>
      ${renderStrip(items.flatMap((x) => x.spans))}
      <table class="items"><tr><th>id</th><th>label</th><th>text</th></tr>${items.map((x) => `<tr data-goto="${x.id}"><td>${esc(x.id)}</td><td class="lbl-${x.label}">${x.label}</td><td>${highlight(x.text, x.spans.map((s) => ({ ...s, color: '#d4a600', cls: 'preview', title: '' })))}</td></tr>`).join('')}</table>`;
  }
}
function snippet(m) {
  const r = S.reviews.rows.find((x) => x.id === m.reviewId);
  if (!r) return m.text;
  return r.text.slice(Math.max(0, m.start - 30), m.start) + '[' + m.text + ']' + r.text.slice(m.end, m.end + 30);
}

// --- right tab: Curated model (process 3)
function renderCuratedTab() {
  const el = $('#tab-curated');
  const pool = new Map([...S.candidatePatterns.items, ...S.predictionPatterns.items].map((p) => [p.id, p]));
  const sel = [...ui.curatedSel].map((id) => pool.get(id)).filter(Boolean);
  const cb = codeById();
  let html = `<h3>Curated prediction set</h3>
    <p class="muted small">Tick patterns in the left column (candidates or prediction patterns). model_1 is trained on only these and predicts codes for all reviews.</p>
    ${sel.length ? `<ul class="pending">${sel.map((p) => `<li><span class="swatch" style="background:${cb[p.codeId]?.color}"></span> <code>${esc(p.pattern)}</code></li>`).join('')}</ul>` : '<div class="empty">No patterns ticked.</div>'}
    <div class="row"><button id="btn-train-curated" class="primary small" ${sel.length ? '' : 'disabled'}>Train curated model</button><button id="btn-clear-curated" class="small">Clear selection</button><span id="curated-status" class="status"></span></div>`;
  const cur = S.curated;
  if (cur) {
    const pos = cur.predictions.filter((p) => p.score >= 0.5);
    const base = new Set(S.codePredictions.filter((p) => p.score >= 0.5).map((p) => `${p.reviewId}|${p.codeId}`));
    const curSet = new Set(pos.map((p) => `${p.reviewId}|${p.codeId}`));
    const both = [...curSet].filter((k) => base.has(k)).length;
    html += `<h3>Result <span class="muted small">${new Date(cur.at).toLocaleTimeString()} · model_1 via ${esc(cur.weights.provider)}</span></h3>
      ${cur.weights.warning ? `<div class="status warn">${esc(cur.weights.warning)}</div>` : ''}
      <div class="kv"><span>curated predictions</span><b>${curSet.size}</b><span>default model predictions</span><b>${base.size}</b><span>in both</span><b>${both}</b><span>only curated</span><b>${curSet.size - both}</b><span>only default</span><b>${base.size - both}</b></div>
      <h3>Weights</h3>
      <table class="items">${cur.patterns.map((p) => {
        const w = cur.weights.codes?.[p.codeId]?.weights?.[p.id] ?? 0;
        return `<tr><td><code>${esc(p.pattern)}</code></td><td>${esc(cb[p.codeId]?.name)}</td><td><span class="weight ${w < 0 ? 'negw' : ''}" style="width:${Math.min(60, Math.abs(w) * 8)}px"></span> ${w.toFixed(2)}</td></tr>`;
      }).join('')}</table>
      <h3>Curated code predictions</h3>
      <table class="items"><tr><th>review</th><th>code</th><th>score</th><th></th></tr>${pos.sort((a, b) => b.score - a.score).map((p) => `<tr data-goto="${p.reviewId}"><td>${esc(p.reviewId)}</td><td>${esc(cb[p.codeId]?.name)}</td><td>${Math.round(p.score * 100)}%</td><td class="muted">${base.has(`${p.reviewId}|${p.codeId}`) ? '' : 'new'}</td></tr>`).join('')}</table>`;
  }
  el.innerHTML = html;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------
async function withBusy(label, fn, el = $('#run-status')) {
  ui.busy = true; status(el, label, 'busy');
  document.querySelectorAll('#btn-run, #btn-apply-revision, #btn-train-curated').forEach((b) => (b.disabled = true));
  try { return await fn(); }
  catch (e) { toast(e.message, true); status(el, e.message, 'warn'); }
  finally {
    ui.busy = false;
    document.querySelectorAll('#btn-run, #btn-apply-revision, #btn-train-curated').forEach((b) => (b.disabled = false));
  }
}

// Process 2
async function runPatternModel() {
  clearTimeout(runPatternModel.t);
  await withBusy('Running pattern model (model_1 is training via Claude)…', async () => {
    await api('POST', '/api/run');
    await refresh();
    if (ui.groupKind !== 'none') await applyGrouping();
  });
  renderRunStatus();
}
function scheduleRerun() {
  if (!$('#auto-run').checked || !S.predictionPatterns.items.length && !S.annotations.items.length) return;
  clearTimeout(runPatternModel.t);
  status($('#run-status'), 'Re-running pattern model shortly…');
  runPatternModel.t = setTimeout(runPatternModel, 1500);
}

// Process 1 human assign / Process 2 human assign (loop)
async function annotate(reviewId, codeId, span = null) {
  await api('POST', '/api/annotations', { reviewId, codeId, polarity: 1, span });
  await refresh();
}
async function decide(reviewId, codeId, accept) {
  await api('POST', '/api/predictions/decide', { reviewId, codeId, accept });
  await refresh();
  scheduleRerun(); // loop back: annotations changed -> process 2 again
}

// Process 8-10 grouping, Process 11 ranking
const MODE_LABELS = {
  topic: 'topic', sentiment: 'sentiment', emotion: 'emotion', intent: 'intent',
  likely_code: 'most likely existing code', emerging_theme: 'emerging new themes',
  by_pattern: 'best matching pattern', by_code: 'code of matching patterns', by_match_count: 'number of matching patterns',
  confidence: 'prediction confidence', uncertainty: 'prediction uncertainty', disagreement: 'label/prediction disagreement', unlabelled_first: 'unlabelled first', original: 'original order',
};
function fillGroupModes() {
  const sel = $('#group-mode');
  const modes = S.modes[ui.groupKind] || [];
  sel.hidden = !modes.length;
  sel.innerHTML = modes.map((m) => `<option value="${m}">${MODE_LABELS[m] || m}</option>`).join('');
  ui.groupMode = modes[0] || null;
}
async function applyGrouping() {
  const kind = ui.groupKind, mode = ui.groupMode;
  if (kind === 'none') { ui.groups = null; ui.groupInfo = ''; renderReviews(); return; }
  const st = $('#center-status');
  const label = kind === 'semantic' ? 'model_2 is embedding reviews…' : kind === 'prediction' ? 'model_3 is grouping reviews…' : 'Matching candidate patterns…';
  status(st, label, 'busy');
  try {
    const res = await api('POST', `/api/group/${kind}`, { mode });
    if (ui.groupKind !== kind || ui.groupMode !== mode) return; // user changed it meanwhile
    ui.groups = new Map(res.groups.map((g) => [g.reviewId, g.groupLabel]));
    ui.groupInfo = kind === 'semantic' ? `Semantic axes (${mode}): ${res.axes.join(' · ')}` : kind === 'prediction' ? `Groups suggested by model_3 (${MODE_LABELS[mode]}).` : `Grouped by ${MODE_LABELS[mode]} over ${S.candidatePatterns.items.length} candidate patterns.`;
    status(st, '');
    renderReviews();
  } catch (e) { status(st, e.message, 'warn'); toast(e.message, true); }
}
async function rank(silent = false) {
  if (ui.rankStrategy === 'original') { ui.ranked = null; if (!silent) renderReviews(); return; }
  const res = await api('POST', '/api/rank', { strategy: ui.rankStrategy });
  ui.ranked = res.rankedReviews;
  if (!silent) renderReviews();
}

// Process 5 live preview
async function previewPattern(text) {
  const p = currentPattern();
  try {
    const res = await api('POST', '/api/patterns/preview', { pattern: text });
    ui.preview = { ...res, id: p.id };
    $('#pattern-error').textContent = '';
    const ta = $('#pattern-edit'); const pos = ta.selectionStart;
    renderPatternTab(); renderReviews();
    const ta2 = $('#pattern-edit'); ta2.focus(); ta2.setSelectionRange(pos, pos);
  } catch (e) { $('#pattern-error').textContent = e.message; }
}

// P3 / P6 / P5 selection of patterns
async function selectPattern(id, list) {
  ui.selectedPattern = { id, list };
  ui.preview = null; ui.explore = null;
  showTab('pattern');
  if (list === 'prediction') {
    const p = currentPattern();
    try { ui.preview = { ...(await api('POST', '/api/patterns/preview', { pattern: p.pattern })), id }; } catch (e) { toast(e.message, true); }
  } else {
    ui.explore = await api('POST', '/api/patterns/explore', { patternId: id });
  }
  renderPatterns(); renderPatternTab(); renderReviews();
}

function showTab(name) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((t) => (t.hidden = t.id !== `tab-${name}`));
}

function gotoReview(id) {
  ui.selectedReviewId = id;
  renderReviews();
  document.querySelector(`.review[data-review="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
$('#btn-sample').onclick = async () => {
  if (!confirm('Replace the dataset with the sample reviews? Codebook, labels and patterns are cleared.')) return;
  await api('POST', '/api/reviews/sample'); resetUi(); await refresh();
};
$('#file-csv').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  if (!confirm(`Load ${f.name}? Codebook, labels and patterns are cleared.`)) return;
  try { await api('POST', '/api/reviews', { csv: await f.text() }); resetUi(); await refresh(); toast(`Loaded ${S.reviews.rows.length} reviews`); }
  catch (err) { toast(err.message, true); }
  e.target.value = '';
};
function resetUi() { Object.assign(ui, { groups: null, groupInfo: '', ranked: null, selectedPattern: null, preview: null, explore: null, curatedSel: new Set(), pendingOps: [], reassignments: [], revising: false }); $('#group-kind').value = 'none'; $('#group-mode').hidden = true; }

$('#btn-run').onclick = runPatternModel;

// Process 1: human generate codebook
$('#form-code').onsubmit = async (e) => {
  e.preventDefault();
  try { await api('POST', '/api/codebook/codes', { name: $('#code-name').value, description: $('#code-desc').value }); $('#code-name').value = ''; $('#code-desc').value = ''; await refresh(); }
  catch (err) { toast(err.message, true); }
};

// Process 7: human modify codebook
$('#btn-edit-codebook').onclick = () => { ui.revising = !ui.revising; if (!ui.revising) { ui.pendingOps = []; ui.reassignments = []; } render(); };
$('#btn-cancel-revision').onclick = () => { ui.revising = false; ui.pendingOps = []; ui.reassignments = []; render(); };
$('#btn-apply-revision').onclick = async () => {
  if (!ui.pendingOps.length && !ui.reassignments.length) return toast('No pending changes');
  await withBusy('Applying codebook revision and retraining…', async () => {
    await api('POST', '/api/codebook/revise', { ops: ui.pendingOps, reassignments: ui.reassignments });
    ui.revising = false; ui.pendingOps = []; ui.reassignments = []; ui.curatedSel = new Set(); ui.selectedPattern = null; ui.preview = null; ui.explore = null;
    await refresh();
    toast('Codebook revised; patterns and predictions recomputed');
  });
  renderRunStatus();
};
$('#left').addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.rename) {
    const name = t.value.trim(); const id = t.dataset.rename;
    ui.pendingOps = ui.pendingOps.filter((o) => !(o.type === 'rename' && o.codeId === id));
    if (name && name !== codeById()[id].name) ui.pendingOps.push({ type: 'rename', codeId: id, name });
    renderCodebook();
  } else if (t.dataset.merge) {
    ui.pendingOps = ui.pendingOps.filter((o) => !(o.type === 'merge' && o.codeId === t.dataset.merge));
    if (t.value) ui.pendingOps.push({ type: 'merge', codeId: t.dataset.merge, intoId: t.value });
    renderCodebook();
  } else if (t.dataset.reassign) {
    ui.reassignments = ui.reassignments.filter((r) => r.patternId !== t.dataset.reassign);
    if (t.value) ui.reassignments.push({ patternId: t.dataset.reassign, toCodeId: t.value });
    renderCodebook();
  } else if (t.dataset.curate) {
    // Process 3: human select curated prediction set
    if (t.checked) ui.curatedSel.add(t.dataset.curate); else ui.curatedSel.delete(t.dataset.curate);
    renderCuratedTab();
  }
});
$('#left').addEventListener('click', (e) => {
  const t = e.target;
  if (t.dataset.delete) {
    if (!ui.pendingOps.some((o) => o.type === 'delete' && o.codeId === t.dataset.delete)) ui.pendingOps.push({ type: 'delete', codeId: t.dataset.delete });
    renderCodebook(); return;
  }
  if (t.matches('input, select, option')) return;
  const row = t.closest('.pattern');
  if (row) selectPattern(row.dataset.pattern, row.dataset.list);
});

// Center: annotation, decisions, selection
$('#reviews').addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  try {
    if (t?.dataset.annotate) { const [r, c] = t.dataset.annotate.split('|'); await annotate(r, c); }
    else if (t?.dataset.unannotate) { await api('DELETE', `/api/annotations/${t.dataset.unannotate}`); await refresh(); }
    else if (t?.dataset.decide) { const [r, c, a] = t.dataset.decide.split('|'); await decide(r, c, a === '1'); }
    else {
      const rev = e.target.closest('.review');
      if (rev && window.getSelection().isCollapsed) { ui.selectedReviewId = rev.dataset.review; document.querySelectorAll('.review.selected').forEach((x) => x.classList.remove('selected')); rev.classList.add('selected'); }
    }
  } catch (err) { toast(err.message, true); }
});

// Process 4 / Process 1: selecting text in a review gives an evidence span
document.addEventListener('mouseup', (e) => {
  if (e.target.closest('#span-popover')) return;
  const sel = window.getSelection();
  const box = $('#span-popover');
  if (sel.isCollapsed || !sel.rangeCount) { box.hidden = true; return; }
  const range = sel.getRangeAt(0);
  const container = range.startContainer.parentElement?.closest('[data-text]');
  const endContainer = range.endContainer.parentElement?.closest('[data-text]');
  if (!container || container !== endContainer) { box.hidden = true; return; }
  const pre = document.createRange();
  pre.selectNodeContents(container); pre.setEnd(range.startContainer, range.startOffset);
  const start = pre.toString().length;
  const end = start + range.toString().length;
  const reviewId = container.dataset.text;
  ui.span = { reviewId, start, end };
  $('#span-text').textContent = `“${range.toString().slice(0, 80)}”`;
  $('#span-code').innerHTML = S.codebook.codes.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('') || '<option value="">(add a code first)</option>';
  const rect = range.getBoundingClientRect();
  box.style.left = `${Math.min(window.innerWidth - 320, rect.left + window.scrollX)}px`;
  box.style.top = `${rect.bottom + window.scrollY + 6}px`;
  box.hidden = false;
});
$('#btn-span-close').onclick = () => { $('#span-popover').hidden = true; };
$('#btn-span-label').onclick = async () => {
  const { reviewId, start, end } = ui.span; const codeId = $('#span-code').value;
  if (!codeId) return toast('Add a code first', true);
  $('#span-popover').hidden = true;
  try { await annotate(reviewId, codeId, { start, end }); } catch (err) { toast(err.message, true); }
};
$('#btn-span-patterns').onclick = async () => {
  const { reviewId, start, end } = ui.span; const codeId = $('#span-code').value;
  if (!codeId) return toast('Add a code first', true);
  $('#span-popover').hidden = true;
  try {
    const res = await api('POST', '/api/patterns/from-span', { reviewId, start, end, codeId });
    await refresh();
    toast(`${res.generated.length} candidate patterns from “${res.evidenceSpan.text}”`);
    if (res.generated[0]) selectPattern(res.generated[0].id, 'candidate');
  } catch (err) { toast(err.message, true); }
};

// Toolbar
$('#group-kind').onchange = (e) => { ui.groupKind = e.target.value; fillGroupModes(); applyGrouping(); };
$('#group-mode').onchange = (e) => { ui.groupMode = e.target.value; applyGrouping(); };
$('#rank-strategy').onchange = async (e) => { ui.rankStrategy = e.target.value; try { await rank(); } catch (err) { toast(err.message, true); } };
$('#filter').oninput = (e) => { ui.filter = e.target.value; renderReviews(); };

// Right panel
document.querySelector('.tabs').onclick = (e) => { if (e.target.dataset.tab) showTab(e.target.dataset.tab); };
$('#right').addEventListener('input', (e) => {
  if (e.target.id === 'pattern-edit') { clearTimeout(previewPattern.t); const v = e.target.value; previewPattern.t = setTimeout(() => previewPattern(v), 300); }
});
$('#right').addEventListener('click', async (e) => {
  const t = e.target;
  const goto = t.closest('[data-goto]');
  if (goto) return gotoReview(goto.dataset.goto);
  if (t.id === 'btn-save-pattern') {
    try {
      const res = await api('PUT', `/api/patterns/prediction/${ui.selectedPattern.id}`, { pattern: $('#pattern-edit').value });
      ui.preview = { pattern: res.pattern.pattern, revisedMatches: res.revisedMatches, id: res.pattern.id };
      await refresh();
      toast('Pattern saved. Run the pattern model to retrain with it.');
    } catch (err) { $('#pattern-error').textContent = err.message; }
  } else if (t.id === 'btn-reset-pattern') {
    selectPattern(ui.selectedPattern.id, 'prediction');
  } else if (t.id === 'btn-train-curated') {
    await withBusy('Training curated model (model_1)…', async () => {
      await api('POST', '/api/curated', { patternIds: [...ui.curatedSel] });
      await refresh();
    }, $('#curated-status'));
  } else if (t.id === 'btn-clear-curated') {
    ui.curatedSel = new Set(); renderPatterns(); renderCuratedTab();
  }
});

(async function init() {
  await refresh();
  $('#rank-strategy').innerHTML = S.modes.ranking.map((m) => `<option value="${m}" ${m === 'original' ? 'selected' : ''}>${MODE_LABELS[m] || m}</option>`).join('');
})();
