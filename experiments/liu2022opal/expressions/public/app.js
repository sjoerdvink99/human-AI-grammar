// System X client. State names follow the design's identifiers (without version suffix).
import { composePrompts, composeSubjectPalette, composeGallery, discardImages } from './tools.js';

const STORE_KEY = 'system-x-state-v1';
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Image collections, one per producing process (keys = design identifiers).
const IMAGE_COLLECTIONS = {
  keyword_images: 'P4 keyword',
  tone_images: 'P5 tone',
  keyword_icon_images: 'P6 keyword icon',
  tone_icon_images: 'P7 tone icon',
  subject_style_images: 'P11 recommended style',
  searched_style_images: 'P12 searched style',
  default_style_images: 'P13 explorer style',
  custom_subject_images: 'P14 custom subject',
  custom_image: 'P15 custom prompt',
  headline_image: 'P16 headline',
};

function freshState() {
  return {
    article: '',
    headline: '',
    keywords: [],
    tones: [],
    keywordIcons: {}, // keyword → icons*
    toneIcons: {}, // tone → icons*
    selectedKeywords: [],
    selectedTones: [],
    selectedKeywordIcons: [],
    selectedToneIcons: [],
    styleQuery: '',
    styleRecommendations: [],
    selectedSearchedStyles: [],
    searchedStyleSubject: '',
    styleSubject: '',
    subjectStyleRecommendations: [],
    selectedSubjectStyles: [],
    defaultStyleSubject: '',
    selectedExplorerStyles: [],
    customSubject: '',
    customPrompt: '',
    images: Object.fromEntries(Object.keys(IMAGE_COLLECTIONS).map((k) => [k, []])),
    discarded: [], // ids removed from the gallery (P19)
  };
}

let state = load();
const ui = { busy: new Set(), discardMarks: new Set(), config: null };

function load() {
  try {
    const s = { ...freshState(), ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') };
    s.images = { ...freshState().images, ...s.images };
    // Requests in flight when the page closed will never resolve.
    for (const list of Object.values(s.images)) {
      for (const img of list) if (img.status === 'pending') Object.assign(img, { status: 'error', error: 'interrupted' });
    }
    return s;
  } catch {
    return freshState();
  }
}
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch {
      toast('Browser storage is full; discard some images to keep saving.');
    }
  }, 200);
}

async function api(path, body) {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 3500);
}

const toggle = (list, item) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
const allKeywordIcons = () => [...new Set(Object.values(state.keywordIcons).flat())];
const allToneIcons = () => [...new Set(Object.values(state.toneIcons).flat())];

// ---------- P17: subject palette (tool_1 compose, recomputed from selections) ----------
function subjectPalette() {
  return composeSubjectPalette(state.selectedKeywords, state.selectedTones, state.selectedKeywordIcons, state.selectedToneIcons);
}

// ---------- P1: model_1 generate keywords + tones ----------
async function analyzeArticle() {
  state.article = $('#article').value;
  const status = $('#analyze-status');
  ui.busy.add('analyze');
  status.className = 'status';
  status.textContent = 'Reading the article…';
  render();
  try {
    const { keywords, tones } = await api('/api/analyze', { article: state.article });
    Object.assign(state, {
      keywords, tones, keywordIcons: {}, toneIcons: {},
      selectedKeywords: [], selectedTones: [], selectedKeywordIcons: [], selectedToneIcons: [],
    });
    status.textContent = `${keywords.length} keywords, ${tones.length} tones`;
  } catch (e) {
    status.className = 'status err';
    status.textContent = e.message;
  } finally {
    ui.busy.delete('analyze');
    save();
    render();
  }
}

// ---------- P2 / P3: human select one item → model_1 expand into icons ----------
async function expandItem(kind, item) {
  const key = `expand:${kind}:${item}`;
  if (ui.busy.has(key)) return;
  ui.busy.add(key);
  render();
  try {
    const { icons } = await api('/api/expand', { item, kind });
    if (kind === 'keyword') state.keywordIcons[item] = icons;
    else state.toneIcons[item] = icons;
  } catch (e) {
    toast(`Could not expand "${item}": ${e.message}`);
  } finally {
    ui.busy.delete(key);
    save();
    render();
  }
}

// ---------- model_3 generate: one request per prompt, results stream into the collection ----------
function generateImages(collection, prompts) {
  if (!prompts.length) return;
  const single = collection === 'custom_image' || collection === 'headline_image';
  const records = prompts.map((p, i) => ({
    id: `${collection}-${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 6)}`,
    ...p,
    status: 'pending',
    createdAt: Date.now() + i / 1000,
  }));
  // custom_image_1 and headline_image_1 are single images: a new one replaces the old.
  state.images[collection] = single ? records : [...state.images[collection], ...records];
  save();
  render();
  records.forEach(runImage);
}

async function runImage(rec) {
  Object.assign(rec, { status: 'pending', error: undefined });
  renderGallery();
  try {
    const { svg } = await api('/api/image', { prompt: rec.prompt });
    Object.assign(rec, { status: 'done', svg });
  } catch (e) {
    Object.assign(rec, { status: 'error', error: e.message });
  }
  save();
  renderGallery();
}

function findImage(id) {
  for (const list of Object.values(state.images)) {
    const rec = list.find((r) => r.id === id);
    if (rec) return rec;
  }
  return null;
}

// tool_1 compose step for each "Generate" button.
function composeFor(collection) {
  const defaults = ui.config?.defaultGenerationStyles || [];
  const pick = (name) => state.styleRecommendations.concat(state.subjectStyleRecommendations).find((r) => r.name === name);
  switch (collection) {
    case 'keyword_images': return composePrompts(state.selectedKeywords, defaults); // P4
    case 'tone_images': return composePrompts(state.selectedTones, defaults); // P5
    case 'keyword_icon_images': return composePrompts(state.selectedKeywordIcons, defaults); // P6
    case 'tone_icon_images': return composePrompts(state.selectedToneIcons, defaults); // P7
    case 'subject_style_images': // P11
      return state.styleSubject ? composePrompts([state.styleSubject], state.selectedSubjectStyles.filter(pick)) : [];
    case 'searched_style_images': // P12
      return state.searchedStyleSubject ? composePrompts([state.searchedStyleSubject], state.selectedSearchedStyles) : [];
    case 'default_style_images': // P13
      return state.defaultStyleSubject ? composePrompts([state.defaultStyleSubject], state.selectedExplorerStyles) : [];
    case 'custom_subject_images': // P14
      return state.customSubject.trim() ? composePrompts([state.customSubject.trim()], defaults) : [];
    case 'custom_image': // P15
      return state.customPrompt.trim() ? [{ subject: 'custom prompt', style: '', prompt: state.customPrompt.trim() }] : [];
    case 'headline_image': // P16
      return state.headline.trim()
        ? [{ subject: state.headline.trim(), style: 'headline', prompt: `An editorial illustration for the news headline: "${state.headline.trim()}"` }]
        : [];
    default: return [];
  }
}

const MISSING = {
  keyword_images: 'Select one or more keywords first.',
  tone_images: 'Select one or more tones first.',
  keyword_icon_images: 'Select one or more keyword icons first.',
  tone_icon_images: 'Select one or more tone icons first.',
  subject_style_images: 'Pick a subject, get recommendations and select styles first.',
  searched_style_images: 'Pick a subject and select searched styles first.',
  default_style_images: 'Pick a subject and select explorer styles first.',
  custom_subject_images: 'Type a subject first.',
  custom_image: 'Type a prompt first.',
  headline_image: 'Type a headline first.',
};

function onGenerate(collection) {
  const prompts = composeFor(collection);
  if (!prompts.length) return toast(MISSING[collection]);
  generateImages(collection, prompts);
  toast(`Generating ${prompts.length} image${prompts.length > 1 ? 's' : ''}…`);
}

// ---------- P9: human specify query → model_2 translate → tool_2 match ----------
async function searchStyles() {
  state.styleQuery = $('#style-query').value.trim();
  if (!state.styleQuery) return toast('Type a style query.');
  ui.busy.add('search');
  render();
  try {
    const { recommendations } = await api('/api/styles/search', { query: state.styleQuery });
    state.styleRecommendations = recommendations;
    state.selectedSearchedStyles = [];
  } catch (e) {
    toast(e.message);
  } finally {
    ui.busy.delete('search');
    save();
    render();
  }
}

// ---------- P10: human select subject → model_2 translate → tool_2 match ----------
async function recommendForSubject() {
  if (!state.styleSubject) return toast('Pick a subject from the palette.');
  ui.busy.add('recommend');
  render();
  try {
    const { recommendations } = await api('/api/styles/for-subject', { subject: state.styleSubject });
    state.subjectStyleRecommendations = recommendations;
    state.selectedSubjectStyles = [];
  } catch (e) {
    toast(e.message);
  } finally {
    ui.busy.delete('recommend');
    save();
    render();
  }
}

// ---------- P19: human select → tool_1 modify → tool_1 translate ----------
function discardMarked() {
  state.discarded = [...new Set([...state.discarded, ...ui.discardMarks])];
  // Drop the image data too, so storage does not keep growing.
  for (const [k, list] of Object.entries(state.images)) state.images[k] = list.filter((r) => !ui.discardMarks.has(r.id));
  ui.discardMarks.clear();
  save();
  renderGallery();
}

// ================= Rendering =================
function chip(label, { selected, action, kind, expandable, expanding }) {
  return `<span class="chip ${selected ? 'selected' : ''} ${expanding ? 'expanding' : ''}">
    <button class="pick" data-action="${action}" data-item="${esc(label)}">${esc(label)}</button>
    ${expandable ? `<button class="expand" data-action="expand" data-kind="${kind}" data-item="${esc(label)}" title="Expand into icons">${expanding ? '…' : '⤵ icons'}</button>` : ''}
  </span>`;
}

function renderArticle() {
  if (document.activeElement !== $('#article')) $('#article').value = state.article;
  if (document.activeElement !== $('#headline')) $('#headline').value = state.headline;
  $('#analyze').disabled = ui.busy.has('analyze');

  $('#keywords').innerHTML = state.keywords.length
    ? state.keywords.map((k) => chip(k, {
      selected: state.selectedKeywords.includes(k), action: 'sel-keyword', kind: 'keyword',
      expandable: true, expanding: ui.busy.has(`expand:keyword:${k}`),
    })).join('')
    : '<span class="empty">Analyze an article to extract keywords.</span>';
  $('#tones').innerHTML = state.tones.length
    ? state.tones.map((t) => chip(t, {
      selected: state.selectedTones.includes(t), action: 'sel-tone', kind: 'tone',
      expandable: true, expanding: ui.busy.has(`expand:tone:${t}`),
    })).join('')
    : '<span class="empty">Analyze an article to extract tones.</span>';

  const iconGroups = (map, action, selected, emptyMsg) => {
    const entries = Object.entries(map);
    if (!entries.length) return `<span class="empty">${emptyMsg}</span>`;
    return entries.map(([src, icons]) => `<div class="icon-group"><h3>${esc(src)}</h3><div class="chips">${
      icons.map((i) => chip(i, { selected: selected.includes(i), action })).join('')}</div></div>`).join('');
  };
  $('#keyword-icons').innerHTML = iconGroups(state.keywordIcons, 'sel-keyword-icon', state.selectedKeywordIcons, 'Use ⤵ icons on a keyword.');
  $('#tone-icons').innerHTML = iconGroups(state.toneIcons, 'sel-tone-icon', state.selectedToneIcons, 'Use ⤵ icons on a tone.');
}

function renderPalette() {
  const palette = subjectPalette();
  const html = palette.length
    ? palette.map((p) => `<span class="chip">${esc(p)}</span>`).join('')
    : '<span class="empty">Select keywords, tones or icons on the Article tab.</span>';
  $('#palette-preview').innerHTML = html;
  $('.palette-note').innerHTML = html;

  // Subject menus (P10, P12, P13 each hold their own subject selection).
  const fields = { 'style-subject': 'styleSubject', 'searched-subject': 'searchedStyleSubject', 'default-subject': 'defaultStyleSubject' };
  for (const [id, field] of Object.entries(fields)) {
    if (state[field] && !palette.includes(state[field])) state[field] = '';
    $(`#${id}`).innerHTML = `<option value="">— choose —</option>${palette.map((p) =>
      `<option ${p === state[field] ? 'selected' : ''}>${esc(p)}</option>`).join('')}`;
  }
}

function renderRecs(el, recs, selected, action) {
  el.innerHTML = recs.map((r) => `<div class="rec ${selected.includes(r.name) ? 'selected' : ''}" data-action="${action}" data-item="${esc(r.name)}">
      <input type="checkbox" ${selected.includes(r.name) ? 'checked' : ''} tabindex="-1" />
      <div><div class="name">${esc(r.name)}</div><div class="desc">${esc(r.description)}</div></div>
      <div class="score" title="similarity">${r.score.toFixed(2)}</div>
    </div>`).join('');
}

function renderExplorer() {
  const kb = ui.config?.styleKnowledgeBase;
  const kbEl = $('#kb-status');
  kbEl.className = `status ${kb?.status === 'error' ? 'err' : ''}`;
  kbEl.textContent = !kb ? '' : kb.status === 'ready' ? `Style knowledge base: ${kb.size} styles`
    : kb.status === 'building' ? 'Building style knowledge base… (first run only)' : `Style knowledge base failed: ${kb.error}`;

  if (document.activeElement !== $('#style-query')) $('#style-query').value = state.styleQuery;
  $('#search-styles').disabled = ui.busy.has('search');
  $('#search-styles').textContent = ui.busy.has('search') ? 'Searching…' : 'Search';
  $('#recommend-for-subject').disabled = ui.busy.has('recommend');
  $('#recommend-for-subject').textContent = ui.busy.has('recommend') ? 'Matching…' : 'Recommend styles';
  renderRecs($('#style-recs'), state.styleRecommendations, state.selectedSearchedStyles, 'sel-searched-style');
  renderRecs($('#subject-recs'), state.subjectStyleRecommendations, state.selectedSubjectStyles, 'sel-subject-style');
  $('#explorer-styles').innerHTML = (ui.config?.defaultExplorerStyles || []).map((s) =>
    chip(s, { selected: state.selectedExplorerStyles.includes(s), action: 'sel-explorer-style' })).join('');
}

function renderCustom() {
  if (document.activeElement !== $('#custom-subject')) $('#custom-subject').value = state.customSubject;
  if (document.activeElement !== $('#custom-prompt')) $('#custom-prompt').value = state.customPrompt;
  const styles = ui.config?.defaultGenerationStyles || [];
  $$('.default-styles').forEach((el) => {
    el.innerHTML = el.classList.contains('chips') ? styles.map((s) => `<span class="chip">${esc(s)}</span>`).join('') : esc(styles.join(', '));
  });
}

// ---------- P18: compose gallery + translate into gallery view ----------
function renderGallery() {
  const gallery = discardImages(composeGallery(state.images), state.discarded);
  $('#gallery-count').textContent = gallery.length ? `(${gallery.length})` : '';
  $('#discard').disabled = ui.discardMarks.size === 0;
  $('#discard').textContent = ui.discardMarks.size ? `Discard selected (${ui.discardMarks.size})` : 'Discard selected';
  $('#gallery').innerHTML = gallery.length ? gallery.map((g) => {
    const body = g.status === 'done'
      ? `<img alt="${esc(g.prompt)}" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(g.svg)}" />`
      : g.status === 'pending' ? '<div class="spinner"></div>'
        : `<div class="err">${esc(g.error || 'failed')}<br/><button data-action="retry" data-id="${esc(g.id)}">Retry</button></div>`;
    return `<div class="tile ${ui.discardMarks.has(g.id) ? 'marked' : ''}" data-action="mark" data-id="${esc(g.id)}" title="${esc(g.prompt)}">
      <div class="img">${body}</div>
      <div class="meta"><b>${esc(g.subject)}</b>${g.style ? esc(g.style) : ''}<div class="src">${esc(IMAGE_COLLECTIONS[g.source])}</div></div>
    </div>`;
  }).join('') : '<span class="empty">Generated images appear here.</span>';
}

function render() {
  renderArticle();
  renderPalette();
  renderExplorer();
  renderCustom();
  renderGallery();
}

// ================= Events =================
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action],[data-generate],[data-tab]');
  if (!el) return;
  if (el.dataset.tab) {
    $$('#tabs button').forEach((b) => b.classList.toggle('active', b === el));
    $$('.tab').forEach((t) => t.classList.toggle('hidden', t.id !== `tab-${el.dataset.tab}`));
    return;
  }
  if (el.dataset.generate) return onGenerate(el.dataset.generate);
  const { action, item, id, kind } = el.dataset;
  switch (action) {
    case 'sel-keyword': state.selectedKeywords = toggle(state.selectedKeywords, item); break;
    case 'sel-tone': state.selectedTones = toggle(state.selectedTones, item); break;
    case 'sel-keyword-icon': state.selectedKeywordIcons = toggle(state.selectedKeywordIcons, item); break;
    case 'sel-tone-icon': state.selectedToneIcons = toggle(state.selectedToneIcons, item); break;
    case 'sel-searched-style': state.selectedSearchedStyles = toggle(state.selectedSearchedStyles, item); break;
    case 'sel-subject-style': state.selectedSubjectStyles = toggle(state.selectedSubjectStyles, item); break;
    case 'sel-explorer-style': state.selectedExplorerStyles = toggle(state.selectedExplorerStyles, item); break;
    case 'expand': return expandItem(kind, item);
    case 'retry': {
      e.stopPropagation();
      const rec = findImage(id);
      if (rec) runImage(rec);
      return;
    }
    case 'mark':
      if (ui.discardMarks.has(id)) ui.discardMarks.delete(id); else ui.discardMarks.add(id);
      return renderGallery();
    default: return;
  }
  // Keep icon selections consistent with the icons that exist.
  state.selectedKeywordIcons = state.selectedKeywordIcons.filter((i) => allKeywordIcons().includes(i));
  state.selectedToneIcons = state.selectedToneIcons.filter((i) => allToneIcons().includes(i));
  save();
  render();
});

$('#analyze').addEventListener('click', analyzeArticle);
$('#illustrate-headline').addEventListener('click', () => onGenerate('headline_image'));
$('#search-styles').addEventListener('click', searchStyles);
$('#style-query').addEventListener('keydown', (e) => e.key === 'Enter' && searchStyles());
$('#recommend-for-subject').addEventListener('click', recommendForSubject);
$('#discard').addEventListener('click', discardMarked);
$('#clear-marks').addEventListener('click', () => { ui.discardMarks.clear(); renderGallery(); });
$('#reset').addEventListener('click', () => {
  if (!confirm('Clear the article, selections and gallery?')) return;
  state = freshState();
  ui.discardMarks.clear();
  save();
  render();
});

const bindInput = (sel, field) => $(sel).addEventListener('input', (e) => { state[field] = e.target.value; save(); });
bindInput('#article', 'article');
bindInput('#headline', 'headline');
bindInput('#custom-subject', 'customSubject');
bindInput('#custom-prompt', 'customPrompt');
const bindSelect = (sel, field) => $(sel).addEventListener('change', (e) => { state[field] = e.target.value; save(); });
bindSelect('#style-subject', 'styleSubject');
bindSelect('#searched-subject', 'searchedStyleSubject');
bindSelect('#default-subject', 'defaultStyleSubject');

async function loadConfig() {
  try {
    ui.config = await api('/api/config');
  } catch (e) {
    toast(`Server unreachable: ${e.message}`);
  }
  render();
  if (ui.config?.styleKnowledgeBase.status === 'building') setTimeout(loadConfig, 4000);
}

render();
loadConfig();
