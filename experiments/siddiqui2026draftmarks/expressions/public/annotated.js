// Processes 2–5 in the browser. tool_3 (translate, extract) and the human select / generate steps.
import { api, escapeHtml } from './app.js';

const $ = (id) => document.getElementById(id);
let roles = [];
let role = null; // reader_role_1
let schema = null; // process_schema_*
let view = { openMarks: new Set() }; // which prompt / revision marks are open
let pendingTarget = null; // annotation_target_1 {start, end}
let loading = false;

const ENC_TEXT = {
  strong: 'review closely',
  light: 'worth noting',
  subtle: 'routine',
};

/* ---------- tool_3 extract ---------- */

/** Process 3: prompt_mark_1 -> prompt_1 */
export function tool3ExtractPrompt(s, markId) {
  const mark = s.marks.find((m) => m.id === markId && m.type === 'prompt');
  const node = mark && s.nodes.find((n) => n.id === mark.promptId && n.type === 'prompt');
  return node ? { id: node.id, text: node.text } : null;
}

/** Process 4: revision_mark_1 -> ai_output_1 (with what the writer kept) */
export function tool3ExtractOutput(s, markId) {
  const mark = s.marks.find((m) => m.id === markId && m.type === 'revision');
  const node = mark && s.nodes.find((n) => n.id === mark.outputId && n.type === 'output');
  return node && node.text ? { id: node.id, text: node.text, keptText: node.keptText } : null;
}

/** Word-level diff (LCS) for the revision card. */
function wordDiff(a, b) {
  const A = a.split(/(\s+)/).filter(Boolean);
  const B = b.split(/(\s+)/).filter(Boolean);
  const n = A.length, m = B.length;
  if (n * m > 4e6) return `<del>${escapeHtml(a)}</del><ins>${escapeHtml(b)}</ins>`;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  let i = 0, j = 0, out = '';
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { out += escapeHtml(A[i]); i++; j++; }
    else if (i < n && (j === m || dp[i + 1][j] >= dp[i][j + 1])) { out += `<del>${escapeHtml(A[i])}</del>`; i++; }
    else { out += `<ins>${escapeHtml(B[j])}</ins>`; j++; }
  }
  return out;
}

/* ---------- tool_3 translate: process_schema -> annotated_document (visual) ---------- */

export function tool3Translate(s, v) {
  // Split the text at every segment and annotation boundary.
  const cuts = new Set([0, s.text.length]);
  for (const seg of s.segments) { cuts.add(seg.start); cuts.add(seg.end); }
  for (const a of s.annotations) { cuts.add(a.start); cuts.add(a.end); }
  const points = [...cuts].sort((x, y) => x - y);
  const annNum = new Map(s.annotations.map((a, k) => [a.id, k + 1]));
  const marksBySegStart = new Map();
  const marksBySegEnd = new Map();
  for (const m of s.marks) {
    const map = m.type === 'prompt' ? marksBySegStart : marksBySegEnd;
    if (!map.has(m.segmentId)) map.set(m.segmentId, []);
    map.get(m.segmentId).push(m);
  }

  let html = '';
  const markHtml = (m) => {
    const open = v.openMarks.has(m.id) ? ' open' : '';
    const label = m.type === 'prompt' ? '✦ prompt' : '✎ revised';
    const title = m.type === 'prompt' ? 'Show the prompt that produced this text' : 'Show the original AI output';
    return `<button class="mark ${m.type}${open}" data-mark="${m.id}" title="${title}" contenteditable="false">${label}</button>`;
  };
  const cardHtml = (m) => {
    if (!v.openMarks.has(m.id)) return '';
    if (m.type === 'prompt') {
      const p = tool3ExtractPrompt(s, m.id);
      if (!p) return '';
      return `<span class="card" data-nontext><span class="h">Writer's prompt (${p.id})<span class="x" data-close="${m.id}">✕</span></span><span class="body">${escapeHtml(p.text)}</span></span>`;
    }
    const o = tool3ExtractOutput(s, m.id);
    if (!o) return '';
    return `<span class="card" data-nontext><span class="h">Original AI output (${o.id}) → what the writer kept<span class="x" data-close="${m.id}">✕</span></span><span class="body">${wordDiff(o.text, o.keptText)}</span></span>`;
  };

  for (const seg of s.segments) {
    for (const m of marksBySegStart.get(seg.id) || []) html += markHtml(m);
    for (let k = 0; k < points.length - 1; k++) {
      const a = points[k], b = points[k + 1];
      if (a < seg.start || b > seg.end || a === b) continue;
      const anns = s.annotations.filter((x) => x.start <= a && x.end >= b);
      const cls = [];
      if (seg.kind === 'ai') cls.push('ai-piece', `enc-${seg.encoding}`);
      if (anns.length) cls.push('ann');
      const title = seg.kind === 'ai' ? `AI text (${seg.traceId.replace('T_', '')}) — ${ENC_TEXT[seg.encoding.split('-')[0]]}` : '';
      html += `<span data-start="${a}" class="${cls.join(' ')}" ${anns.length ? `data-ann="${anns.map((x) => x.id).join(' ')}"` : ''} ${title ? `title="${escapeHtml(title)}"` : ''}>${escapeHtml(s.text.slice(a, b))}</span>`;
      for (const x of s.annotations) if (x.end === b) html += `<sup class="ann-num" data-nontext>${annNum.get(x.id)}</sup>`;
    }
    for (const m of marksBySegStart.get(seg.id) || []) html += cardHtml(m);
    for (const m of marksBySegEnd.get(seg.id) || []) html += markHtml(m) + cardHtml(m);
  }
  return html;
}

function renderLegend() {
  const used = new Set(schema.segments.filter((x) => x.kind === 'ai').map((x) => x.encoding));
  const parts = [];
  for (const e of ['strong', 'light', 'subtle']) {
    for (const st of ['solid', 'dashed']) {
      const k = `${e}-${st}`;
      if (!used.has(k)) continue;
      parts.push(`<span><span class="sw enc-${k}">AI</span>${ENC_TEXT[e]}${st === 'dashed' ? ', revised by writer' : ''}</span>`);
    }
  }
  if (schema.marks.some((m) => m.type === 'prompt')) parts.push('<span><span class="mark prompt legend-key">✦ prompt</span> click to see the prompt</span>');
  if (schema.marks.some((m) => m.type === 'revision')) parts.push('<span><span class="mark revision legend-key">✎ revised</span> click to compare with the AI original</span>');
  if (!used.size) parts.push('<span>No AI-written text is relevant for this reader.</span>');
  $('legend').innerHTML = parts.join('');
}

function renderNotes() {
  const box = $('margin-notes');
  box.innerHTML = schema.annotations
    .map((a, k) => `<div class="note" data-note="${a.id}"><blockquote>${escapeHtml(a.quote)}</blockquote><span class="n">${k + 1}</span>${escapeHtml(a.text)}<div class="meta">${escapeHtml(a.author || '')} · ${new Date(a.at).toLocaleString()}</div></div>`)
    .join('');
  box.querySelectorAll('.note').forEach((el) => {
    el.onclick = () => {
      const anchor = $('annotated').querySelector(`[data-ann~="${el.dataset.note}"]`);
      if (anchor) { anchor.scrollIntoView({ block: 'center', behavior: 'smooth' }); flash(anchor); }
    };
  });
}

function flash(el) {
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1200);
}

function render() {
  const box = $('annotated');
  if (!schema) return;
  box.classList.remove('empty');
  box.innerHTML = tool3Translate(schema, view) || '<span class="hint">The published draft is empty.</span>';
  renderLegend();
  renderNotes();
  $('schema-details').classList.remove('hidden');
  $('schema-json').textContent = JSON.stringify({ nodes: schema.nodes.length, edges: schema.edges.length, schema }, null, 2);
}

/* ---------- Process 2: reader_role -> annotated_document_1 ---------- */

async function buildView(r, force) {
  if (loading) return;
  role = r;
  view = { openMarks: new Set() };
  document.querySelectorAll('.role').forEach((b) => b.classList.toggle('active', b.dataset.role === r));
  hideForm();
  if (!force) {
    const cached = await api('GET', `/api/view/${r}`);
    if (cached && cached.schema) {
      schema = cached.schema;
      setStatus(`Showing saved view · <a href="#" id="relabel">re-run labelling</a>`);
      render();
      return;
    }
  }
  loading = true;
  schema = null;
  $('annotated').className = 'annotated empty';
  $('annotated').textContent = 'Selecting traces and labelling them for this reader…';
  $('legend').innerHTML = '';
  setStatus('Working…');
  try {
    const res = await api('POST', '/api/view', { role: r });
    schema = res.schema;
    setStatus(`${schema.traces.length} AI trace(s) shown · <a href="#" id="relabel">re-run labelling</a>`);
    render();
  } catch (e) {
    $('annotated').textContent = e.message;
    setStatus(`<span class="error">Failed.</span> <a href="#" id="relabel">Try again</a>`);
  } finally {
    loading = false;
  }
}

function setStatus(html) {
  $('view-status').innerHTML = html;
  const a = $('relabel');
  if (a) a.onclick = (e) => { e.preventDefault(); buildView(role, true); };
}

/* ---------- Process 5: select span -> rationale -> tool_2 modify ---------- */

function offsetOf(node, offset) {
  const el = node.nodeType === 3 ? node.parentElement : node;
  const piece = el?.closest('[data-start]');
  if (!piece || piece.closest('[data-nontext]')) return null;
  if (node.nodeType !== 3) return Number(piece.dataset.start) + (offset > 0 ? piece.textContent.length : 0);
  return Number(piece.dataset.start) + offset;
}

function onSelection() {
  const sel = window.getSelection();
  const fab = $('annotate-fab');
  if (!schema || !sel.rangeCount || sel.isCollapsed || !$('annotated').contains(sel.anchorNode)) {
    fab.classList.add('hidden');
    return;
  }
  const r = sel.getRangeAt(0);
  const a = offsetOf(r.startContainer, r.startOffset);
  const b = offsetOf(r.endContainer, r.endOffset);
  if (a == null || b == null || a === b) { fab.classList.add('hidden'); return; }
  pendingTarget = { start: Math.min(a, b), end: Math.max(a, b) };
  const rect = r.getBoundingClientRect();
  fab.style.top = `${rect.bottom + 6}px`;
  fab.style.left = `${rect.left}px`;
  fab.classList.remove('hidden');
}

function showForm() {
  if (!pendingTarget) return;
  $('annotate-fab').classList.add('hidden');
  $('rationale-form').classList.remove('hidden');
  $('rationale-quote').textContent = schema.text.slice(pendingTarget.start, pendingTarget.end);
  $('rationale-text').value = '';
  $('rationale-text').focus();
}
function hideForm() {
  $('rationale-form').classList.add('hidden');
  pendingTarget = null;
}

async function saveRationale() {
  const text = $('rationale-text').value.trim();
  if (!text || !pendingTarget) return;
  try {
    const res = await api('POST', '/api/annotate', { role, ...pendingTarget, rationale: text });
    schema = res.schema;
    hideForm();
    render();
  } catch (e) {
    alert(e.message);
  }
}

/* ---------- wiring ---------- */

export async function initRead() {
  const res = await api('GET', '/api/roles');
  roles = res.roles;
  $('roles').innerHTML = roles
    .map((r) => `<button class="role" data-role="${r.id}"><b>${escapeHtml(r.title)}</b><span class="d">${escapeHtml(r.description)}</span></button>`)
    .join('');
  $('roles').querySelectorAll('.role').forEach((b) => (b.onclick = () => buildView(b.dataset.role, false)));

  // Processes 3 & 4: human select a mark -> tool_3 extract -> tool_3 translate.
  $('annotated').addEventListener('click', (e) => {
    const close = e.target.closest('[data-close]');
    const mark = e.target.closest('[data-mark]');
    const id = close?.dataset.close || mark?.dataset.mark;
    if (!id) return;
    if (view.openMarks.has(id)) view.openMarks.delete(id);
    else view.openMarks.add(id);
    render();
  });
  document.addEventListener('selectionchange', () => setTimeout(onSelection, 0));
  $('annotate-fab').addEventListener('mousedown', (e) => e.preventDefault());
  $('annotate-fab').addEventListener('click', showForm);
  $('rationale-save').addEventListener('click', saveRationale);
  $('rationale-cancel').addEventListener('click', hideForm);
}

export function onShowRead() {
  if (role && !loading) buildView(role, false);
}
