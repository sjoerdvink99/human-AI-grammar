import {
  uid, walk, findNode, outlineToText, outlineToUnits, insertTopic, composeSlides,
  updateSlideFromCells, reorderSlides, syncOutlineFromSlides, composeSlideFromCells,
} from './tools.js';

// ---------------------------------------------------------------- state
// Names follow the design's identifiers (without version suffix).
const fresh = () => ({
  notebookName: '',
  notebook_cells: [],          // (notebook_cells: artifact multimodal)*
  cell_keywords: [],           // (cell_keywords: artifact language)*  — one list per cell
  keywordsStatus: 'idle',      // idle | loading | done | error
  candidate_topics: null,      // (candidate_topics: artifact language)*
  candidatesStatus: 'idle',
  outline: [],                 // (outline: artifact graph)
  suggestion: null,            // {request: suggestion_request, status, items: suggested_topics, error}
  slide_options: { maxBullets: 4, includeOutputs: true, minRelevance: 0.5, audience: '', scope: 'all' },
  slides: [],                  // (slides: artifact visual)*  — each carries its cell_matches + relevance_scores
  genStatus: '',
  outlineChanged: false,       // outline reorganised since slides were last arranged (process 6)
  activeSlide: null,           // slide whose linked cells are being edited (process 5)
  selectMode: false,           // process 8
  selected_cells: [],          // (selected_cells: selection record)*
  busy: {},                    // per-slide busy flags
});
let S = load() || fresh();

function save() {
  try { localStorage.setItem('systemx', JSON.stringify({ ...S, busy: {}, suggestion: null })); }
  catch { /* quota exceeded with large notebooks: keep working in memory */ }
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem('systemx'));
    if (!s) return null;
    if (s.keywordsStatus === 'loading') s.keywordsStatus = 'error';
    if (s.candidatesStatus === 'loading') s.candidatesStatus = 'error';
    s.genStatus = '';
    return { ...fresh(), ...s };
  } catch { return null; }
}

// ---------------------------------------------------------------- helpers
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function api(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
// Model prompts only need to know that a chart/table exists, not its bytes.
const cellsForModel = () => S.notebook_cells.map((c) => ({ ...c, outputs: c.outputs.map((o) => ({ text: o.text, image: !!o.image, html: !!o.html })) }));
function renderAll() { renderOverview(); renderOutline(); renderOptions(); renderSlides(); save(); }

// ================================================================ Process 1 — Notebook overview
async function openNotebook(name, nb) {
  try {
    const { cells } = await api('/api/notebook', { notebook: nb });
    S = fresh();
    S.notebookName = name;
    S.notebook_cells = cells;
    renderAll();
    extractKeywords();   // [model extract]~ when a notebook is opened
    extractCandidates(); // process 3's [model extract]~ runs ahead so suggestions are fast
  } catch (e) { alert('Could not open notebook: ' + e.message); }
}

async function extractKeywords() {
  S.keywordsStatus = 'loading'; renderOverview();
  try {
    const { keywords } = await api('/api/keywords', { cells: cellsForModel() });
    S.cell_keywords = keywords; S.keywordsStatus = 'done';
  } catch (e) { S.keywordsStatus = 'error'; S.keywordsError = e.message; }
  renderOverview(); save();
}

/** [tool compose]: cells + keywords → overview cards. */
function renderOverview() {
  $('#nb-name').textContent = S.notebookName || 'No notebook open';
  const el = $('#overview');
  const modeBar = $('#mode-bar');
  $('#select-mode').classList.toggle('on', S.selectMode);
  $('#select-mode').disabled = !S.notebook_cells.length;
  const active = S.slides.find((s) => s.id === S.activeSlide);
  if (S.selectMode) {
    modeBar.hidden = false;
    modeBar.innerHTML = `<span>Pick cells for a new slide (${S.selected_cells.length} selected)</span><span class="spacer"></span>
      <button class="btn small primary" data-act="create-from-cells" ${S.selected_cells.length && !S.busy.p8 ? '' : 'disabled'}>${S.busy.p8 ? 'Creating…' : 'Create slide'}</button>
      <button class="btn small ghost" data-act="cancel-select">Cancel</button>`;
  } else if (active) {
    const changed = String(active.cells) !== String(active.generatedFrom);
    modeBar.hidden = false;
    modeBar.innerHTML = `<span>Linking cells to slide <b>${esc(active.title)}</b> — click cards to add/remove</span><span class="spacer"></span>
      <button class="btn small primary" data-act="update-slide" data-id="${active.id}" ${S.busy[active.id] ? 'disabled' : ''}>${S.busy[active.id] ? 'Updating…' : changed ? 'Update slide' : 'Regenerate slide'}</button>
      <button class="btn small ghost" data-act="stop-linking">Done</button>`;
  } else modeBar.hidden = true;

  if (!S.notebook_cells.length) {
    el.innerHTML = `<div class="empty">Open a Jupyter notebook (.ipynb) or load the sample to begin.</div>`;
    return;
  }
  const status = S.keywordsStatus === 'loading' ? '<div class="note">Extracting keywords from each cell…</div>'
    : S.keywordsStatus === 'error' ? `<div class="note err">Keyword extraction failed. <button class="link" data-act="retry-keywords">Retry</button></div>` : '';
  el.innerHTML = status + `<div class="cards">${S.notebook_cells.map((c) => {
    const kws = S.cell_keywords[c.index];
    const linked = active?.cells.includes(c.index);
    const selected = S.selectMode && S.selected_cells.includes(c.index);
    const score = active?.scores?.[c.index];
    const hasChart = c.outputs.some((o) => o.image), hasTable = c.outputs.some((o) => o.html);
    const firstLine = c.source.split('\n').find((l) => l.trim()) || '(empty)';
    return `<div class="card ${c.type} ${linked ? 'linked' : ''} ${selected ? 'selected' : ''} ${(active || S.selectMode) ? 'pickable' : ''}" data-cell="${c.index}">
      <div class="card-head"><span class="badge">${c.type === 'code' ? 'code' : 'md'} ${c.index}</span>
        ${hasChart ? '<span class="badge out" title="has chart">chart</span>' : ''}${hasTable ? '<span class="badge out" title="has table">table</span>' : ''}
        <span class="spacer"></span>
        ${linked && score != null ? `<span class="score" title="relevance score">${score.toFixed(2)}</span>` : ''}
        ${active || S.selectMode ? `<span class="check">${linked || selected ? '✓' : '+'}</span>` : `<button class="link small" data-act="view-cell" data-cell="${c.index}">view</button>`}
      </div>
      <div class="kws">${kws ? kws.map((k) => `<span class="kw">${esc(k)}</span>`).join('') || '<span class="muted small">no keywords</span>'
        : S.keywordsStatus === 'loading' ? '<span class="shimmer"></span><span class="shimmer"></span>' : `<span class="muted small mono">${esc(firstLine.slice(0, 60))}</span>`}</div>
    </div>`;
  }).join('')}</div>`;
}

function viewCell(i) {
  const c = S.notebook_cells[i];
  const d = $('#cell-dialog');
  d.innerHTML = `<div class="dialog-head"><b>Cell ${i} (${c.type})</b><span class="spacer"></span><button class="btn small" data-act="close-dialog">Close</button></div>
    <pre class="src">${esc(c.source)}</pre>
    ${c.outputs.map((o) => o.image ? `<img src="${o.image}" alt="output">` : o.html ? `<div class="table-wrap">${o.html}</div>` : `<pre class="out">${esc(o.text)}</pre>`).join('')}`;
  d.showModal();
}

// ================================================================ Process 2 & 3 — Outline authoring + recommendations
function renderOutline() {
  const el = $('#outline');
  const cs = $('#candidates-status');
  cs.innerHTML = S.candidatesStatus === 'loading' ? 'finding candidate topics…'
    : S.candidatesStatus === 'error' ? `topics failed <button class="link small" data-act="retry-candidates">retry</button>`
    : S.candidate_topics ? `${S.candidate_topics.length} candidate topics` : '';
  if (!S.notebook_cells.length) { el.innerHTML = '<div class="empty">The outline of your presentation goes here.</div>'; return; }
  const rows = [];
  const renderList = (list, level, parentId) => {
    list.forEach((n, i) => {
      rows.push(`<div class="row" draggable="true" data-id="${n.id}" style="--lvl:${level}">
        <span class="grip" title="drag to reorder">⋮⋮</span>
        <input class="title-in lvl${Math.min(level, 2)}" data-id="${n.id}" value="${esc(n.title)}" placeholder="${level ? 'Subtopic' : 'Topic'}" />
        ${S.slides.some((s) => s.id === n.id) ? '<span class="has-slide" title="has a slide">▣</span>' : ''}
        <span class="row-tools">
          <button class="icon" data-act="suggest" data-parent="${n.id}" data-pos="${n.children.length}" title="Suggest subtopics">💡</button>
          <button class="icon" data-act="add-child" data-id="${n.id}" title="Add subtopic">＋</button>
          <button class="icon" data-act="outdent" data-id="${n.id}" title="Outdent" ${level ? '' : 'disabled'}>⇤</button>
          <button class="icon" data-act="indent" data-id="${n.id}" title="Indent" ${i ? '' : 'disabled'}>⇥</button>
          <button class="icon" data-act="del-item" data-id="${n.id}" title="Delete">✕</button>
        </span></div>`);
      if (S.suggestion && S.suggestion.request.parentId === n.id) rows.push(suggestionBox(level + 1));
      renderList(n.children, level + 1, n.id);
    });
  };
  renderList(S.outline, 0, null);
  if (S.suggestion && S.suggestion.request.parentId === null) rows.push(suggestionBox(0));
  el.innerHTML = `<div class="outline-list">${rows.join('') || '<div class="muted small pad">Write the topics of your presentation, or ask for suggestions.</div>'}</div>
    <div class="outline-actions">
      <button class="btn small" data-act="add-root">＋ Topic</button>
      <button class="btn small" data-act="suggest" data-parent="" data-pos="${S.outline.length}">💡 Suggest topics</button>
    </div>
    <div id="outline-warn"></div>`;
  renderOutlineWarn();
}
function renderOutlineWarn() {
  const w = $('#outline-warn'); if (!w) return;
  w.innerHTML = S.outlineChanged && S.slides.length ? `<div class="note warn">Outline changed since the slides were arranged. <button class="btn small primary" data-act="update-slides">Update slides</button></div>` : '';
}

function suggestionBox(level) {
  const sg = S.suggestion;
  const body = sg.status === 'loading' ? '<span class="muted small">Choosing relevant topics…</span>'
    : sg.status === 'error' ? `<span class="err small">${esc(sg.error)}</span> <button class="link small" data-act="retry-suggest">retry</button>`
    : sg.items.length ? sg.items.map((t, i) => `<button class="chip" data-act="choose-topic" data-i="${i}">＋ ${esc(t)}</button>`).join('')
    : '<span class="muted small">No fitting candidates.</span>';
  return `<div class="suggest-box" style="--lvl:${level}"><div class="suggest-head">Suggestions<span class="spacer"></span><button class="link small" data-act="close-suggest">close</button></div>${body}</div>`;
}

async function extractCandidates() {
  S.candidatesStatus = 'loading'; renderOutline();
  try {
    const { candidates } = await api('/api/candidates', { cells: cellsForModel() });
    S.candidate_topics = candidates; S.candidatesStatus = 'done';
  } catch (e) { S.candidatesStatus = 'error'; }
  renderOutline(); save();
  if (S.suggestion?.status === 'waiting') runSuggest();
}

/** [human specify] → suggestion_request; then [model select] → suggested_topics. */
function requestSuggestions(parentId, position) {
  const list = parentId ? findNode(S.outline, parentId).node.children : S.outline;
  const parentPath = parentId ? [...findNode(S.outline, parentId).path, findNode(S.outline, parentId).node.title] : [];
  S.suggestion = {
    request: { parentId, parentPath, position, level: parentPath.length,
      before: list.slice(0, position).map((n) => n.title), after: list.slice(position).map((n) => n.title) },
    status: 'loading', items: [],
  };
  if (!S.candidate_topics) {
    S.suggestion.status = 'waiting';
    if (S.candidatesStatus !== 'loading') extractCandidates();
    renderOutline(); return;
  }
  runSuggest();
}

async function runSuggest() {
  const sg = S.suggestion; if (!sg) return;
  sg.status = 'loading'; renderOutline();
  try {
    const { suggestions } = await api('/api/suggest', { outlineText: outlineToText(S.outline), candidates: S.candidate_topics, request: sg.request });
    const existing = new Set(); walk(S.outline, (n) => existing.add(n.title.trim().toLowerCase()));
    if (S.suggestion !== sg) return;
    sg.items = suggestions.filter((t) => !existing.has(t.toLowerCase()));
    sg.status = 'done';
  } catch (e) { sg.status = 'error'; sg.error = e.message; }
  renderOutline();
}

/** [human select] chosen_topic → [tool modify] insert into outline. */
function chooseTopic(i) {
  const sg = S.suggestion;
  const title = sg.items[i];
  if (!insertTopic(S.outline, sg.request, title)) return;
  sg.items.splice(i, 1);
  sg.request.position += 1;
  sg.request.before.push(title);
  markOutlineChanged();
  renderOutline(); save();
}

function markOutlineChanged() { if (S.slides.length) S.outlineChanged = true; }

function outlineAct(act, id) {
  const f = id && findNode(S.outline, id);
  if (act === 'add-root') S.outline.push({ id: uid(), title: '', children: [] });
  if (act === 'add-child') f.node.children.push({ id: uid(), title: '', children: [] });
  if (act === 'del-item') { f.list.splice(f.index, 1); S.slides = S.slides.filter((s) => findNode(S.outline, s.id)); }
  if (act === 'indent' && f.index > 0) { f.list.splice(f.index, 1); f.list[f.index - 1].children.push(f.node); }
  if (act === 'outdent' && f.parent) {
    const p = findNode(S.outline, f.parent.id);
    f.list.splice(f.index, 1); p.list.splice(p.index + 1, 0, f.node);
  }
  markOutlineChanged();
  renderOutline(); if (act === 'del-item') renderSlides(); save();
  if (act.startsWith('add')) {
    const inputs = document.querySelectorAll('#outline .title-in');
    const target = act === 'add-root' ? inputs[inputs.length - 1] : [...inputs].find((x) => x.dataset.id === f.node.children.at(-1).id);
    target?.focus();
  }
}

// Process 6 — [human modify]: drag items in the Outline Panel.
let dragId = null;
function setupOutlineDnD() {
  const el = $('#outline');
  el.addEventListener('dragstart', (e) => {
    const row = e.target.closest?.('.row'); if (!row) return;
    dragId = row.dataset.id; e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragId); row.classList.add('dragging');
  });
  el.addEventListener('dragover', (e) => {
    const row = e.target.closest('.row'); if (!row || !dragId) return;
    e.preventDefault();
    el.querySelectorAll('.drop-before,.drop-after,.drop-into').forEach((r) => r.classList.remove('drop-before', 'drop-after', 'drop-into'));
    row.classList.add(dropZone(e, row));
  });
  el.addEventListener('dragleave', (e) => e.target.closest?.('.row')?.classList.remove('drop-before', 'drop-after', 'drop-into'));
  el.addEventListener('drop', (e) => {
    const row = e.target.closest('.row'); if (!row || !dragId) return;
    e.preventDefault();
    const zone = dropZone(e, row), targetId = row.dataset.id;
    if (targetId !== dragId) {
      const a = findNode(S.outline, dragId);
      if (!findNode(a.node.children, targetId)) {
        a.list.splice(a.index, 1);
        const b = findNode(S.outline, targetId);
        if (zone === 'drop-into') b.node.children.push(a.node);
        else b.list.splice(b.index + (zone === 'drop-after' ? 1 : 0), 0, a.node);
        markOutlineChanged();
      }
    }
    dragId = null; renderOutline(); save();
  });
  el.addEventListener('dragend', () => { dragId = null; renderOutline(); });
}
function dropZone(e, row) {
  const r = row.getBoundingClientRect();
  const y = (e.clientY - r.top) / r.height;
  if (y < 0.3) return 'drop-before';
  if (y > 0.7 && e.clientX - r.left > 80) return 'drop-into';
  return 'drop-after';
}

/** Process 6 — [tool modify]: rearrange slides to match the revised outline. */
function updateSlidesFromOutline() {
  S.slides = reorderSlides(S.outline, S.slides);
  S.outlineChanged = false;
  renderOutline(); renderSlides(); save();
}

// ================================================================ Process 4 — Generate slides from outline
function renderOptions() {
  const o = S.slide_options;
  $('#slide-options').innerHTML = `
    <label>Bullets per slide <input type="number" name="maxBullets" min="1" max="8" value="${o.maxBullets}"></label>
    <label>Min. relevance for charts/tables <input type="number" name="minRelevance" min="0" max="1" step="0.1" value="${o.minRelevance}"></label>
    <label><input type="checkbox" name="includeOutputs" ${o.includeOutputs ? 'checked' : ''}> Include charts &amp; tables</label>
    <label>Audience <input name="audience" placeholder="e.g. non-technical managers" value="${esc(o.audience)}"></label>
    <label>Generate for <select name="scope"><option value="all" ${o.scope === 'all' ? 'selected' : ''}>all outline items</option><option value="missing" ${o.scope === 'missing' ? 'selected' : ''}>items without slides</option></select></label>
    <button class="btn primary" data-act="generate" ${S.genStatus.endsWith('…') ? 'disabled' : ''}>Generate slides</button>`;
}

function readOptions() {
  const f = new FormData($('#slide-options'));
  S.slide_options = {
    maxBullets: Math.max(1, Math.min(8, Number(f.get('maxBullets')) || 4)),
    minRelevance: Math.max(0, Math.min(1, Number(f.get('minRelevance')) || 0)),
    includeOutputs: f.get('includeOutputs') === 'on',
    audience: String(f.get('audience') || ''),
    scope: f.get('scope') === 'missing' ? 'missing' : 'all',
  };
}

async function generateSlides() {
  readOptions(); // [human specify] slide_options
  const opts = S.slide_options;
  let units = outlineToUnits(S.outline); // [tool translate]
  if (opts.scope === 'missing') units = units.filter((u) => !S.slides.some((s) => s.id === u.id));
  if (!units.length) { setGen('Nothing to generate — the outline is empty or every item has a slide.'); return; }
  if (opts.scope === 'all' && S.slides.length && !confirm('Regenerate all slides? Manual slide edits will be replaced.')) return;
  try {
    setGen(`Matching notebook cells to ${units.length} outline items…`);
    const { matches } = await api('/api/match', { units, cells: cellsForModel() }); // [model match]
    setGen('Writing bullet points…');
    const items = units.map((u) => ({ id: u.id, title: u.title, path: u.path, cells: matches.find((m) => m.unitId === u.id)?.cells.map((c) => c.index) || [] }));
    const { items: bullets } = await api('/api/bullets', { items, cells: cellsForModel(), options: opts }); // [model translate]~
    const newSlides = composeSlides(units, matches, bullets, S.notebook_cells, opts); // [tool compose]
    const keep = opts.scope === 'missing' ? S.slides : [];
    S.slides = reorderSlides(S.outline, [...keep, ...newSlides]);
    S.outlineChanged = false;
    setGen(`Generated ${newSlides.length} slide${newSlides.length === 1 ? '' : 's'}.`);
  } catch (e) { setGen('Generation failed: ' + e.message); }
  renderAll();
}
function setGen(msg) { S.genStatus = msg; $('#gen-status').textContent = msg; renderOptions(); }

// ================================================================ Process 5 — Refine slides through cell selection
function toggleLinkedCell(i) {
  const s = S.slides.find((x) => x.id === S.activeSlide); if (!s) return;
  s.cells = s.cells.includes(i) ? s.cells.filter((c) => c !== i) : [...s.cells, i].sort((a, b) => a - b); // cell_matches_1 → cell_matches_2
  renderOverview(); renderSlides(); save();
}

async function updateSlide(id) {
  const s = S.slides.find((x) => x.id === id); if (!s) return;
  readOptions();
  S.busy[id] = true; renderOverview(); renderSlides();
  try {
    const path = findNode(S.outline, id)?.path || [];
    const { items } = await api('/api/bullets', { items: [{ id, title: s.title, path, cells: s.cells }], cells: cellsForModel(), options: S.slide_options }); // [model translate]~
    const idx = S.slides.findIndex((x) => x.id === id);
    S.slides[idx] = updateSlideFromCells(S.slides[idx], items[0]?.bullets || [], S.notebook_cells, S.slide_options); // [tool modify]
  } catch (e) { alert('Update failed: ' + e.message); }
  delete S.busy[id];
  renderOverview(); renderSlides(); save();
}

function undoUpdate(id) {
  const s = S.slides.find((x) => x.id === id);
  if (!s?.prev) return;
  Object.assign(s, s.prev, { cells: [...s.prev.generatedFrom] }); delete s.prev;
  renderOverview(); renderSlides(); save();
}

// ================================================================ Process 7 — Edit slides, synchronize outline
const LAYOUTS = { side: 'Text | visual', below: 'Visual below', text: 'Text only', visual: 'Visual only' };
function renderSlides() {
  const el = $('#slides');
  $('#gen-status').textContent = S.genStatus;
  if (!S.slides.length) {
    el.innerHTML = `<div class="empty">${S.outline.length ? 'Set the options above and click <b>Generate slides</b>, or select cells in the overview.' : 'Write an outline, then generate slides — or create a slide directly from selected cells.'}</div>`;
    return;
  }
  el.innerHTML = S.slides.map((s, i) => {
    const changed = String(s.cells) !== String(s.generatedFrom);
    const active = S.activeSlide === s.id;
    const showText = s.layout !== 'visual', showVis = s.layout !== 'text' && s.visuals.length;
    return `<article class="slide-wrap ${active ? 'active' : ''}" data-id="${s.id}">
      <div class="slide-tools">
        <span class="muted small">${i + 1}/${S.slides.length}</span>
        <select data-act="layout" data-id="${s.id}" title="Layout">${Object.entries(LAYOUTS).map(([k, v]) => `<option value="${k}" ${s.layout === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <button class="icon" data-act="slide-up" data-id="${s.id}" ${i ? '' : 'disabled'} title="Move up">↑</button>
        <button class="icon" data-act="slide-down" data-id="${s.id}" ${i < S.slides.length - 1 ? '' : 'disabled'} title="Move down">↓</button>
        <button class="icon" data-act="slide-del" data-id="${s.id}" title="Delete slide and outline item">🗑</button>
        <span class="spacer"></span>
        <button class="btn small ${active ? 'on' : ''}" data-act="link-cells" data-id="${s.id}">${active ? 'Linking…' : 'Linked cells'} (${s.cells.length})</button>
        ${changed || active ? `<button class="btn small primary" data-act="update-slide" data-id="${s.id}" ${S.busy[s.id] ? 'disabled' : ''}>${S.busy[s.id] ? 'Updating…' : changed ? 'Update slide' : 'Regenerate'}</button>` : ''}
        ${s.prev ? `<button class="btn small ghost" data-act="undo-update" data-id="${s.id}" title="Restore bullets from before the last update">Undo update</button>` : ''}
      </div>
      <div class="slide layout-${s.layout} ${S.busy[s.id] ? 'busy' : ''}">
        ${s.section ? `<div class="section">${esc(s.section)}</div>` : ''}
        <h3 contenteditable="true" spellcheck="false" data-edit="title" data-id="${s.id}">${esc(s.title)}</h3>
        <div class="slide-body">
          ${showText ? `<ul data-id="${s.id}">${(s.bullets.length ? s.bullets : ['']).map((b, j) => `<li contenteditable="true" data-edit="bullet" data-id="${s.id}" data-j="${j}">${esc(b)}</li>`).join('')}</ul>` : ''}
          ${showVis ? `<div class="visuals">${s.visuals.map((v, j) => `<figure>${v.kind === 'chart' ? `<img src="${v.src}" alt="chart from cell ${v.cell}">` : `<div class="table-wrap">${v.html}</div>`}
            <button class="icon rm" data-act="rm-visual" data-id="${s.id}" data-j="${j}" title="Remove">✕</button><figcaption>cell ${v.cell}</figcaption></figure>`).join('')}</div>` : ''}
        </div>
      </div>
    </article>`;
  }).join('');
}

function slideAct(act, id, j) {
  const i = S.slides.findIndex((s) => s.id === id);
  const s = S.slides[i];
  if (act === 'slide-del') {
    if (!confirm(`Delete slide “${s.title}” and its outline item?`)) return;
    S.slides.splice(i, 1); syncOutlineFromSlides.remove(S.outline, id);
    if (S.activeSlide === id) S.activeSlide = null;
    S.slides = reorderSlides(S.outline, S.slides);
  }
  if (act === 'slide-up' || act === 'slide-down') {
    const nb = S.slides[act === 'slide-up' ? i - 1 : i + 1];
    syncOutlineFromSlides.move(S.outline, id, nb.id, act === 'slide-up' ? 'before' : 'after');
    S.slides = reorderSlides(S.outline, S.slides);
    // If the slide moved with no visible effect (e.g. neighbour was its own child), swap directly.
    if (S.slides.findIndex((x) => x.id === id) === i) {
      const k = act === 'slide-up' ? i - 1 : i + 1;
      [S.slides[i], S.slides[k]] = [S.slides[k], S.slides[i]];
    }
  }
  if (act === 'rm-visual') s.visuals.splice(j, 1);
  if (act === 'link-cells') { S.activeSlide = S.activeSlide === id ? null : id; S.selectMode = false; }
  renderAll();
}

// ================================================================ Process 8 — Slide from selected cells
async function createSlideFromCells() {
  const sel = [...S.selected_cells].sort((a, b) => a - b);
  readOptions();
  S.busy.p8 = true; renderOverview();
  try {
    const tmp = 'new';
    const { items } = await api('/api/bullets', { items: [{ id: tmp, title: '', path: [], cells: sel }], cells: cellsForModel(), options: S.slide_options }); // [model translate]~
    const { outlineItem, slide } = composeSlideFromCells(sel, items[0]?.bullets || [], S.notebook_cells, S.cell_keywords); // [tool compose]
    if (!S.slide_options.includeOutputs) slide.visuals = [];
    S.outline.push(outlineItem);
    S.slides.push(slide);
    S.slides = reorderSlides(S.outline, S.slides);
    S.selectMode = false; S.selected_cells = [];
    setTimeout(() => document.querySelector(`.slide-wrap[data-id="${slide.id}"]`)?.scrollIntoView({ behavior: 'smooth' }), 50);
  } catch (e) { alert('Could not create slide: ' + e.message); }
  delete S.busy.p8;
  renderAll();
}

// ---------------------------------------------------------------- events
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  const card = e.target.closest('.card');
  if (!b && card) {
    const i = Number(card.dataset.cell);
    if (S.selectMode) {
      S.selected_cells = S.selected_cells.includes(i) ? S.selected_cells.filter((x) => x !== i) : [...S.selected_cells, i];
      renderOverview();
    } else if (S.activeSlide) toggleLinkedCell(i);
    else viewCell(i);
    return;
  }
  if (!b || b.tagName === 'SELECT') return;
  const { act, id } = b.dataset;
  if (b.closest('form')) e.preventDefault();
  switch (act) {
    case 'view-cell': return viewCell(Number(b.dataset.cell));
    case 'close-dialog': return $('#cell-dialog').close();
    case 'retry-keywords': return extractKeywords();
    case 'retry-candidates': return extractCandidates();
    case 'suggest': return requestSuggestions(b.dataset.parent || null, Number(b.dataset.pos));
    case 'retry-suggest': return runSuggest();
    case 'close-suggest': S.suggestion = null; return renderOutline();
    case 'choose-topic': return chooseTopic(Number(b.dataset.i));
    case 'add-root': case 'add-child': case 'del-item': case 'indent': case 'outdent': return outlineAct(act, id);
    case 'update-slides': return updateSlidesFromOutline();
    case 'generate': return generateSlides();
    case 'update-slide': return updateSlide(id);
    case 'undo-update': return undoUpdate(id);
    case 'stop-linking': S.activeSlide = null; return renderAll();
    case 'create-from-cells': return createSlideFromCells();
    case 'cancel-select': S.selectMode = false; S.selected_cells = []; return renderOverview();
    default: return slideAct(act, id, Number(b.dataset.j));
  }
});

$('#select-mode').addEventListener('click', () => {
  S.selectMode = !S.selectMode; S.selected_cells = []; S.activeSlide = null;
  renderOverview(); renderSlides();
});

// Outline title edits (process 2 specify / process 6 modify)
$('#outline').addEventListener('input', (e) => {
  if (!e.target.matches('.title-in')) return;
  const f = findNode(S.outline, e.target.dataset.id);
  if (f) { f.node.title = e.target.value; if (S.slides.some((s) => s.id === f.node.id)) S.outlineChanged = true; renderOutlineWarn(); save(); }
});
$('#outline').addEventListener('keydown', (e) => {
  if (e.target.matches('.title-in') && e.key === 'Enter') {
    const f = findNode(S.outline, e.target.dataset.id);
    const node = { id: uid(), title: '', children: [] };
    f.list.splice(f.index + 1, 0, node); markOutlineChanged(); renderOutline(); save();
    document.querySelector(`#outline .title-in[data-id="${node.id}"]`)?.focus();
  }
});

// Slide edits (process 7 human modify) → outline sync (tool modify)
$('#slides').addEventListener('change', (e) => {
  if (e.target.dataset.act === 'layout') {
    S.slides.find((s) => s.id === e.target.dataset.id).layout = e.target.value; renderSlides(); save();
  }
});
$('#slides').addEventListener('focusout', (e) => {
  const t = e.target; const s = t.dataset?.edit && S.slides.find((x) => x.id === t.dataset.id);
  if (!s) return;
  if (t.dataset.edit === 'title') {
    const title = t.textContent.trim();
    if (title && title !== s.title) { s.title = title; syncOutlineFromSlides.title(S.outline, s.id, title); renderOutline(); }
  } else {
    const ul = t.closest('ul');
    s.bullets = [...ul.querySelectorAll('li')].map((li) => li.textContent.trim()).filter(Boolean);
  }
  save();
});
$('#slides').addEventListener('keydown', (e) => {
  const t = e.target;
  if (t.dataset?.edit === 'title' && e.key === 'Enter') { e.preventDefault(); t.blur(); }
  if (t.dataset?.edit === 'bullet' && e.key === 'Enter') {
    e.preventDefault();
    const li = document.createElement('li'); li.contentEditable = 'true'; li.dataset.edit = 'bullet'; li.dataset.id = t.dataset.id;
    t.after(li); li.focus();
  }
  if (t.dataset?.edit === 'bullet' && e.key === 'Backspace' && !t.textContent && t.parentElement.children.length > 1) {
    e.preventDefault(); const prev = t.previousElementSibling || t.nextElementSibling; t.remove(); prev.focus();
  }
});

$('#slide-options').addEventListener('change', () => { readOptions(); save(); });
$('#file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { await openNotebook(f.name, JSON.parse(await f.text())); } catch (err) { alert('Invalid notebook file: ' + err.message); }
  e.target.value = '';
});
$('#load-sample').addEventListener('click', async () => openNotebook('sample.ipynb', await (await fetch('sample.ipynb')).json()));
$('#reset').addEventListener('click', () => { if (confirm('Clear the notebook, outline and slides?')) { S = fresh(); localStorage.removeItem('systemx'); renderAll(); } });

setupOutlineDnD();
renderAll();
// Resume interrupted extractions after a reload.
if (S.notebook_cells.length && S.keywordsStatus === 'error' && !S.cell_keywords.length) extractKeywords();
if (S.notebook_cells.length && !S.candidate_topics && S.candidatesStatus !== 'loading') extractCandidates();
