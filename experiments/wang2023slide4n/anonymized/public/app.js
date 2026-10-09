import * as T from './lib/tools.js';
import { renderGraph } from './graphView.js';
import { renderEditableSlide, slideStaticHtml, figureHtml } from './slideView.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ------------------------------------------------------------ application state (named after design ids)
const state = {
  notebook: null,        // r1 (version counter in notebookVersion)
  notebookVersion: 1,
  notebookName: '',
  cells: [],             // r2
  depGraph: null,        // r3
  cellSelection: { cellIds: [] }, // r5
  deckSpec: null,        // r6
  slideTexts: [],        // r14
  deckVersions: [],      // r19_1, r19_2, ... : [{label, deck}]
  deckIndex: -1,
  currentSlide: 0,
  focusedElement: null,
  textSelection: null,   // r20
  trace: [],
  customSlides: [],      // r23 versions per slide (latest kept), from process 4
  currentCustom: -1,
  generating: false,
};

const deck = () => state.deckVersions[state.deckIndex]?.deck || null;

function save() {
  try {
    const { generating, focusedElement, textSelection, ...rest } = state;
    localStorage.setItem('nb2slides', JSON.stringify(rest));
  } catch { /* quota exceeded: keep working in memory */ }
}
function restore() {
  try {
    const s = JSON.parse(localStorage.getItem('nb2slides') || 'null');
    if (s) Object.assign(state, s);
  } catch { /* ignore corrupt storage */ }
}

let toastTimer;
function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast${isError ? ' error' : ''}`;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), isError ? 7000 : 3500);
}

// ------------------------------------------------------------ process 1
function loadNotebook(nb, name) {
  try {
    state.cells = T.extractCells(nb);           // [tool extract] r1 → r2
  } catch (e) { toast(e.message, true); return; }
  state.notebook = nb;
  state.notebookName = name;
  state.notebookVersion = 1;
  state.depGraph = T.matchDependencies(state.cells); // [tool match] → r3
  state.cellSelection = { cellIds: [] };
  state.deckVersions = []; state.deckIndex = -1; state.slideTexts = []; state.trace = [];
  renderAll();
  save();
}

function toggleCell(id, withUpstream) {
  const sel = new Set(state.cellSelection.cellIds);
  if (withUpstream) [id, ...T.ancestors(state.depGraph, id)].forEach((x) => sel.add(x));
  else sel.has(id) ? sel.delete(id) : sel.add(id);
  // keep notebook order
  state.cellSelection = { cellIds: state.cells.map((c) => c.id).filter((x) => sel.has(x)) };
  renderNotebook();
  save();
}

function renderNotebook() {
  $('#nb-title').textContent = state.notebookName ? `${state.notebookName}${state.notebookVersion > 1 ? ` (v${state.notebookVersion})` : ''}` : 'Notebook';
  const sel = new Set(state.cellSelection.cellIds);
  $('#sel-count').textContent = state.cells.length ? `${sel.size}/${state.cells.length} selected` : '';
  if (state.depGraph) renderGraph($('#graph'), state.depGraph, sel, toggleCell); // [tool translate] r3 → r4
  else $('#graph').innerHTML = '';
  const host = $('#cells');
  if (!state.cells.length) { host.innerHTML = '<p class="empty">Load the sample or open a .ipynb file.</p>'; return; }
  host.innerHTML = '';
  for (const c of state.cells) {
    const div = document.createElement('div');
    div.className = `cell ${c.type}${sel.has(c.id) ? ' selected' : ''}`;
    div.id = `cell-${c.id}`;
    const outputs = c.outputs.map((o) => o.kind === 'image' || o.kind === 'table'
      ? `<div class="out fig">${figureHtml(o)}</div>`
      : `<pre class="out ${o.kind}">${esc(o.data.slice(0, 600))}</pre>`).join('');
    div.innerHTML = `
      <div class="cell-head">
        <label><input type="checkbox" ${sel.has(c.id) ? 'checked' : ''}> <span class="tag">${c.type === 'code' ? 'code' : 'md'}</span></label>
        <span class="vars">${c.defines.length ? 'defines ' + esc(c.defines.slice(0, 5).join(', ')) : ''}</span>
        <button class="small apply" hidden>Apply edit</button>
      </div>
      <textarea class="src ${c.type}" spellcheck="false" rows="${Math.min(12, c.source.split('\n').length)}">${esc(c.source)}</textarea>
      ${outputs}`;
    div.querySelector('input').addEventListener('change', () => toggleCell(c.id, false));
    const ta = div.querySelector('textarea');
    const apply = div.querySelector('.apply');
    ta.addEventListener('input', () => { apply.hidden = ta.value === c.source; });
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); applyCellEdit(c.index, ta.value); } });
    apply.addEventListener('click', () => applyCellEdit(c.index, ta.value));
    host.appendChild(div);
  }
}

// ------------------------------------------------------------ process 5
function applyCellEdit(index, source) {
  // [human modify] r1_1 → r1_2
  state.notebook = T.updateNotebookCell(state.notebook, index, source);
  state.notebookVersion += 1;
  const before = state.cells;
  state.cells = T.extractCells(state.notebook);
  // ids stay stable for notebooks without cell ids because they are index-based
  state.depGraph = T.matchDependencies(state.cells);
  const keep = new Set(before.map((c) => c.id));
  state.cellSelection = { cellIds: state.cellSelection.cellIds.filter((id) => keep.has(id)) };
  if (deck()) {
    // [tool modify] r19_2 → r19_3
    const { deck: synced, changes } = T.syncDeck(deck(), state.cells, state.cellSelection);
    if (changes.length) {
      pushDeck(synced, `Synced with notebook v${state.notebookVersion}`);
      toast(`${changes.length} slide element${changes.length > 1 ? 's' : ''} updated from the notebook`);
    } else toast('Notebook updated; no slide content depended on that cell');
  } else toast('Notebook updated');
  renderNotebook();
  save();
}

// ------------------------------------------------------------ process 2
function readSpec() {
  const f = new FormData($('#spec'));
  return T.validateSpec(Object.fromEntries(f.entries()));
}

async function generate(ev) {
  ev.preventDefault();
  if (state.generating) return;
  if (!state.notebook) return toast('Load a notebook first', true);
  if (!state.cellSelection.cellIds.length) return toast('Select at least one cell in the graph or the notebook', true);
  state.deckSpec = readSpec(); // [human specify] → r6
  state.generating = true;
  state.trace = [];
  const prog = $('#progress');
  prog.hidden = false;
  prog.innerHTML = '';
  $('#generate').disabled = true;
  $('#generate').textContent = 'Generating…';
  const steps = new Map();
  const onEvent = (ev) => {
    if (ev.step) {
      let li = steps.get(ev.step);
      if (!li) { li = document.createElement('span'); li.className = 'step'; prog.appendChild(li); steps.set(ev.step, li); }
      li.className = `step ${ev.status}${ev.step.startsWith('model') ? ' model' : ''}`;
      li.textContent = ev.step.replace(/ → .*/, '') + ' → ' + (ev.step.split(' → ')[1] || '');
      if (ev.status === 'done') state.trace.push({ step: ev.step, data: ev.data });
    } else if (ev.type === 'result') {
      state.slideTexts = ev.slideTexts;
      pushDeck(ev.deck, `Generated ${new Date().toLocaleTimeString()}`);
      state.currentSlide = 0;
      toast('Slides generated');
    } else if (ev.type === 'error') {
      throw new Error(ev.message);
    }
  };
  try {
    const res = await fetch('/api/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notebook: state.notebook, selection: state.cellSelection, spec: state.deckSpec }),
    });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (line.trim()) onEvent(JSON.parse(line)); }
    }
    if (buf.trim()) onEvent(JSON.parse(buf));
  } catch (e) {
    toast(`Generation failed: ${e.message}`, true);
    [...steps.values()].filter((s) => s.classList.contains('running')).forEach((s) => s.classList.replace('running', 'failed'));
  } finally {
    state.generating = false;
    $('#generate').disabled = false;
    $('#generate').textContent = deck() ? 'Regenerate slides' : 'Generate slides';
    renderTrace();
    renderDeck();
    save();
  }
}

function renderTrace() {
  $('#trace').innerHTML = state.trace.map((t) => `<details><summary>${esc(t.step)}</summary><pre>${esc(JSON.stringify(t.data, (k, v) => (k === 'data' && typeof v === 'string' && v.length > 200 ? v.slice(0, 200) + '…' : v), 2))}</pre></details>`).join('') || '<p class="hint">No generation yet.</p>';
}

// ------------------------------------------------------------ deck versions (r19_n)
function pushDeck(d, label) {
  state.deckVersions = state.deckVersions.slice(0, state.deckIndex + 1);
  state.deckVersions.push({ label, deck: d });
  if (state.deckVersions.length > 100) state.deckVersions.shift();
  state.deckIndex = state.deckVersions.length - 1;
  renderDeck();
  save();
}

// ------------------------------------------------------------ process 3
function onSlideChange(slide) {
  // [human modify] r19 → r19_(n+1)
  const d = structuredClone(deck());
  d.slides[state.currentSlide] = slide;
  pushDeck(d, `Edited slide ${state.currentSlide + 1}`);
}

function renderDeck() {
  const d = deck();
  $('#undo').disabled = state.deckIndex <= 0;
  $('#redo').disabled = state.deckIndex >= state.deckVersions.length - 1;
  $('#versions').innerHTML = state.deckVersions.map((v, i) => `<option value="${i}" ${i === state.deckIndex ? 'selected' : ''}>r19_${i + 1} · ${esc(v.label)}</option>`).join('');
  $('#versions').hidden = !state.deckVersions.length;
  const thumbs = $('#thumbs');
  if (!d) {
    thumbs.innerHTML = '';
    $('#stage').innerHTML = '<p class="empty">Select cells, describe the talk, and generate slides.</p>';
    $('#layout-label').textContent = '';
    renderInspector();
    return;
  }
  state.currentSlide = Math.min(state.currentSlide, d.slides.length - 1);
  thumbs.innerHTML = d.slides.map((s, i) => `<li class="${i === state.currentSlide ? 'active' : ''}" data-i="${i}" tabindex="0"><span class="num">${i + 1}</span><div class="thumb">${slideStaticHtml(s)}</div></li>`).join('');
  thumbs.querySelectorAll(':scope > li').forEach((li) => {
    const go = () => { state.currentSlide = Number(li.dataset.i); state.textSelection = null; renderDeck(); };
    li.addEventListener('click', go);
    li.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  });
  const slide = d.slides[state.currentSlide];
  $('#layout-label').textContent = `layout: ${slide.layout}`;
  renderEditableSlide($('#stage'), slide, {
    onChange: onSlideChange,
    focusedId: state.focusedElement,
    onFocusElement: (id) => { state.focusedElement = id; },
    onSelectText: (sel) => { state.textSelection = sel; renderInspector(); },
  });
  renderInspector();
}

function renderInspector() {
  const d = deck();
  const slide = d?.slides[state.currentSlide];
  // r20 textSelection with modify controls
  const box = $('#text-selection');
  const sel = state.textSelection;
  if (sel && slide && sel.slideId === slide.id) {
    box.innerHTML = `<blockquote>${esc(sel.text)}</blockquote>
      <label>Replace with<textarea id="replace-text" rows="3">${esc(sel.text)}</textarea></label>
      <div class="row"><button id="replace-btn" class="small primary">Replace</button><button id="remove-btn" class="small">Remove text</button></div>`;
    const replace = (withText) => {
      const s = structuredClone(slide);
      const el = s.elements.find((e) => e.id === sel.elementId);
      if (!el) return;
      const swap = (str) => str.includes(sel.text) ? str.replace(sel.text, withText) : str;
      if (Array.isArray(el.content)) {
        // selection may span bullets; fall back to per-line replacement
        const lines = sel.text.split('\n').map((l) => l.trim()).filter(Boolean);
        if (el.content.some((b) => b.includes(sel.text))) el.content = el.content.map(swap);
        else el.content = el.content.map((b) => (lines.includes(b.trim()) ? (b.trim() === lines[0] ? withText : '') : b)).filter(Boolean);
      } else if (typeof el.content === 'string') el.content = swap(el.content);
      state.textSelection = null;
      onSlideChange(s);
    };
    $('#replace-btn').onclick = () => replace($('#replace-text').value);
    $('#remove-btn').onclick = () => replace('');
  } else box.innerHTML = '<p class="hint">Select text on the slide to edit it here.</p>';

  const notes = $('#notes');
  notes.value = slide?.notes || '';
  notes.disabled = !slide;
  notes.onchange = () => { const s = structuredClone(slide); s.notes = notes.value; onSlideChange(s); };

  // r14 generated slide text for reference
  const st = slide && state.slideTexts.find((t) => t.slideId === slide.id);
  $('#slide-text').innerHTML = st ? `<strong>${esc(st.heading)}</strong><ul>${st.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '—';
  const src = slide?.cellIds || [];
  $('#source-cells').innerHTML = src.length ? src.map((id) => `<a href="#cell-${esc(id)}" data-id="${esc(id)}">${esc(T.cellLabel(state.cells.find((c) => c.id === id) || { source: id, type: 'code' }))}</a>`).join('<br>') : '—';
  $('#source-cells').querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    const el = document.getElementById(`cell-${a.dataset.id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.classList.add('flash'); setTimeout(() => el?.classList.remove('flash'), 1200);
  }));
}

// ------------------------------------------------------------ process 4
function renderStudio() {
  const g = $('#template-gallery');
  g.innerHTML = T.LAYOUT_TEMPLATES.map((t) => `<button class="tpl" data-id="${t.id}" title="${esc(t.name)}">
    <svg viewBox="0 0 960 540">${t.regions.map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" class="r-${r.kind}"/>`).join('')}</svg>
    <span>${esc(t.name)}</span></button>`).join('');
  g.querySelectorAll('.tpl').forEach((b) => b.addEventListener('click', () => {
    // [human select] r21 → r22, [tool translate] r22 → r23
    const slide = T.translateTemplate(b.dataset.id, state.customSlides.length + 1 + Math.floor(Math.random() * 1e6));
    state.customSlides.push(slide);
    state.currentCustom = state.customSlides.length - 1;
    renderStudio();
    save();
  }));
  const list = $('#custom-list');
  list.innerHTML = state.customSlides.map((s, i) => `<li class="${i === state.currentCustom ? 'active' : ''}" data-i="${i}"><div class="thumb">${slideStaticHtml(s)}</div></li>`).join('') || '<p class="hint">None yet.</p>';
  list.querySelectorAll(':scope > li').forEach((li) => li.addEventListener('click', () => { state.currentCustom = Number(li.dataset.i); renderStudio(); }));
  const cur = state.customSlides[state.currentCustom];
  $('#custom-delete').hidden = !cur;
  if (!cur) { $('#studio-stage').innerHTML = '<p class="empty">Pick a layout on the left.</p>'; $('#studio-title').textContent = 'Pick a layout to start a slide.'; return; }
  $('#studio-title').textContent = `Custom slide ${state.currentCustom + 1} · layout ${cur.layout}`;
  renderEditableSlide($('#studio-stage'), cur, {
    onChange: (s) => { state.customSlides[state.currentCustom] = s; renderStudio(); save(); }, // [human modify] r23_1 → r23_2
  });
}

// ------------------------------------------------------------ export
function exportHtml() {
  const d = deck();
  const slides = [...(d?.slides || []), ...state.customSlides];
  if (!slides.length) return toast('Nothing to export yet', true);
  fetch('styles.css').then((r) => r.text()).then((css) => {
    const html = `<!doctype html><meta charset="utf-8"><title>Slides</title><style>${css}
      body{background:#222;display:block;overflow:auto;height:auto} .export-slide{margin:20px auto;width:960px;height:540px;position:relative} .export-slide .slide{transform:none}</style>
      ${slides.map((s) => `<section class="export-slide">${slideStaticHtml(s)}${s.notes ? `<aside hidden>${esc(s.notes)}</aside>` : ''}</section>`).join('\n')}`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    a.download = `${(state.notebookName || 'slides').replace(/\.ipynb$/, '')}-slides.html`;
    a.click();
  });
}

// ------------------------------------------------------------ wiring
function renderAll() { renderNotebook(); renderDeck(); renderTrace(); renderStudio(); }

document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tab-panel').forEach((p) => (p.hidden = p.id !== b.dataset.tab));
  if (b.dataset.tab === 'studio') renderStudio(); else renderDeck();
}));
$('#load-sample').addEventListener('click', async () => loadNotebook(await (await fetch('/samples/coffee_sales.ipynb')).json(), 'coffee_sales.ipynb'));
$('#upload').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try { loadNotebook(JSON.parse(await f.text()), f.name); } catch { toast('Could not read that file as a notebook', true); }
  e.target.value = '';
});
$('#select-all').addEventListener('click', () => { state.cellSelection = { cellIds: state.cells.map((c) => c.id) }; renderNotebook(); save(); });
$('#select-none').addEventListener('click', () => { state.cellSelection = { cellIds: [] }; renderNotebook(); save(); });
$('#spec').addEventListener('submit', generate);
$('#undo').addEventListener('click', () => { if (state.deckIndex > 0) { state.deckIndex--; renderDeck(); save(); } });
$('#redo').addEventListener('click', () => { if (state.deckIndex < state.deckVersions.length - 1) { state.deckIndex++; renderDeck(); save(); } });
$('#versions').addEventListener('change', (e) => { state.deckIndex = Number(e.target.value); renderDeck(); save(); });
$('#custom-delete').addEventListener('click', () => { state.customSlides.splice(state.currentCustom, 1); state.currentCustom = state.customSlides.length - 1; renderStudio(); save(); });
$('#export').addEventListener('click', exportHtml);
document.addEventListener('keydown', (e) => {
  if (document.activeElement?.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); $(e.shiftKey ? '#redo' : '#undo').click(); }
  if (deck() && (e.key === 'ArrowDown' || e.key === 'ArrowRight')) { state.currentSlide = Math.min(deck().slides.length - 1, state.currentSlide + 1); renderDeck(); }
  if (deck() && (e.key === 'ArrowUp' || e.key === 'ArrowLeft')) { state.currentSlide = Math.max(0, state.currentSlide - 1); renderDeck(); }
});

restore();
if (state.deckSpec) for (const [k, v] of Object.entries(state.deckSpec)) { const f = $('#spec').elements[k]; if (f) f.value = v; }
if (deck()) $('#generate').textContent = 'Regenerate slides';
renderAll();
