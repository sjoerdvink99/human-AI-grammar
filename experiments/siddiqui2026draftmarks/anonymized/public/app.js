// System X frontend. Names follow design.json: r1 … r14, P1 … P5.
import {
  LENSES, LABEL_COLORS, extractProvenanceGraph, selectSubgraph, labelingItems, assignLabels,
  composeGraph, addNote, translateScene, hitTest, normRect, extractPrompts, extractSuggestions,
} from './tools.js';

const $ = s => document.querySelector(s);
const STORE = 'systemx.session.v1';

// ---------- application state ----------
const state = {
  doc: '',                // r1 as currently edited (r1_1 until committed)
  docHistory: [],         // committed r1 versions [{version, text, at}]
  rounds: [],             // P1 rounds: {id, prompt (r2), suggestion (r3), alternatives[]}
  pendingRound: null,     // round whose r3 is awaiting human review
  lens: 'role',           // r5
  r4: null, r6: null, r7: null, r8: null,
  r9: null,               // labeled graph (with notes → r9_2)
  mode: 'prompts',        // which of P3/P4/P5 a brush triggers
  overlay: null,          // {kind, rect, highlight, callouts} → r10_2 / r10_3
  analysis: { status: 'idle', error: null, runId: 0 },
  gen: { status: 'idle', error: null },
};

function save() {
  const { doc, docHistory, rounds, lens, r4, r6, r7, r8, r9, mode } = state;
  localStorage.setItem(STORE, JSON.stringify({ doc, docHistory, rounds, lens, r4, r6, r7, r8, r9, mode }));
}
function load() {
  try { Object.assign(state, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch { /* ignore */ }
}

async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

const committedText = () => state.docHistory.at(-1)?.text ?? null;

// =====================================================================
// Process 1
// =====================================================================

// [human specify] r2 → [model_1 generate]~ r3
async function generate({ regenerate = false } = {}) {
  const prompt = regenerate ? state.pendingRound?.prompt : $('#prompt').value.trim();
  if (!prompt) { $('#prompt').focus(); return; }
  state.gen = { status: 'loading', error: null };
  if (!regenerate) state.pendingRound = { id: crypto.randomUUID(), prompt, suggestion: '', alternatives: [] };
  renderAssistant();
  try {
    const { suggestion } = await api('/api/generate', { document: state.doc, prompt });
    const r = state.pendingRound;
    if (r.suggestion) r.alternatives.push(r.suggestion);
    r.suggestion = suggestion;
    // log the round (r2 + r3) so tool_1 can trace it
    const i = state.rounds.findIndex(x => x.id === r.id);
    if (i >= 0) state.rounds[i] = { ...r }; else state.rounds.push({ ...r });
    if (!regenerate) $('#prompt').value = '';
    state.gen = { status: 'idle', error: null };
  } catch (e) {
    state.gen = { status: 'error', error: e.message };
    if (!state.pendingRound.suggestion) state.pendingRound = regenerate ? state.pendingRound : null;
  }
  save(); renderAssistant();
}

// [human modify] r1_1 → r1_2 (helpers; the textarea itself is the direct-edit affordance)
function insertSuggestion(where) {
  const text = state.pendingRound?.suggestion;
  if (!text) return;
  const ta = $('#doc');
  if (where === 'cursor') {
    const a = ta.selectionStart, b = ta.selectionEnd;
    ta.setRangeText(text, a, b, 'end');
  } else {
    ta.value = ta.value.replace(/\s*$/, '') + (ta.value.trim() ? '\n\n' : '') + text;
  }
  state.doc = ta.value;
  ta.focus();
  save(); renderDocMeta();
}

function discardSuggestion() {
  const r = state.pendingRound;
  if (!r) return;
  state.rounds = state.rounds.filter(x => x.id !== r.id);
  state.pendingRound = null;
  save(); renderAssistant();
}

// Commit revision → [tool_1 extract] r4, then Process 2 runs automatically.
function commitRevision() {
  state.docHistory.push({ version: state.docHistory.length + 1, text: state.doc, at: new Date().toISOString() });
  state.pendingRound = null;
  state.r4 = extractProvenanceGraph(state.doc, state.rounds);
  state.overlay = null;
  save(); renderAssistant(); renderDocMeta();
  runProcess2();
}

// =====================================================================
// Process 2 — triggered by a commit (new r4) or a lens change (new r5)
// =====================================================================
async function runProcess2() {
  if (!state.r4) return;
  const runId = ++state.analysis.runId;
  const lens = state.lens;
  const docText = committedText();
  // [tool_2 select] r4 + r5 → r6
  state.r6 = selectSubgraph(state.r4, lens);
  // provisional, unlabeled view while model_2 works
  state.r9 = composeGraph(state.r6, [], state.r9);
  state.analysis.status = 'loading'; state.analysis.error = null;
  renderMap();
  const items = labelingItems(state.r6);
  try {
    // [model_2 assign] r1_2 + r5 + r6 → r7*
    const { labels } = items.length ? await api('/api/assign', { document: docText, lens, items }) : { labels: [] };
    if (runId !== state.analysis.runId) return;
    state.r7 = labels;
    // [tool_2 assign] r7 → r8*
    state.r8 = assignLabels(state.r6, lens, state.r7);
    // [tool_2 compose] r6 + r8 → r9
    state.r9 = composeGraph(state.r6, state.r8, state.r9);
    state.analysis.status = 'idle';
  } catch (e) {
    if (runId !== state.analysis.runId) return;
    state.analysis.status = 'error'; state.analysis.error = e.message;
  }
  save();
  // [tool_3 translate] r9 → r10
  renderMap();
}

// =====================================================================
// Processes 3, 4, 5 — brushing the map
// =====================================================================
let scene = null;        // last r10 scene (base, without overlay) used for hit-testing
let brush = null;

function svgPoint(evt) {
  const svg = $('#map');
  const pt = svg.createSVGPoint();
  pt.x = evt.clientX; pt.y = evt.clientY;
  return pt.matrixTransform(svg.getScreenCTM().inverse());
}

function onBrushEnd(rect) {
  if (!state.r9 || !scene) return;
  const ids = hitTest(scene, rect);
  const r = normRect(rect);
  if (state.mode === 'prompts') {
    // P3: [human select] r11 → [tool_3 extract] r2 → [tool_3 translate] r10_2
    const prompts = extractPrompts(state.r9, ids);
    state.overlay = {
      kind: 'prompts', rect: r,
      highlight: [...ids, ...prompts.flatMap(p => [p.nodeId, `s${p.round}`, ...p.sentenceIds])],
      callouts: prompts.length
        ? prompts.map(p => ({ title: `Prompt P${p.round}${p.sentenceIds.length ? ` → sentences ${p.sentenceIds.map(s => '#' + s.slice(1)).join(', ')}` : ''}`, text: p.text }))
        : [{ title: 'No prompt behind this selection', text: ids.length ? 'These sentences were written without a traceable assistant prompt.' : 'Nothing selected — drag across sentence blocks or P/S nodes.' }],
    };
  } else if (state.mode === 'suggestions') {
    // P4: [human select] r12 → [tool_3 extract] r3 → [tool_3 translate] r10_3
    const sugg = extractSuggestions(state.r9, ids);
    state.overlay = {
      kind: 'suggestions', rect: r,
      highlight: [...ids, ...sugg.flatMap(s => [s.nodeId, `p${s.round}`, ...s.sentenceIds])],
      callouts: sugg.length
        ? sugg.map(s => ({ title: `AI suggestion S${s.round}${s.sentenceIds.length ? ` → sentences ${s.sentenceIds.map(x => '#' + x.slice(1)).join(', ')}` : ''}`, text: s.text }))
        : [{ title: 'No AI text behind this selection', text: ids.length ? 'These sentences do not overlap with any assistant output.' : 'Nothing selected — drag across sentence blocks or P/S nodes.' }],
    };
  } else {
    // P5: [human select] r13 → [human generate] r14 (note form)
    const sentenceIds = ids.filter(id => id.startsWith('t'));
    if (!sentenceIds.length) { state.overlay = null; renderMap(); return; }
    state.overlay = { kind: 'note', rect: r, highlight: sentenceIds, callouts: [], nodeIds: sentenceIds };
    renderMap();
    openNoteForm(r);
    return;
  }
  renderMap();
}

function openNoteForm(r) {
  const form = $('#note-form');
  const wrap = $('#map-wrap');
  const svg = $('#map');
  const scale = svg.clientWidth / (scene?.width || svg.clientWidth);
  form.style.left = Math.min(Math.max(0, r.x * scale), wrap.clientWidth - 290) + 'px';
  form.style.top = ((r.y + r.h) * scale + 8) + 'px';
  form.classList.remove('hidden');
  $('#note-text').value = '';
  $('#note-text').focus();
}
function closeNoteForm() { $('#note-form').classList.add('hidden'); }

// P5: [tool_2 modify] r9_1 + r13 + r14 → r9_2, then [tool_3 translate] → r10_4
function submitNote(e) {
  e.preventDefault();
  const text = $('#note-text').value.trim();
  if (!text || !state.overlay?.nodeIds) return;
  state.r9 = addNote(state.r9, state.overlay.nodeIds, text);
  state.overlay = null;
  closeNoteForm();
  save(); renderMap(); renderNotes();
}

// =====================================================================
// Rendering
// =====================================================================
const NS = 'http://www.w3.org/2000/svg';
function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

function renderMap() {
  const svg = $('#map');
  svg.replaceChildren();
  const has = !!state.r9 && state.r9.nodes.length > 0;
  $('#map-empty').classList.toggle('hidden', has);
  renderAnalysisStatus();
  renderLegend();
  renderNotes();
  if (!has) { svg.setAttribute('height', 260); scene = null; return; }

  const width = Math.max(480, $('#map-wrap').clientWidth - 2);
  scene = translateScene(state.r9, { width });
  const view = state.overlay ? translateScene(state.r9, { width, overlay: state.overlay }) : scene;
  svg.setAttribute('viewBox', `0 0 ${view.width} ${view.height}`);
  svg.setAttribute('height', view.height);

  if (view.nodes.some(n => n.kind === 'prompt')) {
    el('text', { x: 8, y: 46, class: 'lane-label' }, svg).textContent = 'Prompts';
    el('text', { x: 8, y: 106, class: 'lane-label' }, svg).textContent = 'AI text';
  }
  for (const l of view.links) {
    el('path', { d: l.d, class: `link ${l.kind}${l.highlight ? ' hl' : ''}${l.dim ? ' dim' : ''}`, 'stroke-opacity': l.opacity, 'stroke-width': l.kind === 'derived' ? 1.5 : 1 }, svg);
  }
  for (const n of view.nodes) {
    const g = el('g', { class: `node ${n.kind}${n.dim ? ' dim' : ''}` }, svg);
    el('title', {}, g).textContent = n.title + (n.noteTexts?.length ? `\nNotes:\n• ${n.noteTexts.join('\n• ')}` : '');
    if (n.kind === 'sentence') {
      const stroke = n.highlight ? '#c0392b' : n.origin === 'ai' ? '#222' : n.origin === 'mixed' ? '#444' : '#bbb';
      el('rect', {
        x: n.x, y: n.y, width: n.w, height: n.h, rx: 3, fill: n.fill, stroke,
        'stroke-width': n.highlight ? 2.5 : n.origin === 'human' ? 1 : 2,
        'stroke-dasharray': n.origin === 'mixed' && !n.highlight ? '4 2' : null,
      }, g);
      el('text', { x: n.x + 4, y: n.y + 17, fill: isLight(n.fill) ? '#333' : '#fff' }, g).textContent = n.caption;
      if (n.notes) {
        const b = el('g', { class: 'note-badge' }, g);
        el('circle', { cx: n.x + n.w - 2, cy: n.y + 2, r: 7 }, b);
        el('text', { x: n.x + n.w - 2, y: n.y + 5.5 }, b).textContent = n.notes;
      }
    } else if (n.kind === 'prompt') {
      el('rect', { x: n.x, y: n.y, width: n.w, height: n.h, rx: 12, fill: n.fill, stroke: n.highlight ? '#c0392b' : '#666', 'stroke-width': n.highlight ? 2.5 : 1 }, g);
      el('text', { x: n.x + n.w / 2, y: n.y + 16, 'text-anchor': 'middle' }, g).textContent = n.caption;
    } else {
      const cx = n.x + n.w / 2, cy = n.y + n.h / 2;
      el('polygon', { points: `${cx},${n.y - 4} ${n.x + n.w + 4},${cy} ${cx},${n.y + n.h + 4} ${n.x - 4},${cy}`, fill: n.fill, stroke: n.highlight ? '#c0392b' : '#a88b00', 'stroke-width': n.highlight ? 2.5 : 1 }, g);
      el('text', { x: cx, y: cy + 4, 'text-anchor': 'middle' }, g).textContent = n.caption;
    }
  }
  if (state.overlay?.rect) {
    const r = state.overlay.rect;
    el('rect', { x: r.x, y: r.y, width: Math.max(r.w, 1), height: Math.max(r.h, 1), class: 'brush' }, svg);
  }
  for (const c of view.callouts) {
    const g = el('g', { class: `callout ${c.kind}` }, svg);
    el('rect', { x: c.x, y: c.y, width: c.w, height: c.h, rx: 6 }, g);
    el('text', { x: c.x + 10, y: c.y + 18, class: 'title' }, g).textContent = c.title;
    c.lines.forEach((line, i) => { el('text', { x: c.x + 10, y: c.y + 38 + i * 16, class: 'body' }, g).textContent = line; });
  }
  if (brush) el('rect', { ...brushAttrs(brush), class: 'brush' }, svg);
}

function isLight(hex) {
  const v = parseInt(hex.slice(1), 16);
  return (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) > 160;
}

function brushAttrs(b) { const r = normRect(b); return { x: r.x, y: r.y, width: r.w, height: r.h }; }

function renderLegend() {
  const L = LENSES[state.lens];
  const parts = L.labels.map(l => `<span><span class="sw" style="background:${LABEL_COLORS[l]}"></span>${l}</span>`);
  parts.push(`<span><span class="sw" style="background:#fff;border:2px solid #222"></span>from AI</span>`);
  parts.push(`<span><span class="sw" style="background:#fff;border:2px dashed #444"></span>edited AI</span>`);
  parts.push(`<span><span class="sw" style="background:#fff;border:1px solid #bbb"></span>writer</span>`);
  $('#legend').innerHTML = parts.join('');
}

function renderAnalysisStatus() {
  const s = $('#analysis-status');
  const a = state.analysis;
  s.className = a.status === 'loading' ? 'muted spin' : a.status === 'error' ? 'err' : 'muted';
  s.textContent = a.status === 'loading' ? `Labeling sentences (${LENSES[state.lens].name})…`
    : a.status === 'error' ? `Labeling failed: ${a.error}`
    : state.r8 ? `${state.r8.length} sentences · ${state.r8.filter(x => x.source === 'model').length} model-labeled, ${state.r8.filter(x => x.source !== 'model').length} by rule` : '';
}

function renderNotes() {
  const notes = state.r9?.notes || [];
  $('#note-count').textContent = notes.length ? `${notes.length}` : '';
  $('#notes').innerHTML = notes.length ? '' : '<li class="muted">Use “Annotate” and brush over sentences to add notes.</li>';
  for (const n of notes) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="refs"></span><span class="txt"></span><button class="ghost danger" title="Delete note">×</button>`;
    li.querySelector('.refs').textContent = n.nodeIds.map(id => '#' + id.slice(1)).join(', ');
    li.querySelector('.txt').textContent = n.text;
    li.querySelector('button').onclick = () => {
      state.r9 = { ...state.r9, notes: state.r9.notes.filter(x => x.id !== n.id) };
      save(); renderMap();
    };
    li.onmouseenter = () => { if (!state.overlay || state.overlay.kind === 'note-hover') { state.overlay = { kind: 'note-hover', highlight: n.nodeIds, callouts: [] }; renderMap(); } };
    li.onmouseleave = () => { if (state.overlay?.kind === 'note-hover') { state.overlay = null; renderMap(); } };
    $('#notes').appendChild(li);
  }
}

function renderAssistant() {
  const r = state.pendingRound;
  const loading = state.gen.status === 'loading';
  $('#generate').disabled = loading;
  $('#gen-status').className = loading ? 'muted spin' : state.gen.status === 'error' ? 'err' : 'muted';
  $('#gen-status').textContent = loading ? 'Generating…' : state.gen.status === 'error' ? state.gen.error : '';
  const box = $('#suggestion');
  box.classList.toggle('hidden', !r);
  box.classList.toggle('loading', loading);
  if (r) {
    $('#suggestion-title').textContent = `Suggestion for: “${r.prompt.length > 60 ? r.prompt.slice(0, 60) + '…' : r.prompt}”`;
    $('#suggestion-text').textContent = loading ? (r.suggestion ? 'Regenerating…' : 'Generating…') : r.suggestion;
    $('#suggestion-alt').textContent = r.alternatives.length ? `${r.alternatives.length} earlier version(s) replaced` : '';
    for (const id of ['#insert', '#append', '#regenerate', '#discard']) $(id).disabled = loading || !r.suggestion;
  }
  $('#round-count').textContent = state.rounds.length;
  $('#rounds').innerHTML = '';
  state.rounds.forEach((x, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<div class="p"></div><div class="s"></div>`;
    li.querySelector('.p').textContent = `P${i + 1}: ${x.prompt}`;
    li.querySelector('.s').textContent = x.suggestion.length > 240 ? x.suggestion.slice(0, 240) + '…' : x.suggestion;
    $('#rounds').appendChild(li);
  });
}

function renderDocMeta() {
  const words = (state.doc.match(/\S+/g) || []).length;
  const v = state.docHistory.length;
  $('#doc-meta').textContent = `${words} words · ${v ? `revision ${v} committed` : 'no revision committed yet'}`;
  const committed = committedText();
  const lastCommitRounds = state.r4 ? state.r4.nodes.filter(n => n.kind === 'prompt').length : 0;
  const dirty = committed !== state.doc || lastCommitRounds !== state.rounds.length;
  $('#doc-status').textContent = dirty ? '● uncommitted changes' : '';
  $('#commit').disabled = !dirty || !state.doc.trim();
}

function renderLens() {
  const box = $('#lens');
  box.innerHTML = '';
  for (const [key, L] of Object.entries(LENSES)) {
    const b = document.createElement('button');
    b.textContent = L.name;
    b.classList.toggle('active', key === state.lens);
    b.onclick = () => {
      if (state.lens === key) return;
      state.lens = key; state.overlay = null; closeNoteForm();
      renderLens(); save(); runProcess2();
    };
    box.appendChild(b);
  }
}
function renderMode() {
  for (const b of document.querySelectorAll('#mode button')) b.classList.toggle('active', b.dataset.mode === state.mode);
}

// =====================================================================
// Wiring
// =====================================================================
const EXAMPLE = `Cities are rarely thought of as places for wildlife, yet rooftops are quietly becoming habitats.

Over the last decade, many residents have started keeping bees on balconies and office roofs. Some of them sell the honey at local markets.`;

function bind() {
  $('#doc').addEventListener('input', e => { state.doc = e.target.value; save(); renderDocMeta(); });
  $('#generate').onclick = () => generate();
  $('#prompt').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) generate(); });
  $('#regenerate').onclick = () => generate({ regenerate: true });
  $('#insert').onclick = () => insertSuggestion('cursor');
  $('#append').onclick = () => insertSuggestion('end');
  $('#discard').onclick = discardSuggestion;
  $('#commit').onclick = commitRevision;
  $('#reanalyze').onclick = () => runProcess2();
  for (const b of document.querySelectorAll('#mode button')) b.onclick = () => { state.mode = b.dataset.mode; state.overlay = null; closeNoteForm(); renderMode(); save(); renderMap(); };
  $('#clear-overlay').onclick = () => { state.overlay = null; closeNoteForm(); renderMap(); };
  $('#note-form').addEventListener('submit', submitNote);
  $('#note-cancel').onclick = () => { closeNoteForm(); state.overlay = null; renderMap(); };
  $('#load-example').onclick = () => {
    $('#doc').value = state.doc = EXAMPLE; save(); renderDocMeta();
    $('#prompt').value = 'Write two sentences on why urban bees matter for pollination.';
  };
  $('#reset').onclick = () => {
    if (!confirm('Clear the document, assistant history, and map?')) return;
    localStorage.removeItem(STORE); location.reload();
  };

  const svg = $('#map');
  svg.addEventListener('pointerdown', e => {
    if (!scene) return;
    closeNoteForm();
    const p = svgPoint(e);
    brush = { x: p.x, y: p.y, w: 0, h: 0 };
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', e => {
    if (!brush) return;
    const p = svgPoint(e);
    brush.w = p.x - brush.x; brush.h = p.y - brush.y;
    const existing = svg.querySelector('rect.brush.live') || el('rect', { class: 'brush live' }, svg);
    for (const [k, v] of Object.entries(brushAttrs(brush))) existing.setAttribute(k, v);
  });
  svg.addEventListener('pointerup', () => {
    if (!brush) return;
    const b = brush; brush = null;
    onBrushEnd(b);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { state.overlay = null; closeNoteForm(); renderMap(); } });
  let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(renderMap, 150); });
}

load();
state.pendingRound = null;
$('#doc').value = state.doc;
bind();
renderLens(); renderMode(); renderAssistant(); renderDocMeta(); renderMap();
