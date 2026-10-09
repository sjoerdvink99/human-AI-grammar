// Idea Studio front end. Names follow the design's identifiers (see README "Design → code").
const STORE_KEY = 'idea-studio-v1';
const PROCESS_LABEL = { 1: 'Ideas', 2: 'From image', 5: 'Blend reference', 6: 'Refine', 7: 'Next scene' };

const initialState = () => ({
  designInstruction: '',          // design_instruction
  creativeScores: [3, 6, 9],      // creative_scores* (shared by all generation steps)
  inputImage: null,               // input_image {id, url}
  batches: [],                    // candidate collections (descriptions* + keywords* + images*)
  current: null,                  // idea_1 + idea_description_1 + keywords_1*  {image, description, keywords}
  history: [],                    // earlier ideas (loop rounds of processes 5 and 6 are kept here)
  searchKeyword: null,            // search_keyword (selection)
  referenceImages: [],            // reference_images*
  referenceStatus: null,
});

let state = load();

function load() {
  try {
    const s = { ...initialState(), ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') };
    for (const b of s.batches) if (!['done', 'error'].includes(b.stage)) { b.stage = 'error'; b.error = 'Interrupted — regenerate to retry.'; }
    if (s.referenceStatus === 'loading') s.referenceStatus = null;
    return s;
  } catch { return initialState(); }
}
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }

// ---------- helpers ----------
function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) n.append(c.nodeType ? c : String(c));
  return n;
}
const $ = (id) => document.getElementById(id);
const uid = () => Math.random().toString(36).slice(2, 10);

async function api(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 5000);
}
function update() { save(); render(); }

// ---------- generation pipeline shared by processes 1, 2, 5, 6, 7 ----------
// [model_1 translate]~ (P2, P5) -> [model_2|5|6 ...]~ -> [model_3 extract] -> [model_4 generate]~
async function runBatch(batch) {
  try {
    batch.error = null;
    batch.items = [];
    if (batch.process === 2 && !batch.context.caption) {          // input_image -> image_caption
      batch.stage = 'caption'; update();
      batch.context.caption = (await api('POST', '/api/caption', { imageId: batch.request.imageId })).caption;
    }
    if (batch.process === 5 && !batch.context.caption) {          // reference_image -> reference_caption
      batch.stage = 'caption'; update();
      batch.context.caption = (await api('POST', '/api/caption', { referenceUrl: batch.request.referenceUrl })).caption;
    }

    batch.stage = 'describe'; update();
    const r = batch.request;
    const call = {
      1: () => api('POST', '/api/generate', { designInstruction: r.designInstruction, scores: r.scores }),
      2: () => api('POST', '/api/generate', { designInstruction: r.designInstruction, imageCaption: batch.context.caption, scores: r.scores }),
      5: () => api('POST', '/api/combine', { ideaDescription: r.ideaDescription, searchKeyword: r.searchKeyword, referenceCaption: batch.context.caption, scores: r.scores }),
      6: () => api('POST', '/api/refine', { ideaDescription: r.ideaDescription, refinementInstruction: r.refinementInstruction, scores: r.scores }),
      7: () => api('POST', '/api/generate', { ideaDescription: r.ideaDescription, nextSceneInstruction: r.nextSceneInstruction, scores: r.scores }),
    }[batch.process];
    batch.items = (await call()).items.map((it) => ({ ...it, keywords: null, image: null, drawing: false }));

    batch.stage = 'extract'; update();
    const { keywords } = await api('POST', '/api/extract', { descriptions: batch.items.map((i) => i.description) });
    batch.items.forEach((it, i) => (it.keywords = keywords[i] || []));

    batch.stage = 'draw'; update();
    await Promise.all(batch.items.map((it) => drawItem(batch, it)));
    batch.stage = 'done'; update();
  } catch (e) {
    batch.stage = 'error'; batch.error = e.message; update();
  }
}

async function drawItem(batch, item) {
  item.drawing = true; item.drawError = null; update();
  try {
    item.image = (await api('POST', '/api/visualize', { description: item.description, keywords: item.keywords })).url;
  } catch (e) { item.drawError = e.message; }
  item.drawing = false; update();
}

function startBatch(process, request, context = {}) {
  const batch = { id: uid(), process, request, context, stage: 'queued', items: [], createdAt: Date.now() };
  state.batches.unshift(batch);
  runBatch(batch);
}

function scoresOrWarn() {
  if (!state.creativeScores.length) { toast('Add at least one creative score.'); return null; }
  return [...state.creativeScores];
}

// ---------- process 1 & 2 ----------
function generateIdeas() {
  const designInstruction = $('design-instruction').value.trim();
  if (!designInstruction) return toast('Write a design instruction first.');
  const scores = scoresOrWarn(); if (!scores) return;
  startBatch(1, { designInstruction, scores }, { text: designInstruction });
}
function generateFromImage() {
  const designInstruction = $('design-instruction').value.trim();
  if (!designInstruction) return toast('Write a design instruction first.');
  if (!state.inputImage) return toast('Add an input image first.');
  const scores = scoresOrWarn(); if (!scores) return;
  startBatch(2, { designInstruction, imageId: state.inputImage.id, scores }, { text: designInstruction, thumb: state.inputImage.url });
}

// ---------- process 3 (and loop closure of 5 and 6): [human select] ----------
function selectIdea(batch, item) {
  if (!item.image) return;
  const idea = { id: uid(), image: item.image, description: item.description, keywords: item.keywords || [], from: batch.process };
  state.current = idea;
  state.history.push(idea);
  if (batch.process !== 5) { state.searchKeyword = null; state.referenceImages = []; state.referenceStatus = null; }
  update();
}
function restoreIdea(idea) {
  state.current = idea; state.searchKeyword = null; state.referenceImages = []; state.referenceStatus = null; update();
}

// ---------- process 4: [human select] keyword -> [tool execute] search ----------
async function selectKeyword(keyword) {
  state.searchKeyword = keyword; state.referenceImages = []; state.referenceStatus = 'loading'; update();
  try {
    const { results } = await api('GET', `/api/search?q=${encodeURIComponent(keyword)}`);
    if (state.searchKeyword !== keyword) return;
    state.referenceImages = results; state.referenceStatus = results.length ? null : 'No images found for this keyword.';
  } catch (e) { state.referenceStatus = e.message; }
  update();
}

// ---------- process 5: [human select] reference_image -> model_1 -> model_5 -> model_3 -> model_4 ----------
function blendReference(ref) {
  const scores = scoresOrWarn(); if (!scores || !state.current) return;
  startBatch(5,
    { ideaDescription: state.current.description, searchKeyword: state.searchKeyword, referenceUrl: ref.thumb, scores },
    { text: `“${state.searchKeyword}” ← ${ref.title}`, thumb: ref.thumb });
}

// ---------- process 6: [human specify] refinement_instruction ----------
function refineIdea(ev) {
  ev.preventDefault();
  const refinementInstruction = $('refinement-instruction').value.trim();
  if (!refinementInstruction) return toast('Describe the change you want.');
  const scores = scoresOrWarn(); if (!scores || !state.current) return;
  startBatch(6, { ideaDescription: state.current.description, refinementInstruction, scores }, { text: refinementInstruction, thumb: state.current.image });
  $('refinement-instruction').value = '';
}

// ---------- process 7: [human specify] next_scene_instruction ----------
function nextScene(ev) {
  ev.preventDefault();
  const nextSceneInstruction = $('next-scene-instruction').value.trim();
  if (!nextSceneInstruction) return toast('Describe what happens next.');
  const scores = scoresOrWarn(); if (!scores || !state.current) return;
  startBatch(7, { ideaDescription: state.current.description, nextSceneInstruction, scores }, { text: nextSceneInstruction, thumb: state.current.image });
  $('next-scene-instruction').value = '';
}

// ---------- input image ----------
async function onInputImage(file) {
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) return toast('Image must be under 10 MB.');
  const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  try { state.inputImage = await api('POST', '/api/upload', { dataUrl }); update(); } catch (e) { toast(e.message); }
}

// ---------- rendering ----------
function renderScores() {
  const ol = $('scores'); ol.replaceChildren();
  state.creativeScores.forEach((s, i) => {
    const out = el('output', {}, s);
    ol.append(el('li', {},
      el('input', { type: 'range', min: 1, max: 10, step: 1, value: s, 'aria-label': `Creative score ${i + 1}`,
        oninput: (e) => { state.creativeScores[i] = Number(e.target.value); out.textContent = e.target.value; save(); } }),
      out,
      el('button', { title: 'Remove', onclick: () => { state.creativeScores.splice(i, 1); update(); } }, '×')));
  });
  $('add-score').disabled = state.creativeScores.length >= 6;
}

const STAGE_TEXT = { queued: 'Starting…', caption: 'Reading the image…', describe: 'Writing idea descriptions…', extract: 'Extracting keywords…', draw: 'Drawing sketches…' };

function renderBatch(b) {
  const busy = !['done', 'error'].includes(b.stage);
  const chosenImage = state.current?.image;
  return el('div', { class: 'batch' },
    el('div', { class: 'batch-head' },
      el('span', { class: 'tag' }, `P${b.process} · ${PROCESS_LABEL[b.process]}`),
      el('span', { class: 'title', title: b.context.text || '' }, b.context.text || ''),
      busy ? el('span', { class: 'status' }, el('span', { class: 'spinner' }), ' ', STAGE_TEXT[b.stage]) : null,
      el('button', { class: 'small', disabled: busy, title: 'Run the generation again with the same inputs', onclick: () => runBatch(b) }, '↻ Regenerate'),
      el('button', { class: 'small ghost', disabled: busy, title: 'Remove this batch', onclick: () => { state.batches = state.batches.filter((x) => x !== b); update(); } }, '✕')),
    b.context.caption || b.context.thumb ? el('div', { class: 'batch-context' },
      b.context.thumb ? el('img', { src: b.context.thumb, alt: '' }) : null,
      b.context.caption ? el('span', {}, el('b', {}, b.process === 5 ? 'Reference caption: ' : 'Image caption: '), b.context.caption) : null) : null,
    b.error ? el('p', { class: 'status error' }, b.error) : null,
    el('div', { class: 'cards' }, b.items.map((it) => {
      const ready = !!it.image;
      return el('div', {
        class: `card ${ready ? 'selectable' : ''} ${ready && it.image === chosenImage ? 'chosen' : ''}`,
        title: ready ? 'Make this the current idea' : '',
        onclick: () => selectIdea(b, it),
      },
      el('div', { class: 'img' },
        it.image ? el('img', { src: it.image, alt: it.description }) : it.drawing ? el('span', { class: 'spinner' }) : it.drawError ? el('span', { class: 'status error' }, it.drawError) : 'waiting for keywords…',
        !it.drawing && it.keywords ? el('button', { class: 'redraw', title: 'Draw this description again', onclick: (e) => { e.stopPropagation(); drawItem(b, it); } }, '↻ redraw') : null),
      el('div', { class: 'body' },
        el('div', { class: 'score' }, `creative score ${it.score}`),
        el('div', {}, it.description),
        it.keywords ? el('div', { class: 'chips' }, it.keywords.map((k) => el('span', { class: 'chip' }, k))) : null));
    })));
}

function renderCurrent() {
  const c = state.current;
  $('current-empty').hidden = !!c; $('current-body').hidden = !c;
  if (!c) return;
  $('current-image').src = c.image;
  $('current-description').textContent = c.description;
  $('current-keywords').replaceChildren(...c.keywords.map((k) =>
    el('button', { class: `chip ${k === state.searchKeyword ? 'active' : ''}`, onclick: () => selectKeyword(k) }, k)));

  $('references').hidden = !state.searchKeyword;
  $('search-keyword').textContent = state.searchKeyword || '';
  const grid = $('reference-grid');
  if (state.referenceStatus === 'loading') grid.replaceChildren(el('span', { class: 'spinner' }));
  else if (state.referenceStatus) grid.replaceChildren(el('span', { class: 'muted' }, state.referenceStatus));
  else grid.replaceChildren(...state.referenceImages.map((r) =>
    el('button', { title: `${r.title} — click to blend into the idea`, onclick: () => blendReference(r) }, el('img', { src: r.thumb, alt: r.title, loading: 'lazy' }))));

  $('history').replaceChildren(...state.history.map((h, i) =>
    el('button', { class: h.id === c.id ? 'now' : '', title: `#${i + 1}: ${h.description}`, onclick: () => restoreIdea(h) }, el('img', { src: h.image, alt: '' }))));
}

function render() {
  renderScores();
  const list = $('batch-list');
  list.replaceChildren(...(state.batches.length ? state.batches.map(renderBatch)
    : [el('p', { class: 'muted empty' }, 'Generated ideas will appear here. Click one to make it the current idea.')]));
  const prev = $('input-image-preview');
  prev.replaceChildren(...(state.inputImage
    ? [el('img', { src: state.inputImage.url, alt: 'input image' }), el('button', { class: 'small remove', onclick: () => { state.inputImage = null; $('input-image').value = ''; update(); } }, 'Remove image')]
    : ['Drop or choose an image to start from']));
  $('generate-from-image').disabled = !state.inputImage;
  renderCurrent();
}

// ---------- wiring ----------
$('design-instruction').value = state.designInstruction;
$('design-instruction').addEventListener('input', (e) => { state.designInstruction = e.target.value; save(); });
$('add-score').addEventListener('click', () => { if (state.creativeScores.length < 6) { state.creativeScores.push(5); update(); } });
$('generate').addEventListener('click', generateIdeas);
$('generate-from-image').addEventListener('click', generateFromImage);
$('input-image').addEventListener('change', (e) => onInputImage(e.target.files[0]));
const dz = $('input-image-box');
dz.addEventListener('dragover', (e) => e.preventDefault());
dz.addEventListener('drop', (e) => { e.preventDefault(); onInputImage(e.dataTransfer.files[0]); });
$('refine-form').addEventListener('submit', refineIdea);
$('next-form').addEventListener('submit', nextScene);
$('reset').addEventListener('click', () => { if (confirm('Clear this session?')) { state = initialState(); $('design-instruction').value = ''; update(); } });
render();
