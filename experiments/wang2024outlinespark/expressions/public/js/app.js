// System X — UI and orchestration. Each handler is labelled with the design step it implements.
import * as T from './tools.js';

// ---------------- application state (named after design identifiers) ----------------
const STORAGE_KEY = 'system-x-state-v1';
const initial = () => ({
  notebookName: '',
  notebook_cells: [],
  cell_keywords: {},
  outline: T.emptyOutline(),
  candidate_topics: [],
  suggestion_request: { positionId: 'root', focus: '', count: 3 },
  suggested_topics: [],
  used_topics: [],
  slide_options: { style: 'concise', maxBullets: 4, audience: '' },
  slides: [],
  activeSlideId: null,
  selected_cells: [],
});
let state = load() || initial();
const busy = {}; // operation -> label
let lastError = '';

function load() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { return null; }
}
function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* quota: keep in memory only */ }
}

// ---------------- helpers ----------------
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const cellById = (id) => state.notebook_cells.find((c) => c.id === id);
const activeSlide = () => state.slides.find((s) => s.id === state.activeSlideId);

async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function run(key, label, fn) {
  if (busy[key]) return;
  busy[key] = label;
  lastError = '';
  renderStatus();
  renderButtons();
  try {
    return await fn();
  } catch (e) {
    lastError = `${label} failed: ${e.message}`;
    console.error(e);
  } finally {
    delete busy[key];
    save();
    renderAll();
  }
}

function md(src) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>').replace(/`(.+?)`/g, '<code>$1</code>');
  return src.split(/\n{2,}/).map((block) => {
    const h = block.match(/^(#{1,6})\s+(.*)/);
    if (h) return `<h${Math.min(3, h[1].length)}>${inline(h[2])}</h${Math.min(3, h[1].length)}>`;
    if (/^\s*[-*]\s/.test(block)) return `<ul>${block.split('\n').map((l) => `<li>${inline(l.replace(/^\s*[-*]\s/, ''))}</li>`).join('')}</ul>`;
    return `<p>${inline(block).replace(/\n/g, '<br>')}</p>`;
  }).join('');
}

function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,iframe,object,embed,link').forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((n) => [...n.attributes].forEach((a) => { if (/^on/i.test(a.name) || /javascript:/i.test(a.value)) n.removeAttribute(a.name); }));
  return doc.body.innerHTML;
}

// =====================================================================================
// Process 1 — notebook_cells -> [model extract]~ -> cell_keywords -> [tool compose] -> notebook_overview
// =====================================================================================
function loadNotebook(json, name) {
  const cells = T.parseNotebook(json);
  state = { ...initial(), notebookName: name, notebook_cells: cells };
  save();
  renderAll();
  extractKeywords();
}

function extractKeywords() {
  if (!state.notebook_cells.length) return;
  return run('keywords', 'Extracting cell keywords', async () => {
    const { keywords } = await api('/api/keywords', { cells: T.cellsForModel(state.notebook_cells) });
    state.cell_keywords = keywords;
  });
}

function renderOverview() {
  const el = $('#overview');
  if (!state.notebook_cells.length) { el.innerHTML = '<div class="empty">Open a notebook to begin.</div>'; return; }
  const s = activeSlide();
  const highlighted = {};
  for (const m of s?.cellMatches || []) highlighted[m.cellId] = m.score ?? 1;
  // [tool compose] notebook_overview from notebook_cells + cell_keywords
  el.innerHTML = T.composeNotebookOverview(state.notebook_cells, state.cell_keywords, {
    selected: state.selected_cells, highlighted, width: Math.max(280, el.clientWidth - 10),
  }) + `<div class="legend"><span><i style="background:#3b6fd8"></i>code</span><span><i style="background:#9aa3b2"></i>markdown</span><span><i style="background:#e0559a;border-radius:50%"></i>figure</span><span><i style="background:#8e6bd8"></i>table</span><span>click: jump · shift/⌘-click: select</span></div>`;
}

// =====================================================================================
// Process 8 — [human select] cells in overview -> [model translate]~ -> [tool compose] outline_item + slide
// =====================================================================================
function toggleCellSelection(id) {
  const set = new Set(state.selected_cells);
  set.has(id) ? set.delete(id) : set.add(id);
  state.selected_cells = state.notebook_cells.map((c) => c.id).filter((x) => set.has(x));
  save();
  renderOverview(); renderCells(); renderSelectionBar();
}

function slideFromSelection() {
  const ids = [...state.selected_cells];
  if (!ids.length) return;
  return run('fromCells', 'Writing a slide from the selected cells', async () => {
    const cells = T.cellsForModel(ids.map(cellById));
    const { title, bullets } = await api('/api/bullets', { cells, options: state.slide_options });
    const r = T.composeSlideFromCells(state.outline, state.slides, ids, { title, bullets }, state.notebook_cells);
    state.outline = r.outline;
    state.slides = r.slides;
    state.activeSlideId = r.slide.id;
    state.selected_cells = [];
  });
}

function renderSelectionBar() {
  const el = $('#selection-bar');
  const n = state.selected_cells.length;
  el.hidden = n === 0;
  if (!n) return;
  el.innerHTML = `<b>${n}</b> cell${n > 1 ? 's' : ''} selected
    <button class="btn small" data-act="from-cells" ${busy.fromCells ? 'disabled' : ''}>${busy.fromCells ? '<span class="spinner"></span> Writing…' : 'Make slide from selection'}</button>
    <button class="btn small ghost" data-act="clear-sel">Clear</button>`;
}

// ---------------- notebook cells view (+ Process 5 match editing) ----------------
function renderCells() {
  const el = $('#cells');
  const s = activeSlide();
  const matchMap = new Map((s?.cellMatches || []).map((m) => [m.cellId, m]));
  const sel = new Set(state.selected_cells);
  el.innerHTML = state.notebook_cells.map((c) => {
    const m = matchMap.get(c.id);
    const outs = c.outputs.map((o) => {
      if (o.kind === 'image') return `<img src="${T.imageSrc(o)}" alt="figure output" />`;
      if (o.kind === 'html') return `<div class="html">${sanitizeHtml(o.data)}</div>`;
      return `<pre>${esc(o.data.length > 3000 ? o.data.slice(0, 3000) + '\n…' : o.data)}</pre>`;
    }).join('');
    const matchCtl = s
      ? `<button class="icon match-toggle" data-act="toggle-match" data-id="${c.id}" title="${m ? 'Remove this cell from' : 'Add this cell to'} the active slide">${m ? '− from slide' : '＋ to slide'}</button>`
      : '';
    return `<div class="cell${sel.has(c.id) ? ' selected' : ''}${m ? ' matched' : ''}" id="cell-${c.id}">
      <div class="cell-head">
        <input type="checkbox" data-act="select-cell" data-id="${c.id}" ${sel.has(c.id) ? 'checked' : ''} title="Select for a new slide" />
        <span>[${c.index + 1}] ${c.type}</span>
        ${state.cell_keywords[c.id] ? `<span class="kw">${esc(state.cell_keywords[c.id])}</span>` : ''}
        <span class="grow"></span>
        ${m ? `<span title="relevance to active slide${m.score == null ? ' (added by you)' : ''}"><span class="relbar"><b style="width:${Math.round((m.score ?? 1) * 100)}%"></b></span></span>` : ''}
        ${matchCtl}
      </div>
      ${c.type === 'markdown' ? `<div class="md">${md(c.source)}</div>` : `<pre><code>${esc(c.source)}</code></pre>`}
      ${outs ? `<div class="out">${outs}</div>` : ''}
    </div>`;
  }).join('');
}

// Process 5 — [human modify] cell_matches_1 -> cell_matches_2
function toggleMatch(cellId) {
  const s = activeSlide();
  if (!s) return;
  const has = s.cellMatches.some((m) => m.cellId === cellId);
  const cellMatches = has ? s.cellMatches.filter((m) => m.cellId !== cellId) : [...s.cellMatches, { cellId, score: null }];
  state.slides = state.slides.map((x) => (x.id === s.id ? { ...x, cellMatches, stale: true } : x));
  save();
  renderAll();
}

// Process 5 — [model translate]~ cell_matches_2 -> bullet_points_2 -> [tool modify] slides_2
function regenerateSlide(slideId) {
  const s = state.slides.find((x) => x.id === slideId);
  if (!s) return;
  return run(`slide-${slideId}`, `Rewriting “${s.title}”`, async () => {
    let slide = s;
    if (!slide.cellMatches.length) {
      // a slide added through the outline (process 6) has no cells yet: run the process-4 matching for this unit
      const unit = T.translateOutlineToUnits(state.outline).find((u) => u.outlineNodeId === s.outlineNodeId);
      if (!unit) throw new Error('slide is not linked to an outline item');
      const { matches } = await api('/api/match', { cells: T.cellsForModel(state.notebook_cells), outline: state.outline, units: [unit] });
      slide = { ...slide, cellMatches: matches[unit.unitId] || [] };
      if (!slide.cellMatches.length) throw new Error('no matching cells found; add cells with “＋ to slide”');
    }
    const unit = T.translateOutlineToUnits(state.outline).find((u) => u.outlineNodeId === s.outlineNodeId);
    const cells = T.cellsForModel(slide.cellMatches.map((m) => cellById(m.cellId)).filter(Boolean));
    const { bullets } = await api('/api/bullets', { cells, title: slide.title, path: unit?.path, options: state.slide_options });
    state.slides = state.slides.map((x) => (x.id === s.id ? { ...x, cellMatches: slide.cellMatches } : x));
    state.slides = T.updateSlideBullets(state.slides, s.id, bullets, state.notebook_cells);
  });
}

// =====================================================================================
// Process 2 / 6 — [human specify|modify] outline (-> [tool modify] slides when a deck exists)
// =====================================================================================
function commitOutline(next) {
  state.outline = next;
  if (state.slides.length) state.slides = T.syncSlidesFromOutline(state.outline, state.slides); // process 6 [tool modify]
  save();
  renderAll();
}

function outlineAction(act, id, value) {
  const next = T.cloneOutline(state.outline);
  const found = T.findNode(next, id);
  if (!found && act !== 'add-root') return;
  const { node, parent } = found || {};
  const siblings = parent?.children;
  const i = siblings ? siblings.indexOf(node) : -1;
  switch (act) {
    case 'rename': if (!value.trim()) return renderOutline(); node.title = value.trim(); break;
    case 'add-child': node.children.push(T.newNode('New point')); break;
    case 'delete': siblings.splice(i, 1); break;
    case 'up': if (i > 0) [siblings[i - 1], siblings[i]] = [siblings[i], siblings[i - 1]]; break;
    case 'down': if (i < siblings.length - 1) [siblings[i + 1], siblings[i]] = [siblings[i], siblings[i + 1]]; break;
    case 'indent': if (i > 0 && !node.children.length) { siblings.splice(i, 1); siblings[i - 1].children.push(node); } break;
    case 'outdent': {
      const gp = T.findNode(next, parent.id)?.parent;
      if (!gp) return;
      siblings.splice(i, 1);
      gp.children.splice(gp.children.indexOf(parent) + 1, 0, node);
      break;
    }
    default: return;
  }
  commitOutline(next);
}

function renderOutline() {
  const el = $('#outline');
  const activeNode = activeSlide()?.outlineNodeId;
  const renderNodes = (nodes, level) => `<ul>${nodes.map((n) => `<li>
    <div class="onode level-${level}${n.id === activeNode ? ' active' : ''}" data-id="${n.id}">
      <input value="${esc(n.title)}" data-act="rename" data-id="${n.id}" />
      <span class="tools">
        <button class="icon" data-act="up" data-id="${n.id}" title="Move up">↑</button>
        <button class="icon" data-act="down" data-id="${n.id}" title="Move down">↓</button>
        ${level === 0 ? `<button class="icon" data-act="indent" data-id="${n.id}" title="Make sub-point of previous section">→</button><button class="icon" data-act="add-child" data-id="${n.id}" title="Add sub-point">＋</button>` : `<button class="icon" data-act="outdent" data-id="${n.id}" title="Make a section">←</button>`}
        <button class="icon" data-act="delete" data-id="${n.id}" title="Delete">✕</button>
      </span>
    </div>
    ${n.children.length ? renderNodes(n.children, level + 1) : ''}
  </li>`).join('')}</ul>`;
  el.innerHTML = state.outline.children.length
    ? renderNodes(state.outline.children, 0)
    : '<div class="empty">No outline yet. Add sections below, or ask for topic suggestions.</div>';
}

// =====================================================================================
// Process 3 — [model extract]~ candidate_topics -> [human specify] suggestion_request
//   -> [model select] suggested_topics -> [human select] chosen_topic -> [tool modify] outline (loop)
// =====================================================================================
function extractCandidates() {
  return run('candidates', 'Finding candidate topics', async () => {
    const { candidates } = await api('/api/topics/candidates', { cells: T.cellsForModel(state.notebook_cells), outline: state.outline });
    state.candidate_topics = candidates;
    state.suggested_topics = [];
    state.used_topics = [];
  });
}

function requestSuggestions() {
  const r = state.suggestion_request;
  const pos = r.positionId !== 'root' ? T.findNode(state.outline, r.positionId)?.node : null;
  return run('select', 'Choosing topics for your request', async () => {
    const available = state.candidate_topics.filter((t) => !state.used_topics.includes(t));
    if (!available.length) throw new Error('all candidate topics are used — find new topics');
    const { suggested } = await api('/api/topics/select', {
      cells: T.cellsForModel(state.notebook_cells), outline: state.outline, candidates: available,
      request: { positionTitle: pos?.title || '', focus: r.focus, count: r.count },
    });
    state.suggested_topics = suggested;
    if (!suggested.length) lastError = 'No candidate fits this request. Try another focus.';
  });
}

function chooseTopic(topic) {
  // [human select] chosen_topic -> [tool modify] outline; back to the outline state for another round
  const pos = state.suggestion_request.positionId;
  const next = T.insertTopic(state.outline, topic, T.findNode(state.outline, pos) ? pos : 'root');
  state.used_topics = [...state.used_topics, topic];
  state.suggested_topics = state.suggested_topics.filter((t) => t !== topic);
  commitOutline(next);
}

function renderTopics() {
  const el = $('#topics');
  if (!state.notebook_cells.length) { el.innerHTML = '<p class="hint">Open a notebook first.</p>'; return; }
  const r = state.suggestion_request;
  const sections = state.outline.children;
  el.innerHTML = `
    <button class="btn small ghost" data-act="candidates" ${busy.candidates ? 'disabled' : ''}>${busy.candidates ? '<span class="spinner"></span> Reading notebook…' : state.candidate_topics.length ? '↻ Find topics again' : 'Find topics in notebook'}</button>
    ${state.candidate_topics.length ? `
      <div class="subhead">Candidate topics</div>
      <div class="chips">${state.candidate_topics.map((t) => `<span class="chip${state.used_topics.includes(t) ? ' used' : ''}">${esc(t)}</span>`).join('')}</div>
      <form class="request" id="request-form">
        <label>Add a topic
          <select name="positionId">
            <option value="root">as a new section</option>
            ${sections.map((s) => `<option value="${s.id}" ${r.positionId === s.id ? 'selected' : ''}>under “${esc(s.title)}”</option>`).join('')}
          </select>
        </label>
        <label>Focus (optional) <input name="focus" value="${esc(r.focus)}" placeholder="e.g. results, data cleaning…" /></label>
        <label>How many suggestions <input name="count" type="number" min="1" max="5" value="${r.count}" /></label>
        <button class="btn small" type="submit" ${busy.select ? 'disabled' : ''}>${busy.select ? '<span class="spinner"></span> Choosing…' : 'Suggest topics'}</button>
      </form>
      ${state.suggested_topics.length ? `<div class="subhead">Suggested — click one to add it to the outline</div>
        <div class="chips">${state.suggested_topics.map((t) => `<button class="chip suggested" data-act="choose-topic" data-topic="${esc(t)}">＋ ${esc(t)}</button>`).join('')}</div>` : ''}
    ` : ''}`;
}

// =====================================================================================
// Process 4 — [human specify] slide_options -> [tool translate] outline_units -> [model match]
//   cell_matches + relevance_scores -> [model translate]~ bullet_points -> [tool compose] slides
// =====================================================================================
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

function generateSlides() {
  const units = T.translateOutlineToUnits(state.outline); // [tool translate]
  if (!units.length) { lastError = 'The outline is empty — add sections first.'; return renderStatus(); }
  if (state.slides.length && !confirm('Replace the current slides with a new deck generated from the outline?')) return;
  return run('generate', 'Generating slides', async () => {
    const cells = T.cellsForModel(state.notebook_cells);
    busy.generate = 'Matching cells to outline items';
    renderStatus();
    const { matches } = await api('/api/match', { cells, outline: state.outline, units }); // [model match]
    let done = 0;
    const bulletsByUnit = {};
    await mapLimit(units, 4, async (u) => { // [model translate]~
      const unitCells = (matches[u.unitId] || []).map((m) => cells.find((c) => c.id === m.cellId));
      try {
        bulletsByUnit[u.unitId] = unitCells.length
          ? (await api('/api/bullets', { cells: unitCells, title: u.title, path: u.path, options: state.slide_options })).bullets
          : [];
      } catch (e) {
        bulletsByUnit[u.unitId] = [];
        console.warn('bullets failed for', u.title, e);
      }
      busy.generate = `Writing slides (${++done}/${units.length})`;
      renderStatus();
    });
    state.slides = T.composeSlides(units, matches, bulletsByUnit, state.notebook_cells) // [tool compose]
      .map((s) => ({ ...s, stale: !s.bullets.length }));
    state.activeSlideId = state.slides[0]?.id || null;
  });
}

// =====================================================================================
// Process 7 — [human modify] slides -> [tool modify] outline
// =====================================================================================
function commitSlides(next) {
  state.slides = next;
  state.outline = T.syncOutlineFromSlides(state.outline, state.slides);
  save();
  renderAll();
}

function slideAction(act, id) {
  const i = state.slides.findIndex((s) => s.id === id);
  if (i < 0) return;
  const next = [...state.slides];
  if (act === 'slide-up' && i > 0) [next[i - 1], next[i]] = [next[i], next[i - 1]];
  else if (act === 'slide-down' && i < next.length - 1) [next[i + 1], next[i]] = [next[i], next[i + 1]];
  else if (act === 'slide-delete') { next.splice(i, 1); if (state.activeSlideId === id) state.activeSlideId = null; }
  else return;
  commitSlides(next);
}

function editSlideText(id, field, el) {
  const s = state.slides.find((x) => x.id === id);
  if (!s) return;
  if (field === 'title') {
    const title = el.textContent.trim();
    if (!title || title === s.title) { el.textContent = s.title; return; }
    commitSlides(state.slides.map((x) => (x.id === id ? { ...x, title } : x)));
  } else {
    const bullets = [...el.querySelectorAll('li')].map((li) => li.textContent.trim()).filter(Boolean);
    const plain = bullets.length ? bullets : el.textContent.split('\n').map((t) => t.trim()).filter(Boolean);
    if (JSON.stringify(plain) === JSON.stringify(s.bullets)) return;
    commitSlides(state.slides.map((x) => (x.id === id ? { ...x, bullets: plain } : x)));
  }
}

function renderSlides() {
  const el = $('#slides');
  $('#slide-count').textContent = state.slides.length ? `${state.slides.length} slides` : '';
  if (!state.slides.length) {
    el.innerHTML = '<div class="empty">No slides yet. Build an outline and press “Generate slides”, or select cells in the notebook and make a slide from them.</div>';
    return;
  }
  el.innerHTML = state.slides.map((s, i) => {
    const active = s.id === state.activeSlideId;
    const working = busy[`slide-${s.id}`];
    return `<div>
      <div class="slide-wrap">
        <div class="slide-num">${i + 1}
          <button class="icon" data-act="slide-up" data-id="${s.id}" title="Move up">↑</button>
          <button class="icon" data-act="slide-down" data-id="${s.id}" title="Move down">↓</button>
          <button class="icon" data-act="slide-delete" data-id="${s.id}" title="Delete slide">✕</button>
        </div>
        <div class="slide${active ? ' active' : ''}${s.stale ? ' stale' : ''}" data-act="activate" data-id="${s.id}">
          <div class="section">${esc(s.section)}</div>
          <h3 contenteditable="true" spellcheck="false" data-edit="title" data-id="${s.id}">${esc(s.title)}</h3>
          <div class="body">
            <ul contenteditable="true" data-edit="bullets" data-id="${s.id}">${(s.bullets.length ? s.bullets : ['']).map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
            ${s.figure ? `<div class="figure"><img src="${T.imageSrc(s.figure)}" alt="figure from cell ${s.figure.cellId}" /></div>` : ''}
          </div>
        </div>
      </div>
      ${active ? `<div class="slide-actions">
        <span class="refs">Cells: ${s.cellMatches.length ? s.cellMatches.map((m) => `<span title="relevance ${m.score == null ? 'added by you' : m.score.toFixed(2)}">[${cellById(m.cellId)?.index + 1}]</span>`).join('') : 'none'}</span>
        <button class="btn small ${s.stale ? '' : 'ghost'}" data-act="regenerate" data-id="${s.id}" ${working ? 'disabled' : ''}>${working ? '<span class="spinner"></span> Writing…' : s.cellMatches.length ? '↻ Rewrite from linked cells' : 'Find cells & write'}</button>
        <span>Toggle cells with “＋ to slide” in the notebook.</span>
      </div>` : ''}
    </div>`;
  }).join('');
}

// ---------------- status / render ----------------
function renderStatus() {
  const labels = Object.values(busy);
  $('#status').innerHTML = [
    state.notebookName ? `<span>${esc(state.notebookName)} · ${state.notebook_cells.length} cells</span>` : '',
    ...labels.map((l) => `<span><span class="spinner"></span> ${esc(l)}…</span>`),
    lastError ? `<span class="err">${esc(lastError)}</span>` : '',
  ].join('');
}

function renderButtons() {
  $('#generate').disabled = !!busy.generate || !state.notebook_cells.length;
  $('#generate').innerHTML = busy.generate ? '<span class="spinner"></span> Generating…' : (state.slides.length ? 'Regenerate slides from outline' : 'Generate slides from outline');
  $('#re-keywords').disabled = !!busy.keywords || !state.notebook_cells.length;
}

function renderOptions() {
  const f = $('#slide-options');
  for (const [k, v] of Object.entries(state.slide_options)) if (f.elements[k]) f.elements[k].value = v;
}

function renderAll() {
  renderStatus(); renderOverview(); renderSelectionBar(); renderCells();
  renderOutline(); renderTopics(); renderSlides(); renderButtons();
}

// ---------------- event wiring ----------------
$('#file-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try { loadNotebook(JSON.parse(await file.text()), file.name); } catch (err) { lastError = err.message; renderStatus(); }
  e.target.value = '';
});
$('#load-sample').addEventListener('click', async () => {
  const res = await fetch('/samples/sales_analysis.ipynb');
  loadNotebook(await res.json(), 'sales_analysis.ipynb');
});
$('#reset').addEventListener('click', () => { if (confirm('Clear the notebook, outline and slides?')) { state = initial(); save(); renderAll(); } });
$('#re-keywords').addEventListener('click', extractKeywords);

$('#overview').addEventListener('click', (e) => {
  const row = e.target.closest('[data-cell-id]');
  if (!row) return;
  const id = row.dataset.cellId;
  if (e.shiftKey || e.metaKey || e.ctrlKey) toggleCellSelection(id); // process 8 [human select]
  else document.getElementById(`cell-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
});

document.body.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act]');
  if (!t) return;
  const { act, id } = t.dataset;
  if (act === 'select-cell') return toggleCellSelection(id);
  if (act === 'from-cells') return slideFromSelection();
  if (act === 'clear-sel') { state.selected_cells = []; save(); return renderAll(); }
  if (act === 'toggle-match') return toggleMatch(id);
  if (act === 'candidates') return extractCandidates();
  if (act === 'choose-topic') return chooseTopic(t.dataset.topic);
  if (act === 'regenerate') return regenerateSlide(id);
  if (['up', 'down', 'delete', 'add-child', 'indent', 'outdent'].includes(act)) return outlineAction(act, id);
  if (act.startsWith('slide-')) return slideAction(act, id);
  if (act === 'activate' && !e.target.closest('[contenteditable]:focus') && state.activeSlideId !== id) {
    state.activeSlideId = id; save(); renderAll();
  }
});
document.body.addEventListener('focusin', (e) => {
  const t = e.target.closest('[data-edit]');
  if (t && state.activeSlideId !== t.dataset.id) {
    state.activeSlideId = t.dataset.id; save();
    renderOverview(); renderCells(); renderOutline();
  }
});

$('#outline').addEventListener('change', (e) => {
  if (e.target.dataset.act === 'rename') outlineAction('rename', e.target.dataset.id, e.target.value);
});
$('#outline').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.dataset.act === 'rename') e.target.blur();
});
const addSection = () => {
  const input = $('#new-section');
  const title = input.value.trim();
  if (!title) return;
  const next = T.cloneOutline(state.outline);
  next.children.push(T.newNode(title));
  input.value = '';
  commitOutline(next);
  $('#new-section').focus();
};
$('#add-section').addEventListener('click', addSection);
$('#new-section').addEventListener('keydown', (e) => { if (e.key === 'Enter') addSection(); });

$('#topics').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  state.suggestion_request = { positionId: f.positionId.value, focus: f.focus.value.trim(), count: Number(f.count.value) || 3 };
  requestSuggestions();
});

$('#slide-options').addEventListener('change', (e) => {
  const f = e.currentTarget.elements;
  state.slide_options = { style: f.style.value, maxBullets: Number(f.maxBullets.value) || 4, audience: f.audience.value.trim() };
  save();
});
$('#slide-options').addEventListener('submit', (e) => { e.preventDefault(); generateSlides(); });

$('#slides').addEventListener('focusout', (e) => {
  const t = e.target.closest('[data-edit]');
  if (t) editSlideText(t.dataset.id, t.dataset.edit, t);
});
$('#slides').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.dataset.edit === 'title') { e.preventDefault(); e.target.blur(); }
  if (e.key === 'Escape') e.target.blur();
});
window.addEventListener('resize', renderOverview);

renderOptions();
renderAll();
