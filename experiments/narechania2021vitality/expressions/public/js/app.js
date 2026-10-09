import { Scatter, esc, PALETTE } from './canvas.js';
import { emptyFilters, applyFilters, pointsInPolygon, summarize, exportSavedJson } from './logic.js';

const $ = s => document.querySelector(s);

// Application state, named after the design's identifiers.
const state = {
  paper_corpus: [], byId: new Map(),
  projection: 'specter', colorBy: 'venue',
  filters: emptyFilters(),           // filters_1
  visible_papers: null,              // visible_papers_1 (Set)
  selected_papers: new Set(),        // selected_papers_1 (from canvas_selection_1)
  seed_papers: new Set(),            // seed_papers_1
  similarity: null,                  // {embedding, results:[{paper,score}]} = similar_papers_1 + similarity_scores_1
  saved_papers: new Map(),           // saved_papers_1
  abstract: null,                    // {results} = abstract_matches_1 + abstract_scores_1
  sort: { key: 'year', dir: -1 },
  focus: null,
};

const scatter = new Scatter($('#canvas'), $('#tooltip'), {
  onLasso: polygon => {                                               // process 5
    state.selected_papers = pointsInPolygon(visiblePapers(), xyOf(), polygon); // [tool_5 match]
    showTab('collection');
    renderAll();                                                      // [tool_5 translate]
  },
  onClick: p => { state.focus = p; renderDetail(); renderAll(); },
  onShiftClick: p => toggleSeed(p.id),
});

const xyOf = () => (state.projection === 'glove' ? p => p.gloveXY : p => p.specterXY);
const visiblePapers = () => state.paper_corpus.filter(p => !state.visible_papers || state.visible_papers.has(p.id));

async function init() {
  const res = await fetch('/api/corpus');
  const data = await res.json();
  if (!res.ok) { $('#status').innerHTML = `<span class="error">${esc(data.error)}</span>`; return; }
  state.paper_corpus = data.papers;
  data.papers.forEach(p => state.byId.set(p.id, p));
  $('#status').textContent = `${data.papers.length} papers`;
  const venues = [...new Set(data.papers.map(p => p.venue))].sort();
  state.venues = venues;
  $('#venueBoxes').insertAdjacentHTML('beforeend', venues.map(v =>
    `<label><input type="checkbox" name="venue" value="${esc(v)}" checked> ${esc(v)}</label>`).join(''));
  bindUi();
  renderAll();                                                        // process 2 first [tool_5 translate]
}

function bindUi() {
  const form = $('#filters');
  const readFilters = () => {                                         // process 2 [human specify] -> filters_1
    const fd = new FormData(form);
    const checked = new Set(fd.getAll('venue'));
    const num = v => (v === '' || v == null ? null : Number(v));
    state.filters = {
      text: fd.get('text') || '', author: fd.get('author') || '', keyword: fd.get('keyword') || '',
      venues: checked.size === state.venues.length ? null : checked,
      yearMin: num(fd.get('yearMin')), yearMax: num(fd.get('yearMax')),
    };
    const f = state.filters;
    const active = f.text || f.author || f.keyword || f.venues || f.yearMin != null || f.yearMax != null;
    state.visible_papers = active ? applyFilters(state.paper_corpus, f) : null; // [tool_5 select]
    renderAll();                                                      // [tool_5 translate]
  };
  form.addEventListener('input', readFilters);
  form.addEventListener('reset', () => setTimeout(readFilters));
  $('#projection').addEventListener('change', e => { state.projection = e.target.value; renderAll(); });
  $('#colorBy').addEventListener('change', e => { state.colorBy = e.target.value; renderAll(); });
  $('#clearLasso').addEventListener('click', () => { state.selected_papers = new Set(); renderAll(); });
  $('#clearSim').addEventListener('click', () => { state.similarity = null; renderAll(); });
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  $('#similaritySettings').addEventListener('submit', e => { e.preventDefault(); findSimilar(); });
  $('#clearSeeds').addEventListener('click', () => { state.seed_papers.clear(); renderAll(); });
  $('#workingAbstract').addEventListener('submit', e => { e.preventDefault(); searchAbstract(); });
  $('#exportSaved').addEventListener('click', downloadSaved);
  $('#meta').addEventListener('click', e => {
    const kw = e.target.closest('[data-keyword]')?.dataset.keyword;
    if (kw) { form.keyword.value = kw; readFilters(); }
  });
}

function showTab(name) {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach(t => (t.hidden = t.id !== `tab-${name}`));
}

function toggleSeed(id) {                                             // process 3 [human select] -> seed_papers_1
  state.seed_papers.has(id) ? state.seed_papers.delete(id) : state.seed_papers.add(id);
  renderAll();
}

// ---------- tool_5 translate: render table, canvas, meta from current state ----------
function renderAll() {
  renderCanvas(); renderCollection(); renderMeta(); renderSeeds(); renderSimilarity(); renderSaved();
}

function renderCanvas() {
  const years = state.paper_corpus.map(p => p.year);
  let similar = null;
  if (state.similarity?.results.length) {
    const s = state.similarity.results.map(r => r.score);
    const [lo, hi] = [Math.min(...s), Math.max(...s)];
    similar = new Map(state.similarity.results.map(r => [r.paper.id, hi > lo ? (r.score - lo) / (hi - lo) : 1]));
  }
  scatter.focus = state.focus;
  scatter.set(state.paper_corpus, xyOf(), {
    colorBy: state.colorBy, venues: state.venues, yearRange: [Math.min(...years), Math.max(...years)],
    visible: state.visible_papers, selected: state.selected_papers, seeds: state.seed_papers, similar,
  });
  const legend = state.colorBy === 'venue'
    ? state.venues.map((v, i) => `<span><i style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(v)}</span>`).join('')
    : `<span><i style="background:hsl(220,65%,55%)"></i>${Math.min(...years)}</span><span><i style="background:hsl(30,65%,45%)"></i>${Math.max(...years)}</span>`;
  $('#legend').innerHTML = legend +
    `<span><i style="background:#dc2626"></i>seed</span><span><i style="background:#f59e0b"></i>similar (size = score)</span><span><i style="background:#ccc"></i>filtered out</span>`;
}

function paperCell(p) {
  return `<td class="title">${esc(p.title)}<div class="authors">${esc(p.authors.join(', '))}</div>
    ${p.keywords.map(k => `<span class="kw">${esc(k)}</span>`).join('')}</td>`;
}

function renderCollection() {                                         // collection_table / filtered_table / highlighted_collection
  const sel = state.selected_papers;
  const { key, dir } = state.sort;
  const rows = visiblePapers().slice().sort((a, b) =>
    (sel.has(b.id) - sel.has(a.id)) || (a[key] > b[key] ? dir : a[key] < b[key] ? -dir : 0));
  $('#collectionInfo').textContent = `${rows.length} papers shown` + (sel.size ? ` · ${sel.size} lasso-selected (highlighted, listed first)` : '');
  const th = (k, label) => `<th data-sort="${k}">${label}${key === k ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
  $('#collectionTable').innerHTML = `<thead><tr><th></th>${th('title', 'Paper')}${th('year', 'Year')}${th('venue', 'Venue')}</tr></thead><tbody>` +
    rows.slice(0, 400).map(p => `<tr data-id="${p.id}" class="${state.seed_papers.has(p.id) ? 'seed' : sel.has(p.id) ? 'hl' : ''}">
      <td><button class="mini" data-seed="${p.id}" title="Use as seed for similarity search">${state.seed_papers.has(p.id) ? '− seed' : '+ seed'}</button></td>
      ${paperCell(p)}<td>${p.year}</td><td>${esc(p.venue)}</td></tr>`).join('') + '</tbody>';
  $('#collectionTable').onclick = e => {
    const s = e.target.closest('[data-sort]')?.dataset.sort;
    if (s) { state.sort = { key: s, dir: state.sort.key === s ? -state.sort.dir : 1 }; return renderCollection(); }
    const seed = e.target.closest('[data-seed]')?.dataset.seed;
    if (seed) return toggleSeed(seed);
    const id = e.target.closest('tr[data-id]')?.dataset.id;
    if (id) { state.focus = state.byId.get(id); renderDetail(); renderCanvas(); }
  };
}

function renderMeta() {                                               // meta_view_1 / filtered_meta_1
  const all = summarize(state.paper_corpus);
  const vis = summarize(visiblePapers());
  const map = arr => new Map(arr);
  const block = (title, rowsAll, rowsVis, opts = {}) => {
    const vm = map(rowsVis), max = Math.max(1, ...rowsAll.map(r => r[1]));
    return `<div class="meta-block"><b>${title}</b><table class="meta-table">${rowsAll.map(([k, n]) => {
      const f = vm.get(k) || 0;
      return `<tr ${opts.kw ? `data-keyword="${esc(k)}" style="cursor:pointer"` : ''}><td>${esc(k)}</td>
        <td class="bar"><span class="b" style="width:${(n / max) * 100}%"><span class="b f" style="width:${(f / n) * 100}%"></span></span></td>
        <td class="n">${state.visible_papers ? `${f}/` : ''}${n}</td></tr>`;
    }).join('')}</table></div>`;
  };
  $('#metaCount').textContent = state.visible_papers ? `${state.visible_papers.size} of ${state.paper_corpus.length}` : `${state.paper_corpus.length}`;
  $('#meta').innerHTML =
    block('Papers per year', all.years, vis.years) +
    block('Venues', all.venues, vis.venues) +
    block('Top authors (shown set)', vis.authors, vis.authors) +
    block('Top keywords (shown set, click to filter)', vis.keywords, vis.keywords, { kw: true });
}

function renderDetail() {
  const p = state.focus;
  if (!p) return;
  $('#detail').classList.remove('muted');
  $('#detail').innerHTML = `<b>${esc(p.title)}</b> <button class="mini" id="detailSeed">${state.seed_papers.has(p.id) ? '− seed' : '+ seed'}</button><br>
    <span class="muted">${esc(p.authors.join(', '))} · ${esc(p.venue)} ${p.year}${p.doi ? ` · doi:${esc(p.doi)}` : ''}</span><p>${esc(p.abstract)}</p>`;
  $('#detailSeed').onclick = () => { toggleSeed(p.id); renderDetail(); };
}

// ---------- process 3 ----------
function renderSeeds() {
  const seeds = [...state.seed_papers].map(id => state.byId.get(id));
  $('#seedList').innerHTML = seeds.length
    ? seeds.map(p => `<li>${esc(p.title)} <button class="mini" data-unseed="${p.id}">remove</button></li>`).join('')
    : '<li>No seeds yet — use “+ seed” in the Collection table, the paper details, or shift-click a point.</li>';
  $('#seedList').onclick = e => { const id = e.target.dataset.unseed; if (id) toggleSeed(id); };
}

async function findSimilar() {
  if (!state.seed_papers.size) { $('#similarityInfo').innerHTML = '<span class="error">Select at least one seed paper.</span>'; return; }
  const fd = new FormData($('#similaritySettings'));
  const similarity_settings = { embedding: fd.get('embedding'), k: Number(fd.get('k')) }; // [human specify]
  $('#similarityInfo').innerHTML = '<span class="spinner"></span> matching…';
  const res = await fetch('/api/similar', {                         // [tool_6 match]
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seedIds: [...state.seed_papers], settings: similarity_settings }),
  });
  const data = await res.json();
  if (!res.ok) { $('#similarityInfo').innerHTML = `<span class="error">${esc(data.error)}</span>`; return; }
  state.similarity = { ...data, seeds: [...state.seed_papers] };
  renderAll();                                                        // [tool_5 translate]
}

function renderSimilarity() {                                         // similarity_table_1 (+ similarity_canvas_1 in renderCanvas)
  const s = state.similarity;
  if (!s) { $('#similarityTable').innerHTML = ''; if (!$('#similarityInfo').querySelector('.spinner, .error')) $('#similarityInfo').textContent = ''; return; }
  $('#similarityInfo').textContent = `${s.results.length} papers most similar to ${s.seeds.length} seed(s) in the ${s.embedding === 'glove' ? 'GloVe-role (word)' : 'SPECTER-role (document)'} space. Tick “save” to keep them.`;
  $('#similarityTable').innerHTML = `<thead><tr><th>Save</th><th>Score</th><th>Paper</th><th>Year</th><th>Venue</th></tr></thead><tbody>` +
    s.results.map(r => `<tr data-id="${r.paper.id}">
      <td><input type="checkbox" data-save="${r.paper.id}" ${state.saved_papers.has(r.paper.id) ? 'checked' : ''}></td>
      <td><span class="score" style="width:${Math.max(2, r.score * 50)}px"></span>${r.score.toFixed(3)}</td>
      ${paperCell(r.paper)}<td>${r.paper.year}</td><td>${esc(r.paper.venue)}</td></tr>`).join('') + '</tbody>';
  $('#similarityTable').onchange = e => {                             // process 6 [human select] -> saved_papers_1
    const id = e.target.dataset.save; if (!id) return;
    const r = s.results.find(x => x.paper.id === id);
    e.target.checked ? state.saved_papers.set(id, { paper: r.paper, score: r.score, embedding: s.embedding, seeds: s.seeds }) : state.saved_papers.delete(id);
    renderSaved();
  };
  $('#similarityTable').onclick = e => {
    const id = e.target.closest('tr[data-id]')?.dataset.id;
    if (id && !e.target.dataset.save) { state.focus = state.byId.get(id); renderDetail(); renderCanvas(); }
  };
}

function renderSaved() {
  const saved = [...state.saved_papers.values()];
  $('#savedCount').textContent = `(${saved.length})`;
  $('#savedList').innerHTML = saved.map(s => `<li>${esc(s.paper.title)} <span class="muted">${s.score.toFixed(3)}</span></li>`).join('');
  $('#exportSaved').disabled = !saved.length;
}

function downloadSaved() {                                            // process 6 [tool_7 translate] -> saved_papers_json_1
  const blob = new Blob([exportSavedJson([...state.saved_papers.values()])], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'saved_papers.json' });
  a.click(); URL.revokeObjectURL(a.href);
}

// ---------- process 4 ----------
async function searchAbstract() {
  const fd = new FormData($('#workingAbstract'));
  const working_abstract = { title: fd.get('title'), abstract: fd.get('abstract'), k: Number(fd.get('k')) }; // [human specify]
  const btn = $('#workingAbstract button[type=submit]');
  btn.disabled = true;
  $('#abstractInfo').innerHTML = '<span class="spinner"></span> Embedding your abstract with the model, then matching… (this can take ~10–30 s)';
  try {
    const res = await fetch('/api/abstract', {                       // [model_1 translate] + [tool_6 match]
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(working_abstract),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    state.abstract = data;
    renderAbstract();                                                 // [tool_5 translate]
  } catch (e) {
    $('#abstractInfo').innerHTML = `<span class="error">${esc(e.message)}</span> <button class="mini" onclick="document.querySelector('#workingAbstract').requestSubmit()">Retry</button>`;
  } finally { btn.disabled = false; }
}

function renderAbstract() {                                           // abstract_results_1
  const { results, query_embedding, axes } = state.abstract;
  const top = query_embedding.map((v, i) => [axes[i], v]).sort((a, b) => b[1] - a[1]).slice(0, 4).filter(x => x[1] > 0);
  $('#abstractInfo').innerHTML = `${results.length} related papers. Your abstract was read as: ${top.map(([a]) => `<span class="kw">${esc(a)}</span>`).join(' ')}`;
  $('#abstractTable').innerHTML = `<thead><tr><th>Score</th><th>Paper</th><th>Year</th><th>Venue</th></tr></thead><tbody>` +
    results.map(r => `<tr data-id="${r.paper.id}"><td><span class="score" style="width:${Math.max(2, r.score * 50)}px"></span>${r.score.toFixed(3)}</td>
      ${paperCell(r.paper)}<td>${r.paper.year}</td><td>${esc(r.paper.venue)}</td></tr>`).join('') + '</tbody>';
  $('#abstractTable').onclick = e => {
    const id = e.target.closest('tr[data-id]')?.dataset.id;
    if (id) { state.focus = state.byId.get(id); renderDetail(); renderCanvas(); }
  };
}

init();
