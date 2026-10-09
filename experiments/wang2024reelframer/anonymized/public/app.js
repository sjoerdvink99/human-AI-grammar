import { esc, renderAlignment, svgSrc, BEAT_COLORS } from './views.js';

// ---------------------------------------------------------------------------
// Application state. Names follow design.json identifiers (without versions);
// versions are tracked as counters so r4_1 → r4_2, r6_1 → r6_2, r9_1 → r9_2 are visible.
// ---------------------------------------------------------------------------
const EMPTY = {
  source: '',            // r1  artifact language
  concepts: null,        // r2  artifact record
  focus: null,           // r3  selection categorical (a concept id)
  plan: null,            // r4  artifact record
  planVersion: 0,
  storyPrompt: '',       // r5  instruction language
  story: '',             // r6  artifact language
  storyVersion: 0,
  matches: null,         // r7* selection language (spans in r6)
  matchedVersion: 0,     // which r6 version r7/r8 refer to
  design: null,          // r9  artifact record
  designVersion: 0,
  assetPrompts: [],      // r10* instruction language
  characterImages: [],   // r11* artifact visual
  settingImages: [],     // r12* artifact visual
  pages: [],             // r13* artifact record
  pagePrompts: [],       // r14* instruction language
  pageImages: [],        // r15* artifact visual
  bookHtml: '',          // r16 artifact multimodal
};
const KEY = 'storybook-studio-v1';
let state = loadState();
let busy = false;

function loadState() {
  try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...EMPTY }; }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { toast('Could not save locally (storage full); your work stays in this tab.'); }
}

const $ = (s) => document.querySelector(s);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
async function withBusy(text, fn) {
  if (busy) return;
  busy = true;
  $('#busy-text').textContent = text;
  $('#busy').hidden = false;
  document.body.classList.add('is-busy');
  try { return await fn(); }
  catch (e) { toast(e.message); }
  finally {
    busy = false;
    $('#busy').hidden = true;
    document.body.classList.remove('is-busy');
    renderAll();
  }
}
function setBusyText(t) { $('#busy-text').textContent = t; }
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 7000);
}
function showTab(name) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${name}`));
}

// ---------------------------------------------------------------------------
// Process 1
// ---------------------------------------------------------------------------

// P1.1 [model_1 extract]~ r1 → r2
async function extract() {
  state.source = $('#source').value;
  await withBusy('Reading the material and finding concepts…', async () => {
    const { concepts } = await api('/api/extract', { source: state.source });
    Object.assign(state, { ...EMPTY, source: state.source, concepts });
    save();
  });
}

// P1.2 [human select] r3 — one concept from the fixed set r2
function selectFocus(id) {
  state.focus = id;
  save();
  renderConcepts();
}

// P1.3 [model_1 generate]~ r1 + r3 → r4_1
async function planStory() {
  await withBusy('Planning a story around the concept…', async () => {
    const { plan } = await api('/api/plan', { source: state.source, concepts: state.concepts, focus: state.focus });
    state.plan = plan;
    state.planVersion = 1;
    save();
  });
}

// P1.4 [human modify] r4_1 → r4_2 (read from the plan form)
function readPlanForm() {
  const f = $('#plan').elements;
  return {
    title: f.title.value,
    audienceAge: Number(f.audienceAge.value),
    learningGoal: f.learningGoal.value,
    setting: f.setting.value,
    characters: f.characters.value.split('\n').map((s) => s.trim()).filter(Boolean),
    beats: [...document.querySelectorAll('#beats textarea')].map((t, i) => ({ id: `b${i + 1}`, summary: t.value.trim() })).filter((b) => b.summary)
      .map((b, i) => ({ ...b, id: `b${i + 1}` })),
  };
}
function commitPlanEdits() {
  const edited = readPlanForm();
  if (JSON.stringify(edited) !== JSON.stringify(state.plan)) {
    state.plan = edited;
    state.planVersion += 1;
  }
}

// P1.5 [tool compose] → r5, P1.6 [model_1 generate]~ → r6_1, then P1.7/P1.8
async function writeStory() {
  commitPlanEdits();
  await withBusy('Writing the story…', async () => {
    const { storyPrompt, story } = await api('/api/story', { plan: state.plan });
    Object.assign(state, { storyPrompt, story, storyVersion: 1, matches: null, matchedVersion: 0 });
    save();
    showTab('story');
    renderAll();
    setBusyText('Checking the story against the plan…');
    await matchStory();
  });
}

// P1.7 [model_2 match] r4_2 + r6 → r7*;  P1.8 [tool translate] → r8 (rendered in renderAlignmentView)
async function matchStory() {
  const { matches } = await api('/api/match', { plan: state.plan, story: state.story });
  state.matches = matches;
  state.matchedVersion = state.storyVersion;
  save();
}

// P1.9 [human modify] r6_1 → r6_2, then re-run P1.7 and P1.8
async function saveStoryEdits() {
  const text = $('#story-edit').value.trim();
  if (text === state.story) { setStoryMode('read'); return; }
  state.story = text;
  state.storyVersion += 1;
  state.matches = null; // r8 belongs to the previous version; it disappears until re-checked
  save();
  setStoryMode('read');
  await withBusy('Re-checking the edited story against the plan…', matchStory);
}

let storyMode = 'read';
function setStoryMode(m) {
  storyMode = m;
  renderStory();
}

// ---------------------------------------------------------------------------
// Process 2 — continues from r4_2 + r6_2
// ---------------------------------------------------------------------------

// P2.1 [model_1 generate]~ → r9_1; P2.2 [tool compose] → r10*; P2.3 [model_3 generate]~ → r11*, r12*
async function startIllustrations() {
  if (storyMode === 'edit') await saveStoryEdits();
  showTab('art');
  await withBusy('Designing the look of the book…', async () => {
    const { design } = await api('/api/visual-design', { plan: state.plan, story: state.story });
    state.design = design;
    state.designVersion = 1;
    Object.assign(state, { characterImages: [], settingImages: [], pages: [], pagePrompts: [], pageImages: [], bookHtml: '' });
    save();
    renderAll();
    setBusyText('Drawing characters and places (this can take a few minutes)…');
    await drawAssets();
  });
}
async function drawAssets() {
  const out = await api('/api/assets', { design: state.design });
  Object.assign(state, { design: out.design, assetPrompts: out.assetPrompts, characterImages: out.characterImages, settingImages: out.settingImages });
  save();
  const failed = [...out.characterImages, ...out.settingImages].filter((x) => !x.svg).length;
  if (failed) toast(`${failed} image(s) could not be drawn — use “Redraw” on them.`);
}

// P2.4 [human modify] r9_1 → r9_2, then P2.2 + P2.3 again
function readDesignForm() {
  const f = $('#design').elements;
  return {
    artStyle: f.artStyle.value,
    palette: f.palette.value.split(',').map((s) => s.trim()).filter(Boolean),
    characters: [...document.querySelectorAll('#design-chars .item')].map((el) => ({ name: el.querySelector('input').value.trim(), appearance: el.querySelector('textarea').value.trim() })).filter((c) => c.name),
    settings: [...document.querySelectorAll('#design-settings .item')].map((el) => ({ name: el.querySelector('input').value.trim(), look: el.querySelector('textarea').value.trim() })).filter((s) => s.name),
  };
}
async function saveDesignAndRedraw() {
  state.design = readDesignForm();
  state.designVersion += 1;
  Object.assign(state, { pages: [], pagePrompts: [], pageImages: [], bookHtml: '' });
  save();
  await withBusy('Redrawing characters and places…', drawAssets);
}

// Regeneration of one generated image (the `~` on P2.3)
async function redrawOne(kind, name) {
  const list = kind === 'character' ? state.characterImages : state.settingImages;
  const item = list.find((x) => x.name === name);
  if (!item) return;
  await withBusy(`Redrawing ${name}…`, async () => {
    const { svg } = await api('/api/regenerate-image', { prompt: item.prompt, kind });
    item.svg = svg;
    item.error = null;
    save();
  });
}

// ---------------------------------------------------------------------------
// Process 3 — continues from r6_2 + r9_2 + r11_2* + r12_2*
// ---------------------------------------------------------------------------
function stage(name, status) {
  const li = document.querySelector(`#pipeline [data-stage="${name}"]`);
  if (li) li.dataset.status = status;
}
async function makeBook() {
  showTab('book');
  $('#pipeline').hidden = false;
  document.querySelectorAll('#pipeline li').forEach((li) => delete li.dataset.status);
  await withBusy('Making the storybook…', async () => {
    // P3.1 [model_1 generate]~ → r13*
    stage('pages', 'running');
    setBusyText('Splitting the story into pages…');
    const { pages } = await api('/api/pages', {
      story: state.story, design: state.design, characterImages: state.characterImages, settingImages: state.settingImages,
    });
    state.pages = pages;
    stage('pages', 'done');
    // P3.2 [tool compose] → r14*, P3.3 [model_3 generate]~ → r15*
    stage('prompts', 'running');
    stage('images', 'running');
    setBusyText(`Illustrating ${pages.length} pages (this can take a few minutes)…`);
    const { pagePrompts, pageImages } = await api('/api/page-images', { pages, design: state.design });
    Object.assign(state, { pagePrompts, pageImages });
    stage('prompts', 'done');
    stage('images', 'done');
    // P3.4 [tool compose] → r16
    stage('book', 'running');
    const { html } = await api('/api/storybook', { title: state.plan?.title, pages, pageImages });
    state.bookHtml = html;
    stage('book', 'done');
    save();
    const failed = pageImages.filter((p) => !p.svg).length;
    if (failed) toast(`${failed} page illustration(s) failed; press “Make again” to retry.`);
  });
}
function downloadBook() {
  const blob = new Blob([state.bookHtml], { type: 'text/html' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(state.plan?.title || 'storybook').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.html`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
function renderConcepts() {
  $('#concepts-wrap').hidden = !state.concepts;
  if (!state.concepts) return;
  $('#concepts').innerHTML = `<p class="topic">Topic: <b>${esc(state.concepts.topic)}</b></p>` + state.concepts.concepts.map((c) => `
    <button type="button" class="concept ${state.focus === c.id ? 'selected' : ''}" data-id="${esc(c.id)}" aria-pressed="${state.focus === c.id}">
      <b>${esc(c.name)}</b><span>${esc(c.explanation)}</span>
    </button>`).join('');
  $('#btn-plan').disabled = !state.focus;
}

function beatItem(text = '') {
  const li = document.createElement('li');
  li.innerHTML = `<textarea rows="2"></textarea><button type="button" class="ghost x" title="Remove beat">×</button>`;
  li.querySelector('textarea').value = text;
  li.querySelector('button').onclick = () => li.remove();
  return li;
}
function renderPlan() {
  const p = state.plan;
  $('#plan').hidden = !p;
  $('#plan-empty').hidden = !!p;
  $('#plan-version').textContent = p ? `r4_${state.planVersion}` : 'r4';
  if (!p) return;
  const f = $('#plan').elements;
  f.title.value = p.title;
  f.audienceAge.value = p.audienceAge;
  f.learningGoal.value = p.learningGoal;
  f.setting.value = p.setting;
  f.characters.value = p.characters.join('\n');
  const ol = $('#beats');
  ol.innerHTML = '';
  p.beats.forEach((b) => ol.appendChild(beatItem(b.summary)));
}

function renderStory() {
  const has = !!state.story;
  $('#story-wrap').hidden = !has;
  $('#story-empty').hidden = has;
  $('#story-version').textContent = has ? `r6_${state.storyVersion}` : 'r6';
  if (!has) { $('#alignment').innerHTML = '<p class="hint">The check runs after the story is written.</p>'; return; }
  $('#story-prompt').textContent = state.storyPrompt;
  $('#mode-read').classList.toggle('active', storyMode === 'read');
  $('#mode-edit').classList.toggle('active', storyMode === 'edit');
  $('#story-read').hidden = storyMode !== 'read';
  $('#story-edit').hidden = storyMode !== 'edit';
  $('#btn-save-story').hidden = storyMode !== 'edit';
  if (storyMode === 'edit' && document.activeElement !== $('#story-edit')) $('#story-edit').value = state.story;
  renderAlignmentView();
}

// r8: the visual produced by P1.8 [tool translate]
function renderAlignmentView() {
  const current = state.matches && state.matchedVersion === state.storyVersion;
  if (!current) {
    $('#story-read').innerHTML = esc(state.story).replace(/\n/g, '<br>');
    $('#alignment').innerHTML = `<p class="hint">${busy ? 'Checking…' : 'Not checked yet for this version.'}</p>
      <button id="btn-recheck" class="ghost">Check now</button>`;
    $('#btn-recheck').onclick = () => withBusy('Checking the story against the plan…', matchStory);
    return;
  }
  const v = renderAlignment(state.plan, state.story, state.matches);
  $('#story-read').innerHTML = v.storyHtml;
  $('#alignment').innerHTML = `
    <p class="score ${v.coverage === v.total ? 'ok' : 'warn'}">${v.coverage} of ${v.total} plan beats appear in the story</p>
    ${v.chartSvg}
    <ol class="legend">${state.plan.beats.map((b, i) => {
      const n = state.matches.filter((m) => m.beatId === b.id).length;
      return `<li data-beat="${b.id}"><span class="sw" style="background:${BEAT_COLORS[i % BEAT_COLORS.length]}"></span>${esc(b.summary)} ${n ? '' : '<em class="missing">(missing)</em>'}</li>`;
    }).join('')}</ol>
    <p class="hint">Hover a beat to find it in the story. Edit the text and press “Save edits &amp; re-check” to update this view.</p>`;
  document.querySelectorAll('#alignment [data-beat]').forEach((el) => {
    el.onmouseenter = () => document.querySelectorAll(`#story-read mark[data-beat="${el.dataset.beat}"]`).forEach((m) => m.classList.add('focus'));
    el.onmouseleave = () => document.querySelectorAll('#story-read mark.focus').forEach((m) => m.classList.remove('focus'));
    el.onclick = () => document.querySelector(`#story-read mark[data-beat="${el.dataset.beat}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}

function designItem(name, text, placeholder) {
  const div = document.createElement('div');
  div.className = 'item';
  div.innerHTML = `<input placeholder="Name"><textarea rows="3" placeholder="${placeholder}"></textarea>`;
  div.querySelector('input').value = name;
  div.querySelector('textarea').value = text;
  return div;
}
function renderDesign() {
  const d = state.design;
  $('#design').hidden = !d;
  $('#design-empty').hidden = !!d;
  $('#design-version').textContent = d ? `r9_${state.designVersion}` : 'r9';
  if (!d) return;
  const f = $('#design').elements;
  f.artStyle.value = d.artStyle;
  f.palette.value = d.palette.join(', ');
  $('#palette-swatches').innerHTML = d.palette.map((c) => `<span style="background:${esc(c)}" title="${esc(c)}"></span>`).join('');
  const chars = $('#design-chars'); chars.innerHTML = '';
  d.characters.forEach((c) => chars.appendChild(designItem(c.name, c.appearance, 'What they look like')));
  const sets = $('#design-settings'); sets.innerHTML = '';
  d.settings.forEach((s) => sets.appendChild(designItem(s.name, s.look, 'What it looks like')));
}
function galleryHtml(items, kind) {
  if (!items.length) return '<p class="hint">Nothing drawn yet.</p>';
  return items.map((x) => `
    <figure class="card ${kind}">
      ${x.svg ? `<img alt="${esc(x.name)}" src="${svgSrc(x.svg)}">` : `<div class="noimg">${esc(x.error || 'not drawn')}</div>`}
      <figcaption><b>${esc(x.name)}</b>
        <button class="ghost small" data-redraw="${kind}" data-name="${esc(x.name)}">Redraw</button>
        <details><summary>prompt <small class="rid">r10</small></summary><p>${esc(x.prompt)}</p></details>
      </figcaption>
    </figure>`).join('');
}
function renderGalleries() {
  $('#char-gallery').innerHTML = galleryHtml(state.characterImages, 'character');
  $('#setting-gallery').innerHTML = galleryHtml(state.settingImages, 'setting');
  document.querySelectorAll('[data-redraw]').forEach((b) => (b.onclick = () => redrawOne(b.dataset.redraw, b.dataset.name)));
  $('#btn-make-book').hidden = !(state.characterImages.length || state.settingImages.length);
}
function renderBook() {
  const has = !!state.bookHtml;
  $('#book-empty').hidden = has || !$('#pipeline').hidden;
  $('#book').hidden = !has;
  $('#book-actions').hidden = !has;
  if (has && $('#book').srcdoc !== state.bookHtml) $('#book').srcdoc = state.bookHtml;
}
function renderAll() {
  $('#source').value = state.source;
  renderConcepts();
  renderPlan();
  renderStory();
  renderDesign();
  renderGalleries();
  renderBook();
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------
document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
$('#source').addEventListener('input', (e) => { state.source = e.target.value; save(); });
$('#btn-extract').onclick = extract;
$('#concepts').onclick = (e) => { const b = e.target.closest('.concept'); if (b && !busy) selectFocus(b.dataset.id); };
$('#btn-plan').onclick = planStory;
$('#btn-add-beat').onclick = () => $('#beats').appendChild(beatItem());
$('#plan').onsubmit = (e) => { e.preventDefault(); writeStory(); };
$('#mode-read').onclick = () => (storyMode === 'edit' ? saveStoryEdits() : null);
$('#mode-edit').onclick = () => setStoryMode('edit');
$('#btn-save-story').onclick = saveStoryEdits;
$('#btn-regen-story').onclick = () => { if (confirm('Replace the current story with a fresh one written from the plan?')) writeStory(); };
$('#btn-to-art').onclick = startIllustrations;
$('#design').onsubmit = (e) => { e.preventDefault(); saveDesignAndRedraw(); };
$('#design').elements.palette.addEventListener('input', (e) => {
  $('#palette-swatches').innerHTML = e.target.value.split(',').map((c) => c.trim()).filter((c) => /^#[0-9a-f]{3,8}$/i.test(c)).map((c) => `<span style="background:${c}"></span>`).join('');
});
$('#btn-make-book').onclick = makeBook;
$('#btn-remake').onclick = makeBook;
$('#btn-download').onclick = downloadBook;
$('#reset').onclick = () => { if (confirm('Start a new project? This clears the current one.')) { state = { ...EMPTY }; save(); storyMode = 'read'; renderAll(); showTab('source'); } };

renderAll();
