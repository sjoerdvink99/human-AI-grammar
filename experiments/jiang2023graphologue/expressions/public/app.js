// @ts-check
// System X front end. Names follow the design's identifiers; comments give the process (P#).
import {
  extract, translateDiagrams, evaluateAnnotations, applyCorrections, filterBySaliency,
  matchGraphElement, matchTextSpan, collapseLeaves, trimEntity, mergeEntities,
  composeMergedDiagram, paragraphNodes, translateOutline, parseParagraph,
} from '/shared/annotation.js';
import { renderDiagram } from '/diagram.js';

const $ = (sel) => /** @type {HTMLElement} */ (document.querySelector(sel));

const NODE_REQUEST_LABELS = { explain: 'Explain more', examples: 'Give examples', related: 'Related concepts' };

const state = {
  question: '',                 // question_1
  annotationRules: '',          // annotation_rules_1
  defaultRules: '',
  version: 0,                   // annotated_paragraphs_N
  annotatedParagraphs: /** @type {string[]} */ ([]),
  ex: extract([]),              // paragraphs, entities, relationships
  diagrams: /** @type {any[]} */ ([]), // diagrams_N (or saliency_filtered_diagrams_1)
  remainingErrors: 0,
  loading: /** @type {string|null} */ (null),
  rowBusy: new Map(),           // p -> message
  annotationVisibility: 'highlighted', // annotation_visibility_1
  saliencyFilter: 'all',        // saliency_filter_1
  detailView: 'full',           // detail_view_1
  highlight: { spans: [], elements: new Set() }, // matching spans / elements (P8, P9)
  selectedKey: /** @type {string|null} */ (null),
  selectedNode: /** @type {{p:number,id:string}|null} */ (null), // selected_node_1
  collapsed: new Map(),         // p -> Set(collapse_node_1)
  mergeSource: /** @type {{p:number,id:string}|null} */ (null), // merge_source_node_1
  merged: false,                // merge_view_request_1 / split_view_request_1
  hiddenParagraphs: new Set(),  // hidden_paragraphs_1*
  hoverParagraph: /** @type {number|null} */ (null), // highlighted_paragraph_1
  summaries: new Map(),         // annotated paragraph -> {annotatedSummary, summary, diagram} | 'loading' | {error}
  outlines: new Map(),          // paragraph -> {markdownOutline, outline} | 'loading' | {error}
};

async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function banner(msg, isError = false) {
  const b = $('#banner');
  b.hidden = !msg;
  b.textContent = msg ?? '';
  b.classList.toggle('error', isError);
}

function clearSelection() {
  state.highlight = { spans: [], elements: new Set() };
  state.selectedKey = null;
  state.selectedNode = null;
  state.mergeSource = null;
}

/**
 * Commit a new version of annotated_paragraphs: [tool extract] + [tool translate],
 * then process 2 ([tool evaluate] -> correction) runs automatically.
 */
async function commitAnnotated(annotatedParagraphs, { evaluate = true } = {}) {
  state.annotatedParagraphs = annotatedParagraphs;
  state.version += 1;
  state.ex = extract(annotatedParagraphs);
  state.collapsed = new Map();
  state.hiddenParagraphs = new Set([...state.hiddenParagraphs].filter((p) => p < annotatedParagraphs.length));
  clearSelection();
  recomputeDiagrams();
  const errors = evaluateAnnotations(annotatedParagraphs); // annotation_errors_1*
  state.remainingErrors = errors.length;
  render();
  if (evaluate && errors.length) await correctAnnotations(errors);
}

/** P2: [tool compose] correction_prompts -> [model modify]~ -> [tool modify] -> extract/translate */
async function correctAnnotations(errors) {
  const version = state.version;
  state.loading = `Correcting ${errors.length} annotation error${errors.length > 1 ? 's' : ''}…`;
  render();
  try {
    const { corrected } = await api('/api/correct', { errors, annotatedParagraphs: state.annotatedParagraphs, annotationRules: state.annotationRules });
    if (state.version !== version) return; // the user changed the text meanwhile
    state.loading = null;
    await commitAnnotated(applyCorrections(state.annotatedParagraphs, corrected), { evaluate: false });
  } catch (e) {
    state.loading = null;
    banner(`Annotation correction failed: ${e.message}`, true);
    render();
  }
}

/** P1/P10: [tool translate] (with [tool select] saliency filter) */
function recomputeDiagrams() {
  const filtered = filterBySaliency(state.ex.relationships, /** @type {any} */ (state.saliencyFilter)); // filtered_relationships_1*
  state.diagrams = translateDiagrams(state.ex, { relationships: filtered, onlyConnected: state.saliencyFilter === 'salient' });
}

// ---------- Process 1: ask ----------
async function ask(question) {
  state.question = question;
  state.summaries.clear();
  state.outlines.clear();
  state.merged = false;
  state.loading = 'Generating an annotated answer…';
  banner(null);
  render();
  try {
    const { annotatedParagraphs } = await api('/api/generate', { question, annotationRules: state.annotationRules });
    state.loading = null;
    state.version = 0;
    await commitAnnotated(annotatedParagraphs);
  } catch (e) {
    state.loading = null;
    banner(e.message, true);
    render();
  }
}

/** Run a model step that rewrites annotated_paragraphs while showing a busy row. */
async function withRowBusy(p, msg, fn) {
  state.rowBusy.set(p, msg);
  render();
  try {
    const next = await fn();
    state.rowBusy.delete(p);
    if (next) await commitAnnotated(next);
  } catch (e) {
    state.rowBusy.delete(p);
    banner(e.message, true);
    render();
  }
}

// ---------- Process 5: expand a node ----------
function expandNode(p, id, request) {
  const label = state.diagrams[p]?.nodes.find((n) => n.id === id)?.label ?? id;
  return withRowBusy(p, `Writing about “${label}”…`, async () => {
    const before = state.annotatedParagraphs;
    const { nodeExpansion } = await api('/api/expand-node', {
      question: state.question, annotatedParagraphs: before, nodeId: id, nodeLabel: label, request, annotationRules: state.annotationRules,
    });
    // [tool compose]: insert node_expansion as a new paragraph right after paragraph p
    return [...before.slice(0, p + 1), nodeExpansion, ...before.slice(p + 1)];
  });
}

// ---------- Process 6: expand a paragraph ----------
function expandParagraph(p) {
  return withRowBusy(p, 'Adding sentences…', async () => {
    const before = state.annotatedParagraphs;
    const { additionalSentences } = await api('/api/expand-paragraph', {
      question: state.question, annotatedParagraphs: before, index: p, annotationRules: state.annotationRules,
    });
    // [tool compose]: append additional_sentences to paragraph p
    return before.map((ap, i) => (i === p ? `${ap} ${additionalSentences}` : ap));
  });
}

// ---------- Process 7: add a paragraph ----------
function addParagraph() {
  const p = state.annotatedParagraphs.length;
  return withRowBusy(p, 'Writing an additional paragraph…', async () => {
    const before = state.annotatedParagraphs;
    const { additionalParagraph } = await api('/api/add-paragraph', {
      question: state.question, annotatedParagraphs: before, annotationRules: state.annotationRules,
    });
    return [...before, additionalParagraph];
  });
}

// ---------- Processes 3 and 4: summaries and outlines (on demand for detail view) ----------
function ensureSummaries() {
  for (const ap of state.annotatedParagraphs) {
    if (state.summaries.has(ap)) continue;
    state.summaries.set(ap, 'loading');
    api('/api/summarize', { annotatedParagraph: ap, annotationRules: state.annotationRules })
      .then(({ annotatedSummary }) => {
        const ex = extract([annotatedSummary]); // summaries_1, summary_entities_1, summary_relationships_1
        state.summaries.set(ap, { annotatedSummary, ex, diagram: translateDiagrams(ex)[0] }); // summary_diagrams_1
      })
      .catch((e) => state.summaries.set(ap, { error: e.message }))
      .finally(render);
  }
}

function ensureOutlines() {
  for (const para of state.ex.paragraphs) {
    if (state.outlines.has(para)) continue;
    state.outlines.set(para, 'loading');
    api('/api/outline', { paragraph: para })
      .then(({ markdownOutline }) => state.outlines.set(para, { markdownOutline, outline: translateOutline(markdownOutline) }))
      .catch((e) => state.outlines.set(para, { error: e.message }))
      .finally(render);
  }
}

// ---------- Interactions on diagrams (P5, P8, P13, P14, P15) ----------
function onNodeClick(p, id) {
  if (state.mergeSource) { // P15: second selection = merge_target_node_1
    const src = state.mergeSource.id;
    state.mergeSource = null;
    if (src !== id) { commitAnnotated(mergeEntities(state.annotatedParagraphs, src, id)); return; }
    render();
    return;
  }
  const key = `n:${id}`;
  if (state.selectedKey === key && state.selectedNode?.p === p) { clearSelection(); render(); return; }
  state.highlight = matchGraphElement(state.ex, { kind: 'node', id }); // P8
  state.selectedKey = key;
  state.selectedNode = { p, id }; // P5 selected_node_1
  render();
}

function onEdgeClick(id) {
  state.highlight = matchGraphElement(state.ex, { kind: 'edge', id }); // P8
  state.selectedKey = `r:${id}`;
  state.selectedNode = null;
  render();
}

function toggleCollapse(p, id) { // P13
  const set = state.collapsed.get(p) ?? new Set();
  if (set.has(id)) set.delete(id); else set.add(id);
  state.collapsed.set(p, set);
  render();
}

/** P13: collapsed_diagrams + deemphasized spans for paragraph p */
function collapseInfo(p) {
  const hiddenNodes = new Set();
  const hiddenEdges = new Set();
  const badges = new Map();
  const spans = [];
  const diagram = state.diagrams[p];
  for (const id of state.collapsed.get(p) ?? []) {
    if (!diagram || hiddenNodes.has(id)) continue;
    const c = collapseLeaves(state.ex, diagram, id);
    c.leaves.forEach((l) => hiddenNodes.add(l));
    c.edgeIds.forEach((e) => hiddenEdges.add(e));
    if (c.leaves.size) badges.set(id, c.leaves.size);
    spans.push(...c.spans);
  }
  return { hiddenNodes, hiddenEdges, badges, spans };
}

// ---------- Text rendering (P9, P12, P13) ----------
const overlaps = (spans, p, s) => spans.some((x) => x.p === p && x.start < s.end && s.start < x.end);

/** annotation_display_paragraphs_1: render one paragraph according to annotation_visibility_1 */
function renderParagraphText(annotated, segments, p, { interactive = true, deemph = [] } = {}) {
  const div = document.createElement('div');
  div.className = `text mode-${state.annotationVisibility}`;
  if (state.annotationVisibility === 'raw') {
    div.classList.add('raw');
    div.textContent = annotated;
    return div;
  }
  for (const s of segments) {
    const span = document.createElement('span');
    span.textContent = s.text;
    if (s.type !== 'text') {
      span.className = `ann ${s.type} ${s.saliency === 'low' ? 'low' : ''}`;
      span.title = s.type === 'entity' ? s.id : s.type === 'relationship' ? `${s.source} → ${s.target} (${s.saliency ?? '?'})` : 'malformed annotation';
    }
    if (interactive && overlaps(state.highlight.spans, p, s) && s.type !== 'text') span.classList.add('hl');
    if (overlaps(deemph, p, s)) span.classList.add('deemph');
    div.appendChild(span);
  }
  if (interactive) {
    // P9: [human select] text_span_selection_1 (drag to select, or click an annotation)
    div.addEventListener('mouseup', () => {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || !div.contains(sel.anchorNode)) return;
      const range = sel.getRangeAt(0);
      const offset = (node, off) => { const r = document.createRange(); r.setStart(div, 0); r.setEnd(node, off); return r.toString().length; };
      const a = offset(range.startContainer, range.startOffset);
      const b = offset(range.endContainer, range.endOffset);
      const m = matchTextSpan(state.ex, { p, start: Math.min(a, b), end: Math.max(a, b) }); // [tool match]
      state.highlight = m;
      state.selectedKey = null;
      state.selectedNode = null;
      render();
    });
  }
  return div;
}

// ---------- Rendering ----------
function render() {
  const main = $('#main');
  const has = state.annotatedParagraphs.length > 0;
  $('#toolbar').hidden = !has;
  /** @type {HTMLButtonElement} */ ($('#ask-btn')).disabled = !!state.loading && !has;
  for (const seg of document.querySelectorAll('.seg')) {
    const name = /** @type {HTMLElement} */ (seg).dataset.name;
    for (const b of seg.querySelectorAll('button')) b.classList.toggle('on', b.dataset.value === state[name]);
  }
  /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll('#detail-view button')]).forEach((b) => { b.disabled = state.merged; });
  $('#merge-toggle').textContent = state.merged ? 'Split diagrams' : 'Merge diagrams';
  $('#status').textContent = has
    ? `v${state.version} · ${new Set(state.ex.entities.map((e) => e.id)).size} entities · ${state.ex.relationships.length} relationships${state.remainingErrors ? ` · ${state.remainingErrors} annotation issue(s) left` : ''}${state.loading ? ` · ${state.loading}` : ''}`
    : '';

  main.innerHTML = '';
  if (!has) {
    const d = document.createElement('div');
    d.className = state.loading ? 'empty-state loading' : 'empty-state';
    d.textContent = state.loading ?? 'Ask a question to get an answer whose paragraphs are each drawn as a diagram of entities and relationships.';
    main.appendChild(d);
    return;
  }
  if (state.detailView === 'summary' && !state.merged) ensureSummaries();
  if (state.detailView === 'outline' && !state.merged) ensureOutlines();
  if (state.merged) renderMerged(main); else renderRows(main);
}

function renderRows(main) {
  state.ex.paragraphs.forEach((para, p) => {
    const row = document.createElement('section');
    row.className = 'row';
    if (state.rowBusy.has(p)) row.classList.add('busy');
    const left = document.createElement('div');
    left.className = 'ptext';
    const right = document.createElement('div');
    right.className = 'dcol';
    const head = document.createElement('div');
    head.className = 'pnum';
    head.textContent = `Paragraph ${p + 1}`;
    left.appendChild(head);
    const collapse = collapseInfo(p);

    // P11: displayed_text_1 + displayed_diagram_1 by detail_view_1
    if (state.detailView === 'summary') {
      const s = state.summaries.get(state.annotatedParagraphs[p]);
      if (!s || s === 'loading') { left.appendChild(loadingEl('Summarizing…')); }
      else if (s.error) left.appendChild(errorEl(s.error));
      else {
        left.appendChild(renderParagraphText(s.annotatedSummary, s.ex.segments[0], p, { interactive: false }));
        right.appendChild(renderDiagram(s.diagram));
      }
    } else {
      if (state.detailView === 'outline') {
        const o = state.outlines.get(para);
        if (!o || o === 'loading') left.appendChild(loadingEl('Outlining…'));
        else if (o.error) left.appendChild(errorEl(o.error));
        else { const pre = document.createElement('pre'); pre.className = 'outline'; pre.textContent = o.outline; left.appendChild(pre); }
      } else {
        left.appendChild(renderParagraphText(state.annotatedParagraphs[p], state.ex.segments[p], p, { deemph: collapse.spans }));
      }
      right.appendChild(renderDiagram(state.diagrams[p], {
        highlight: state.highlight.elements,
        selected: state.selectedNode?.p === p ? state.selectedKey : state.selectedKey?.startsWith('r:') ? state.selectedKey : null,
        hiddenNodes: collapse.hiddenNodes, hiddenEdges: collapse.hiddenEdges, badges: collapse.badges,
        mergeSource: state.mergeSource?.id ?? null,
        onNode: (id) => onNodeClick(p, id),
        onEdge: (id) => onEdgeClick(id),
        onBackground: () => { clearSelection(); render(); },
      }));
      if (state.selectedNode?.p === p) right.appendChild(nodeActions(p, state.selectedNode.id));
      if (state.mergeSource?.p === p) {
        const h = document.createElement('div');
        h.className = 'hint';
        h.textContent = 'Click the node to merge it into (in any diagram), or the same node to cancel.';
        right.appendChild(h);
      }
    }

    if (state.rowBusy.has(p)) left.appendChild(loadingEl(state.rowBusy.get(p)));
    else if (state.detailView === 'full') {
      const acts = document.createElement('div');
      acts.className = 'pactions';
      acts.appendChild(button('＋ Expand paragraph', () => expandParagraph(p), 'Ask the model for more sentences in this paragraph')); // P6
      left.appendChild(acts);
    }
    row.append(left, right);
    main.appendChild(row);
  });
  const n = state.annotatedParagraphs.length;
  if (state.rowBusy.has(n)) main.appendChild(loadingEl(state.rowBusy.get(n)));
  else if (state.detailView === 'full') {
    const b = button('＋ Add a paragraph', () => addParagraph(), 'Continue the answer with another paragraph'); // P7
    b.className = 'add-paragraph';
    main.appendChild(b);
  }
}

/** Node actions shown after [human select] on a node: P5 specify, P13, P14, P15. */
function nodeActions(p, id) {
  const label = state.diagrams[p]?.nodes.find((n) => n.id === id)?.label ?? id;
  const box = document.createElement('div');
  box.className = 'node-actions';
  const b = document.createElement('b');
  b.textContent = label;
  box.appendChild(b);
  for (const [req, text] of Object.entries(NODE_REQUEST_LABELS)) box.appendChild(button(text, () => expandNode(p, id, req))); // node_request_1
  box.appendChild(Object.assign(document.createElement('span'), { className: 'sep' }));
  const collapsed = state.collapsed.get(p)?.has(id);
  box.appendChild(button(collapsed ? 'Show leaves' : 'Collapse leaves', () => toggleCollapse(p, id)));
  box.appendChild(button('Trim', () => commitAnnotated(trimEntity(state.annotatedParagraphs, id)), 'Remove this node and its relationships from the annotations'));
  box.appendChild(button('Merge into…', () => { state.mergeSource = { p, id }; state.selectedNode = null; render(); }));
  return box;
}

/** P16–P19: one merged diagram beside the paragraph list. */
function renderMerged(main) {
  const wrap = document.createElement('div');
  wrap.className = 'merged';
  const list = document.createElement('div');
  list.className = 'plist';
  const dbox = document.createElement('div');
  dbox.className = 'mdiagram';
  const drawMerged = () => {
    const merged = composeMergedDiagram(state.diagrams, state.hiddenParagraphs); // merged_diagram_1 / _2
    const hl = state.hoverParagraph != null ? paragraphNodes(merged, state.hoverParagraph) : new Set(); // paragraph_nodes_1*
    dbox.replaceChildren(renderDiagram(merged, { highlight: hl })); // highlighted_merged_diagram_1
  };
  state.ex.paragraphs.forEach((_, p) => {
    const row = document.createElement('section');
    row.className = 'row';
    if (state.hiddenParagraphs.has(p)) row.classList.add('hidden-p');
    const head = document.createElement('label');
    head.className = 'pnum';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !state.hiddenParagraphs.has(p);
    cb.title = 'Include this paragraph in the merged diagram';
    cb.addEventListener('change', () => { // P18
      if (cb.checked) state.hiddenParagraphs.delete(p); else state.hiddenParagraphs.add(p);
      row.classList.toggle('hidden-p', !cb.checked);
      drawMerged();
    });
    head.append(cb, document.createTextNode(`Paragraph ${p + 1}`));
    row.appendChild(head);
    row.appendChild(renderParagraphText(state.annotatedParagraphs[p], state.ex.segments[p], p, { interactive: false }));
    row.addEventListener('mouseenter', () => { state.hoverParagraph = p; drawMerged(); }); // P19
    row.addEventListener('mouseleave', () => { state.hoverParagraph = null; drawMerged(); });
    list.appendChild(row);
  });
  drawMerged();
  wrap.append(list, dbox);
  main.appendChild(wrap);
}

function button(text, onClick, title) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  if (title) b.title = title;
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return b;
}
function loadingEl(text) { const d = document.createElement('div'); d.className = 'loading'; d.textContent = text; return d; }
function errorEl(text) { const d = document.createElement('div'); d.className = 'loading'; d.style.color = '#d1242f'; d.textContent = `Failed: ${text}`; return d; }

// ---------- Wiring ----------
$('#ask-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = /** @type {HTMLInputElement} */ ($('#question')).value.trim();
  if (q) ask(q);
});
const rulesEl = /** @type {HTMLTextAreaElement} */ ($('#annotation-rules'));
rulesEl.addEventListener('input', () => { state.annotationRules = rulesEl.value; });
$('#rules-reset').addEventListener('click', () => { rulesEl.value = state.annotationRules = state.defaultRules; });

for (const seg of document.querySelectorAll('.seg')) {
  seg.addEventListener('click', (e) => {
    const b = /** @type {HTMLElement} */ (e.target).closest('button');
    if (!b) return;
    const name = /** @type {HTMLElement} */ (seg).dataset.name;
    state[name] = b.dataset.value;
    if (name === 'saliencyFilter') { recomputeDiagrams(); state.collapsed = new Map(); clearSelection(); } // P10
    render();
  });
}
$('#merge-toggle').addEventListener('click', () => { // P16 / P17
  state.merged = !state.merged;
  clearSelection();
  render();
});

fetch('/api/config').then((r) => r.json()).then((cfg) => {
  state.defaultRules = cfg.annotationRules;
  state.annotationRules = cfg.annotationRules;
  rulesEl.value = cfg.annotationRules;
});
render();

// expose for debugging and the walkthrough
// @ts-ignore
window.systemX = { state, commitAnnotated, parseParagraph };
