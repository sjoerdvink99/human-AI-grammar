// System X — main view. State is named after the design's identifiers (without version suffix).
import {
  parseParagraph, segmentParagraph, findAnnotationErrors, replaceSentences, appendToParagraph,
  trimEntity, mergeEntities, sanitizeSummary, maxEntityId, splitSentences,
} from './lib/annotation.js';
import { buildDiagram, filterBySaliency, mergeDiagrams, collapseLeaves } from './lib/graph.js';
import { renderDiagramSVG } from './lib/diagramView.js';
import { renderMarkdown } from './lib/markdown.js';

/**
 * @typedef {{
 *   annotated: string,                // annotated_paragraphs[i]
 *   rev: number,
 *   status: ''|'correcting'|'expanding'|'error',
 *   note: string,
 *   summary: {annotated: string|null, loading: boolean, error: string},  // annotated_summaries[i]
 *   outline: {markdown: string|null, loading: boolean, error: string},   // markdown_outlines[i]
 *   view: 'original'|'summary'|'outline',                                 // detail_view
 * }} Para
 */

const state = {
  question: '',
  /** @type {Para[]} */ paras: [],
  generating: false,
  addingParagraph: false,
  error: '',
  saliency_filter: /** @type {'all'|'high'} */ ('all'),
  annotation_visibility: false,
  mode: /** @type {'split'|'merged'} */ ('split'),
  /** @type {Set<number>} */ hidden_paragraphs: new Set(),
  /** @type {Set<string>} */ collapsed: new Set(), // `${scope}:${nodeId}`
  /** @type {{scope:string, para:number, id:number}|null} */ selected_node: null,
  /** @type {{kind:'node'|'rel', id:string}|null} */ pinned: null,
  startedAt: 0,
};

const $ = (sel, el = document) => /** @type {HTMLElement} */ (el.querySelector(sel));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function api(op, body) {
  const res = await fetch(`/api/${op}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ---------- derived representations (tool extract / translate) ----------

const parsedOf = (i) => parseParagraph(state.paras[i].annotated, i);
const responseAnnotated = () => state.paras.map((p) => p.annotated).join('\n\n');
const nextId = () => maxEntityId(state.paras.map((p) => p.annotated)) + 1;

/** diagrams_i (before view filters) */
function diagramOf(i) { const p = parsedOf(i); return buildDiagram(p.entities, p.relationships); }

/** summary_* for paragraph i, re-validated against the paragraph's current ids. */
function summaryParsed(i) {
  const s = state.paras[i].summary.annotated;
  if (!s) return null;
  const ids = new Set(parsedOf(i).entities.map((e) => e.id));
  return parseParagraph(sanitizeSummary(s, ids), i);
}

/** Apply view filters: saliency (process 10) and collapse (process 13). */
function viewDiagram(diagram, scope) {
  const d = filterBySaliency(diagram, state.saliency_filter);
  const hiddenNodes = new Set(); const hiddenEdges = new Set(); const collapsed = new Map();
  for (const key of state.collapsed) {
    const [sc, idStr] = key.split(':');
    if (sc !== scope) continue;
    const id = Number(idStr);
    if (!d.nodes.some((n) => n.id === id)) continue;
    const { leafIds, edgeKeys } = collapseLeaves(d, id);
    if (!leafIds.size) continue;
    leafIds.forEach((x) => hiddenNodes.add(x)); edgeKeys.forEach((x) => hiddenEdges.add(x));
    collapsed.set(id, leafIds.size);
  }
  return { diagram: d, hiddenNodes, hiddenEdges, collapsed };
}

// ---------- process 2/3/4: run when a paragraph is completed ----------

/** @param {Para} p */
async function completeParagraph(p) {
  const rev = ++p.rev;
  // process 2: [tool evaluate] -> [tool compose] -> [model modify]~ -> [tool modify]
  const errors = findAnnotationErrors(p.annotated);
  if (errors.length) {
    p.status = 'correcting'; p.note = `Fixing ${errors.length} annotation issue${errors.length > 1 ? 's' : ''}…`; render();
    try {
      const { corrected_sentences } = await api('correct', { annotated_paragraph: p.annotated });
      if (p.rev !== rev) return;
      p.annotated = replaceSentences(p.annotated, corrected_sentences);
      const left = findAnnotationErrors(p.annotated).length;
      p.note = `Corrected ${corrected_sentences.length} sentence${corrected_sentences.length === 1 ? '' : 's'}` + (left ? `; ${left} issue${left > 1 ? 's' : ''} remain` : '');
    } catch (e) {
      if (p.rev !== rev) return;
      p.note = `Annotation correction failed: ${e.message}`;
    }
    p.status = '';
    render();
  } else { p.note = ''; }
  // process 3 and 4 in parallel
  const annotated = p.annotated;
  const plain = parseParagraph(annotated).text;
  p.summary = { annotated: p.summary.annotated, loading: true, error: '' };
  p.outline = { markdown: p.outline.markdown, loading: true, error: '' };
  render();
  const summaryJob = api('summary', { annotated_paragraph: annotated }).then(
    (r) => { if (p.rev === rev) p.summary = { annotated: r.annotated_summary, loading: false, error: '' }; },
    (e) => { if (p.rev === rev) p.summary = { annotated: null, loading: false, error: e.message }; },
  ).finally(render);
  const outlineJob = api('outline', { paragraph: plain }).then(
    (r) => { if (p.rev === rev) p.outline = { markdown: r.markdown_outline, loading: false, error: '' }; },
    (e) => { if (p.rev === rev) p.outline = { markdown: null, loading: false, error: e.message }; },
  ).finally(render);
  await Promise.all([summaryJob, outlineJob]);
}

/** @returns {Para} */
const newPara = (annotated) => ({ annotated, rev: 0, status: '', note: '', summary: { annotated: null, loading: false, error: '' }, outline: { markdown: null, loading: false, error: '' }, view: 'original' });

// ---------- process 1 ----------
async function ask(question) {
  Object.assign(state, { question, paras: [], error: '', generating: true, selected_node: null, pinned: null, startedAt: Date.now() });
  state.collapsed.clear(); state.hidden_paragraphs.clear();
  render();
  try {
    const { annotated_paragraphs } = await api('generate', { question });
    state.generating = false;
    // reveal paragraphs one at a time; each "completes" and starts its own pipeline
    for (const a of annotated_paragraphs) {
      const p = newPara(a);
      state.paras.push(p);
      render();
      completeParagraph(p);
      await new Promise((r) => setTimeout(r, 250));
    }
  } catch (e) {
    state.error = e.message;
  } finally { state.generating = false; render(); }
}

// ---------- process 5 ----------
async function exploreNode(request) {
  const sel = state.selected_node; if (!sel) return;
  const i = sel.para; const p = state.paras[i];
  const parsed = parsedOf(i);
  const ent = parsed.entities.find((e) => e.id === sel.id);
  if (!ent) return;
  const sRange = parsed.sentences.find((s) => ent.start >= s.start && ent.start < s.end) ?? parsed.sentences[0];
  const sentence = parsed.text.slice(sRange.start, sRange.end);
  p.status = 'expanding'; p.note = `${request === 'examples' ? 'Finding examples of' : 'Explaining'} “${ent.text}”…`; render();
  try {
    const { node_expansion } = await api('node', { response: responseAnnotated(), sentence, entity: ent.text, entity_id: sel.id, request, next_id: nextId() });
    p.annotated = appendToParagraph(p.annotated, node_expansion); // [tool compose]
    p.status = ''; p.note = '';
    render();
    completeParagraph(p); // processes 2, 3, 4 continue from process 5
  } catch (e) { p.status = ''; p.note = `Request failed: ${e.message}`; render(); }
}

// ---------- process 6 ----------
async function tellMeMore(i) {
  const p = state.paras[i];
  p.status = 'expanding'; p.note = 'Writing more about this paragraph…'; render();
  try {
    const { additional_sentences } = await api('expand', { response: responseAnnotated(), paragraph: p.annotated, next_id: nextId() });
    p.annotated = appendToParagraph(p.annotated, additional_sentences);
    p.status = ''; p.note = ''; render();
    completeParagraph(p);
  } catch (e) { p.status = ''; p.note = `Request failed: ${e.message}`; render(); }
}

// ---------- process 7 ----------
async function addParagraph() {
  state.addingParagraph = true; render();
  try {
    const { additional_paragraph } = await api('add-paragraph', { question: state.question, response: responseAnnotated(), next_id: nextId() });
    const p = newPara(additional_paragraph);
    state.paras.push(p);
    completeParagraph(p);
  } catch (e) { state.error = e.message; }
  state.addingParagraph = false; render();
}

// ---------- process 14 / 15 ----------
const busy = (p) => p.status === 'correcting' || p.status === 'expanding';

function trimNode() {
  const sel = state.selected_node; if (!sel) return;
  const targets = sel.scope === 'merged' ? state.paras : [state.paras[sel.para]];
  if (targets.some(busy)) return flash('Wait for the pending update of this paragraph to finish.');
  for (const p of targets) {
    p.annotated = trimEntity(p.annotated, sel.id);
    if (p.summary.annotated) p.summary.annotated = trimEntity(p.summary.annotated, sel.id);
  }
  state.selected_node = null; state.pinned = null;
  render();
}

function mergeNodes(source, target) {
  if (source === target) return;
  if (state.paras.some(busy)) return flash('Wait for pending paragraph updates to finish before merging.');
  for (const p of state.paras) {
    p.annotated = mergeEntities(p.annotated, source, target);
    if (p.summary.annotated) p.summary.annotated = mergeEntities(p.summary.annotated, source, target);
  }
  for (const key of [...state.collapsed]) if (key.endsWith(`:${source}`)) state.collapsed.delete(key);
  state.selected_node = null; state.pinned = null;
  flash('Merged two entities into one.');
  render();
}

// ---------- process 8 / 9 / 19: highlighting (tool match + tool modify) ----------

/** current hover: graph_element_selection / text_span_selection / highlighted_paragraph */
const hover = { sel: /** @type {{kind:'node'|'rel', id:string}|null} */ (null), para: /** @type {number|null} */ (null) };

/** @param {{kind:'node'|'rel', id:string}|null} sel */
function applyHighlight(sel, paraHighlight = null) {
  document.querySelectorAll('.hl, .hl-end, .hl-para').forEach((el) => el.classList.remove('hl', 'hl-end', 'hl-para'));
  if (sel?.kind === 'node') {
    // co-references: every span and node with the same entity id, in every text block and diagram
    document.querySelectorAll(`[data-node="${CSS.escape(sel.id)}"]`).forEach((el) => el.classList.add('hl'));
  } else if (sel?.kind === 'rel') {
    document.querySelectorAll(`[data-rel="${CSS.escape(sel.id)}"]`).forEach((el) => el.classList.add('hl'));
    const [s, t] = sel.id.split('>');
    document.querySelectorAll(`[data-node="${s}"], [data-node="${t}"]`).forEach((el) => el.classList.add('hl-end'));
  }
  if (paraHighlight !== null) {
    const ids = new Set(parsedOf(paraHighlight).entities.map((e) => e.id));
    document.querySelectorAll('.merged-diagram [data-node]').forEach((el) => {
      if (ids.has(Number(/** @type {HTMLElement} */ (el).dataset.node))) el.classList.add('hl-para');
    });
  }
}

// ---------- rendering ----------

function renderTextHTML(parsed, para, fadedIds, fadedRels) {
  if (state.annotation_visibility) {
    // process 12: show the raw annotated model output
    const raw = state.paras[para].annotated;
    return esc(raw).replace(/\[([^\[\]]+?)\s*\((\s*\$[^()]*)\)\]/g, (m, shown, body) => {
      const ent = /^\s*\$N(\d+)\s*$/i.exec(body);
      if (ent) return `<span class="tag ent" data-node="${ent[1]}">[${shown} <b>(${body})</b>]</span>`;
      const rel = /^\s*\$R\s*,\s*\$N(\d+)\s*,\s*\$N(\d+)/i.exec(body);
      if (rel) {
        const r = parsed.relationships.find((x) => x.source === Number(rel[1]) && x.target === Number(rel[2]) && x.text === shown.trim());
        return `<span class="tag rel" data-rel="${esc(r?.key ?? '')}">[${shown} <b>(${body})</b>]</span>`;
      }
      return m;
    });
  }
  return segmentParagraph(parsed).map(({ segments }) => {
    const leafOnly = segments.some((s) => s.entity && fadedIds.has(s.entity.id));
    const html = segments.map((s) => {
      if (s.entity) return `<span class="ent${fadedIds.has(s.entity.id) ? ' faded' : ''}" data-node="${s.entity.id}">${esc(s.text)}</span>`;
      if (s.relationship) return `<span class="rel sal-${s.relationship.saliency}${fadedRels.has(s.relationship.key) ? ' faded' : ''}" data-rel="${esc(s.relationship.key)}">${esc(s.text)}</span>`;
      return esc(s.text);
    }).join('');
    return `<span class="sent${leafOnly ? ' dim' : ''}">${html}</span>`;
  }).join(' ');
}

/** @param {string} scope @param {import('./lib/graph.js').Diagram} diagram */
function nodeToolbar(scope, diagram) {
  const sel = state.selected_node;
  if (!sel || sel.scope !== scope) return '';
  const p = state.paras[sel.para];
  const label = parsedOf(sel.para).entities.find((e) => e.id === sel.id)?.text ?? `$N${sel.id}`;
  const isCollapsed = state.collapsed.has(`${scope}:${sel.id}`);
  const leafCount = collapseLeaves(diagram, sel.id).leafIds.size;
  const dis = busy(p) ? 'disabled' : '';
  return `<div class="node-toolbar" role="toolbar">
    <span class="node-name">${esc(label)}</span>
    <button data-action="explain" ${dis} title="Ask the model to explain this concept">Explain</button>
    <button data-action="examples" ${dis} title="Ask the model for examples">Examples</button>
    <button data-action="collapse" ${leafCount || isCollapsed ? '' : 'disabled'} title="${leafCount ? `Hide ${leafCount} leaf node${leafCount > 1 ? 's' : ''}` : 'This node has no leaf nodes'}">${isCollapsed ? 'Expand' : 'Collapse'}</button>
    <button data-action="trim" ${dis} class="danger" title="Remove this entity and its annotations">Trim</button>
    <button data-action="deselect" class="ghost" title="Close">×</button>
  </div>`;
}

function textBlockHTML(i, fadedIds, fadedRels) {
  const p = state.paras[i];
  const parsed = parsedOf(i);
  let body = '';
  if (p.view === 'summary') {
    const sp = summaryParsed(i);
    body = p.summary.loading && !sp ? '<p class="loading">Summarizing…</p>'
      : sp ? `<p class="text">${renderTextHTML(sp, i, fadedIds, fadedRels)}</p>` : `<p class="error">${esc(p.summary.error || 'No summary yet.')}</p>`;
    if (state.annotation_visibility && sp) body = `<p class="text">${esc(p.summary.annotated ?? '')}</p>`;
  } else if (p.view === 'outline') {
    body = p.outline.loading && !p.outline.markdown ? '<p class="loading">Outlining…</p>'
      : p.outline.markdown ? `<div class="outline">${renderMarkdown(p.outline.markdown)}</div>` : `<p class="error">${esc(p.outline.error || 'No outline yet.')}</p>`;
  } else {
    body = `<p class="text">${renderTextHTML(parsed, i, fadedIds, fadedRels)}</p>`;
  }
  const tab = (v, label, ready, loading) => `<button class="tab ${p.view === v ? 'active' : ''}" data-action="view" data-view="${v}" ${ready ? '' : 'disabled'}>${label}${loading ? ' <span class="spin"></span>' : ''}</button>`;
  const errs = findAnnotationErrors(p.annotated).length;
  return `<div class="tabs" role="tablist">
      ${tab('original', 'Original', true, false)}
      ${tab('summary', 'Summary', !!p.summary.annotated, p.summary.loading)}
      ${tab('outline', 'Outline', !!p.outline.markdown, p.outline.loading)}
    </div>
    ${body}
    <div class="para-footer">
      <button class="small" data-action="more" ${busy(p) ? 'disabled' : ''}>Tell me more</button>
      ${p.status ? '<span class="spin"></span>' : ''}<span class="note">${esc(p.note)}</span>
      ${!p.status && errs && !p.note ? `<span class="note warn">${errs} annotation issue${errs > 1 ? 's' : ''}</span>` : ''}
    </div>`;
}

let renderPending = false;
function render() {
  if (drag) { renderPending = true; return; } // don't replace the DOM under a dragged node
  renderPending = false;
  const root = $('#response');
  $('#ask-btn').toggleAttribute('disabled', state.generating);
  document.querySelectorAll('[data-toggle="mode"]').forEach((b) => b.classList.toggle('active', /** @type {HTMLElement} */ (b).dataset.value === state.mode));
  document.querySelectorAll('[data-toggle="saliency"]').forEach((b) => b.classList.toggle('active', /** @type {HTMLElement} */ (b).dataset.value === state.saliency_filter));
  /** @type {HTMLInputElement} */ ($('#annot-toggle')).checked = state.annotation_visibility;
  $('#controls').hidden = !state.paras.length;

  if (state.generating) {
    const s = Math.round((Date.now() - state.startedAt) / 1000);
    root.innerHTML = `<div class="generating"><span class="spin"></span> Generating an annotated answer… <span class="muted">${s}s</span></div>`;
    return;
  }
  if (!state.paras.length) {
    root.innerHTML = state.error ? `<div class="error">${esc(state.error)}</div>` : `<div class="placeholder">Ask a question to get an answer you can read as text and explore as diagrams.</div>`;
    return;
  }

  let html = '';
  if (state.mode === 'split') {
    html = state.paras.map((p, i) => {
      const scope = `p${i}`;
      const useSummary = p.view === 'summary' && summaryParsed(i);
      const base = useSummary ? (() => { const sp = /** @type {any} */ (summaryParsed(i)); return buildDiagram(sp.entities, sp.relationships); })() : diagramOf(i);
      const v = viewDiagram(base, scope);
      const fadedIds = v.hiddenNodes; const fadedRels = v.hiddenEdges;
      return `<section class="block" data-para="${i}">
        <div class="text-col">${textBlockHTML(i, fadedIds, fadedRels)}</div>
        <div class="diagram-col">
          <div class="diagram-head">${useSummary ? 'Simplified diagram' : 'Diagram'} · paragraph ${i + 1}</div>
          ${nodeToolbar(scope, v.diagram)}
          ${renderDiagramSVG(v.diagram, { scope, hiddenNodes: v.hiddenNodes, hiddenEdges: v.hiddenEdges, collapsed: v.collapsed, selected: state.selected_node?.scope === scope ? state.selected_node.id : null })}
        </div>
      </section>`;
    }).join('');
  } else {
    // process 16 / 18: merged diagram over the paragraphs that are not hidden
    const included = state.paras.map((_, i) => i).filter((i) => !state.hidden_paragraphs.has(i));
    const merged = mergeDiagrams(included.map(diagramOf));
    const v = viewDiagram(merged, 'merged');
    const texts = state.paras.map((p, i) => `<section class="block merged-block ${state.hidden_paragraphs.has(i) ? 'excluded' : ''}" data-para="${i}">
        <label class="include"><input type="checkbox" data-action="include" ${state.hidden_paragraphs.has(i) ? '' : 'checked'}> show in diagram</label>
        <div class="text-col">${textBlockHTML(i, v.hiddenNodes, v.hiddenEdges)}</div>
      </section>`).join('');
    html = `<div class="merged-layout">
      <div class="merged-text">${texts}</div>
      <div class="merged-diagram diagram-col">
        <div class="diagram-head">Merged diagram · ${included.length} of ${state.paras.length} paragraphs</div>
        ${nodeToolbar('merged', v.diagram)}
        ${renderDiagramSVG(v.diagram, { scope: 'merged', hiddenNodes: v.hiddenNodes, hiddenEdges: v.hiddenEdges, collapsed: v.collapsed, selected: state.selected_node?.scope === 'merged' ? state.selected_node.id : null })}
      </div>
    </div>`;
  }
  html += `<div class="add-row">
    <button data-action="add-paragraph" ${state.addingParagraph ? 'disabled' : ''}>${state.addingParagraph ? '<span class="spin"></span> Writing a new paragraph…' : '+ Add paragraph'}</button>
    ${state.error ? `<span class="error">${esc(state.error)}</span>` : ''}
  </div>`;
  root.innerHTML = html;
  applyHighlight(hover.sel ?? state.pinned, hover.para); // keep hover highlights across background re-renders
}

let flashTimer = 0;
function flash(msg) {
  const el = $('#flash'); el.textContent = msg; el.hidden = false;
  clearTimeout(flashTimer); flashTimer = window.setTimeout(() => { el.hidden = true; }, 3000);
}

// ---------- events ----------

$('#ask-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = /** @type {HTMLTextAreaElement} */ ($('#question')).value.trim();
  if (q) ask(q);
});
$('#question').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) /** @type {HTMLFormElement} */ ($('#ask-form')).requestSubmit();
});
document.querySelectorAll('.example').forEach((b) => b.addEventListener('click', () => {
  /** @type {HTMLTextAreaElement} */ ($('#question')).value = b.textContent ?? ''; /** @type {HTMLFormElement} */ ($('#ask-form')).requestSubmit();
}));

$('#controls').addEventListener('click', (e) => {
  const b = /** @type {HTMLElement} */ (e.target).closest('[data-toggle]');
  if (!b) return;
  const { toggle, value } = /** @type {HTMLElement} */ (b).dataset;
  if (toggle === 'mode') { state.mode = /** @type {any} */ (value); state.selected_node = null; } // processes 16 / 17
  if (toggle === 'saliency') state.saliency_filter = /** @type {any} */ (value); // process 10
  render();
});
$('#annot-toggle').addEventListener('change', (e) => { state.annotation_visibility = /** @type {HTMLInputElement} */ (e.target).checked; render(); }); // process 12

const root = $('#response');

root.addEventListener('click', (e) => {
  const t = /** @type {HTMLElement} */ (e.target);
  const block = /** @type {HTMLElement|null} */ (t.closest('[data-para]'));
  const i = block ? Number(block.dataset.para) : -1;
  const actionEl = /** @type {HTMLElement|null} */ (t.closest('[data-action]'));
  if (actionEl) {
    const a = actionEl.dataset.action;
    if (a === 'view') { state.paras[i].view = /** @type {any} */ (actionEl.dataset.view); render(); return; } // process 11
    if (a === 'more') { tellMeMore(i); return; } // process 6
    if (a === 'add-paragraph') { addParagraph(); return; } // process 7
    if (a === 'include') { // process 18
      if (/** @type {HTMLInputElement} */ (actionEl).checked) state.hidden_paragraphs.delete(i); else state.hidden_paragraphs.add(i);
      render(); return;
    }
    if (a === 'explain' || a === 'examples') { exploreNode(a); return; } // process 5
    if (a === 'collapse' && state.selected_node) { // process 13
      const key = `${state.selected_node.scope}:${state.selected_node.id}`;
      if (state.collapsed.has(key)) state.collapsed.delete(key); else state.collapsed.add(key);
      render(); return;
    }
    if (a === 'trim') { trimNode(); return; } // process 14
    if (a === 'deselect') { state.selected_node = null; state.pinned = null; render(); return; }
  }
  if (suppressClick) { suppressClick = false; return; }
  const nodeEl = /** @type {HTMLElement|null} */ (t.closest('g.node'));
  if (nodeEl) { // process 5 / 13 / 14: human select on the diagram
    const id = Number(nodeEl.dataset.node); const scope = nodeEl.dataset.scope ?? '';
    const para = scope === 'merged' ? (state.paras.findIndex((_, k) => !state.hidden_paragraphs.has(k) && parsedOf(k).entities.some((en) => en.id === id))) : Number(scope.slice(1));
    const same = state.selected_node?.scope === scope && state.selected_node.id === id;
    state.selected_node = same ? null : { scope, para: Math.max(0, para), id };
    state.pinned = same ? null : { kind: 'node', id: String(id) };
    render(); return;
  }
  const marked = /** @type {HTMLElement|null} */ (t.closest('[data-node], [data-rel]'));
  if (marked) { // processes 8 / 9: pin a selection
    state.pinned = marked.dataset.node ? { kind: 'node', id: marked.dataset.node } : { kind: 'rel', id: marked.dataset.rel ?? '' };
    applyHighlight(state.pinned); return;
  }
  if (state.pinned || state.selected_node) { state.pinned = null; state.selected_node = null; render(); }
});

// hover: process 8 (diagram -> text), 9 (text -> diagram), 19 (paragraph -> merged diagram)
root.addEventListener('mouseover', (e) => {
  if (drag) return;
  const t = /** @type {HTMLElement} */ (e.target);
  const marked = /** @type {HTMLElement|null} */ (t.closest('[data-node], [data-rel]'));
  const block = /** @type {HTMLElement|null} */ (t.closest('.merged-block'));
  const paraHl = state.mode === 'merged' && block ? Number(block.dataset.para) : null;
  hover.sel = marked ? (marked.dataset.node ? { kind: 'node', id: marked.dataset.node } : { kind: 'rel', id: marked.dataset.rel ?? '' }) : null;
  hover.para = paraHl;
  applyHighlight(hover.sel ?? state.pinned, hover.para);
});
root.addEventListener('mouseleave', () => { hover.sel = null; hover.para = null; applyHighlight(state.pinned); });

// drag a node onto another node: process 15 (merge co-referenced entities)
/** @type {{el:SVGGElement, id:number, x0:number, y0:number, base:string, scale:number, moved:boolean}|null} */
let drag = null;
let suppressClick = false;
root.addEventListener('pointerdown', (e) => {
  const el = /** @type {SVGGElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('g.node'));
  if (!el || e.button !== 0) return;
  const svg = /** @type {SVGSVGElement} */ (el.ownerSVGElement);
  const scale = svg.viewBox.baseVal.width / svg.getBoundingClientRect().width;
  drag = { el, id: Number(el.dataset.node), x0: e.clientX, y0: e.clientY, base: el.getAttribute('transform') ?? '', scale, moved: false };
});
window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x0; const dy = e.clientY - drag.y0;
  if (!drag.moved && Math.hypot(dx, dy) < 5) return;
  drag.moved = true;
  drag.el.classList.add('dragging');
  drag.el.setAttribute('transform', `${drag.base} translate(${dx * drag.scale},${dy * drag.scale})`);
  document.querySelectorAll('.drop-target').forEach((x) => x.classList.remove('drop-target'));
  const under = dropTargetAt(e.clientX, e.clientY);
  if (under) under.classList.add('drop-target');
});
window.addEventListener('pointerup', (e) => {
  if (!drag) return;
  const d = drag; drag = null;
  if (!d.moved) { if (renderPending) render(); return; }
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 0);
  const under = dropTargetAt(e.clientX, e.clientY, d.el);
  d.el.classList.remove('dragging');
  d.el.setAttribute('transform', d.base);
  document.querySelectorAll('.drop-target').forEach((x) => x.classList.remove('drop-target'));
  if (under) mergeNodes(d.id, Number(/** @type {HTMLElement} */ (under).dataset.node));
  else if (renderPending) render();
});
function dropTargetAt(x, y, self = drag?.el) {
  for (const el of document.elementsFromPoint(x, y)) {
    const g = el.closest('g.node');
    if (g && g !== self && /** @type {HTMLElement} */ (g).dataset.node !== self?.dataset.node) return g;
  }
  return null;
}

// keep the generating timer ticking
setInterval(() => { if (state.generating) render(); }, 1000);
render();

// exposed for debugging / walkthroughs
Object.assign(window, { systemX: { state, render, splitSentences } });
