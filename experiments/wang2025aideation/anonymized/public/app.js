// System X frontend. State names follow the design's identifiers (see README "Design mapping").
const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = {
  settings: { count: 4, divergence: 0.5, detail: 0.5 }, // r2
  upload: null,        // r6  {id, url}
  batches: [],         // r3/r4/r5, r8/r9/r10, r18/r19/r20, r22/r23/r24, r26/r27/r28
  current: null,       // r11 (image) + r12 (prompt) + r13 (keywords)
  history: [],         // earlier versions of current (loop rounds)
  keyword: null,       // r14
  references: null,    // r15*  (null = not retrieved; [] = none)
  referencesLoading: false,
  reference: null,     // r16
};
let batchSeq = 0;

async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}
function setStatus(msg) { $('#status').textContent = msg || ''; }

// ---------- shared pipeline: [model_2|model_5|model_6] -> [model_3 extract] -> [model_4 generate]~ ----------
async function runPipeline(batch, getPrompts) {
  state.batches.unshift(batch);
  try {
    batch.stage = batch.describeFirst ? 'Describing image…' : 'Writing prompts…';
    render();
    const prompts = await getPrompts(batch);
    batch.items = prompts.map(prompt => ({ prompt, keywords: null, image: null, status: 'pending' }));
    batch.stage = 'Extracting keywords…'; render();
    await extractFor(batch);
    batch.stage = 'Rendering images…'; render();
    await Promise.all(batch.items.map(item => renderItem(item)));
    batch.stage = null;
  } catch (e) {
    batch.stage = null; batch.error = e.message;
  }
  render();
}

async function extractFor(batch) {
  try {
    const { keywords } = await api('/api/extract', { prompts: batch.items.map(i => i.prompt) });
    batch.items.forEach((it, i) => (it.keywords = keywords[i] ?? []));
  } catch (e) {
    batch.items.forEach(it => (it.keywords = []));
    batch.keywordError = e.message;
  }
}

async function renderItem(item) {
  item.status = 'rendering'; item.error = null; render();
  try {
    item.image = await api('/api/render', { prompt: item.prompt, keywords: item.keywords ?? [] });
    item.status = 'done';
  } catch (e) { item.status = 'error'; item.error = e.message; }
  render();
}

// ---------- Process 1 & 2 ----------
async function startGeneration() {
  const idea = $('#idea').value.trim(); // r1
  if (!idea) { setStatus('Write your idea first.'); return; }
  const settings = { ...state.settings };
  const upload = state.upload;
  const batch = {
    id: ++batchSeq, process: upload ? 2 : 1,
    title: upload ? 'From idea + reference image' : 'From idea',
    instruction: idea, items: [], describeFirst: !!upload, selectable: true,
  };
  await runPipeline(batch, async b => {
    let imageDescription;
    if (upload) {
      // [model_1 translate]~ : r6 -> r7
      ({ description: imageDescription } = await api('/api/translate', { imageId: upload.id }));
      b.sourceDescription = imageDescription; b.stage = 'Writing prompts…'; render();
    }
    // [model_2 generate]~
    return (await api('/api/generate', { idea, imageDescription, settings })).prompts;
  });
}

// ---------- Process 3 (and closing select of 5/6): choose a candidate as current ----------
function selectCandidate(batchId, idx) {
  const batch = state.batches.find(b => b.id === batchId);
  const item = batch?.items[idx];
  if (!item?.image) return;
  if (state.current) state.history.unshift(state.current);
  state.current = { image: item.image, prompt: item.prompt, keywords: item.keywords ?? [], from: batch.title };
  state.keyword = null; state.references = null; state.reference = null;
  render();
}

function revertTo(idx) {
  const prev = state.history[idx];
  if (!prev) return;
  state.history.splice(idx, 1);
  if (state.current) state.history.unshift(state.current);
  state.current = prev;
  state.keyword = null; state.references = null; state.reference = null;
  render();
}

// ---------- Process 4: [human select] keyword -> [tool execute] retrieval ----------
async function selectKeyword(kw) {
  state.keyword = kw; state.references = null; state.referencesLoading = true; state.reference = null;
  render();
  try {
    const { images } = await api('/api/retrieve', { keyword: kw, excludeId: state.current.image.id });
    if (state.keyword === kw) state.references = images;
  } catch (e) { state.references = []; setStatus(e.message); }
  state.referencesLoading = false;
  render();
}

// ---------- Process 5: [human select] reference -> model_1 -> model_5 -> model_3 -> model_4 ----------
async function useReference(idx) {
  const ref = state.references?.[idx];
  if (!ref || !state.current || !state.keyword) return;
  state.reference = ref; // r16
  const { prompt } = state.current; const keyword = state.keyword; const settings = { ...state.settings };
  const batch = {
    id: ++batchSeq, process: 5, title: `“${keyword}” like reference`, instruction: `Restyle “${keyword}” after a reference image`,
    referenceUrl: ref.url, items: [], describeFirst: true, selectable: true, loop: true,
  };
  await runPipeline(batch, async b => {
    const { description } = await api('/api/translate', { imageId: ref.id, focus: keyword }); // r17
    b.sourceDescription = description; b.stage = 'Rewriting prompt…'; render();
    return (await api('/api/modify/reference', { prompt, keyword, description, settings })).prompts; // r18*
  });
}

// ---------- Process 6: [human specify] instruction -> model_6 modify ----------
async function applyEdit() {
  const instruction = $('#edit-instruction')?.value.trim(); // r21
  if (!instruction || !state.current) return;
  const { prompt } = state.current; const settings = { ...state.settings };
  const batch = { id: ++batchSeq, process: 6, title: 'Edited', instruction, items: [], selectable: true, loop: true };
  $('#edit-instruction').value = '';
  await runPipeline(batch, async () => (await api('/api/modify/instruction', { prompt, instruction, settings })).prompts);
}

// ---------- Process 7: [human specify] new direction -> model_2 generate ----------
async function newDirection() {
  const idea = $('#direction-instruction')?.value.trim(); // r25
  if (!idea || !state.current) return;
  const currentPrompt = state.current.prompt; const settings = { ...state.settings }; // r12 + r2_5
  const batch = { id: ++batchSeq, process: 7, title: 'New direction', instruction: idea, items: [], selectable: true };
  $('#direction-instruction').value = '';
  await runPipeline(batch, async () => (await api('/api/generate', { idea, currentPrompt, settings })).prompts);
}

// ---------- rendering ----------
function renderCurrent() {
  const c = state.current;
  if (!c) {
    $('#current').innerHTML = `<div class="empty"><h2>No image selected yet</h2>
      <p>Describe an idea on the left and generate. Then pick a candidate on the right to work on it here.</p></div>`;
    return;
  }
  const chips = (c.keywords ?? []).map(k =>
    `<button class="chip ${k === state.keyword ? 'active' : ''}" data-action="keyword" data-kw="${esc(k)}">${esc(k)}</button>`).join('');
  let refs = '';
  if (state.keyword) {
    let body;
    if (state.referencesLoading) body = '<p class="hint">Searching library…</p>';
    else if (!state.references?.length) body = '<p class="hint">No library images match this keyword yet. Generate more images, or upload a reference image when you start a new idea.</p>';
    else body = `<div class="ref-grid">${state.references.map((r, i) => `
        <button class="ref ${state.reference?.id === r.id ? 'active' : ''}" data-action="reference" data-idx="${i}" title="${esc(r.prompt)}">
          <img src="${r.url}" alt="" loading="lazy" /><span>score ${r.score}</span></button>`).join('')}</div>
        <p class="hint">Pick a reference to restyle “${esc(state.keyword)}” after it.</p>`;
    refs = `<section class="panel"><h3>Library images for “${esc(state.keyword)}” <small>(r15)</small></h3>${body}</section>`;
  }
  $('#current').innerHTML = `
    <div class="current-main">
      <figure><img src="${c.image.url}" alt="${esc(c.prompt)}" /></figure>
      <div class="current-text">
        <h3>Prompt <small>(r12)</small></h3>
        <p class="prompt">${esc(c.prompt)}</p>
        <h3>Keywords <small>(r13 — click one to find references)</small></h3>
        <div class="chips">${chips || '<span class="hint">none</span>'}</div>
      </div>
    </div>
    ${refs}
    <div class="actions">
      <section class="panel">
        <h3>Edit this prompt</h3>
        <textarea id="edit-instruction" rows="2" placeholder="e.g. make it night time, add rain"></textarea>
        <button data-action="edit">Generate edits</button>
      </section>
      <section class="panel">
        <h3>New direction from here</h3>
        <textarea id="direction-instruction" rows="2" placeholder="e.g. same scene as a children's book cover"></textarea>
        <button data-action="direction">Generate new prompts</button>
      </section>
    </div>`;
}

function renderBatches() {
  if (!state.batches.length) return;
  $('#batches').innerHTML = state.batches.map(b => {
    const items = b.items.map((it, i) => {
      let img;
      if (it.status === 'done') img = `<img src="${it.image.url}" alt="" />`;
      else if (it.status === 'error') img = `<div class="placeholder err">Render failed<br><button data-action="rerender" data-batch="${b.id}" data-idx="${i}">Retry</button></div>`;
      else img = `<div class="placeholder"><span class="spinner"></span></div>`;
      const kws = it.keywords ? it.keywords.map(k => `<span class="kw">${esc(k)}</span>`).join('') : '<span class="hint">extracting…</span>';
      const isCurrent = state.current?.image?.id && it.image?.id === state.current.image.id;
      return `<article class="card">
        ${img}
        <p class="prompt">${esc(it.prompt)}</p>
        <div class="kws">${kws}</div>
        <div class="card-actions">
          ${it.status === 'done' ? `<button data-action="rerender" data-batch="${b.id}" data-idx="${i}" title="Regenerate image">↻</button>` : ''}
          ${b.selectable && it.status === 'done' ? `<button class="primary" data-action="select" data-batch="${b.id}" data-idx="${i}" ${isCurrent ? 'disabled' : ''}>${isCurrent ? 'Current' : b.loop ? 'Use this' : 'Select'}</button>` : ''}
        </div></article>`;
    }).join('');
    return `<section class="batch">
      <header><strong>${esc(b.title)}</strong> <small>process ${b.process}</small></header>
      <p class="instr">${esc(b.instruction)}</p>
      ${b.referenceUrl ? `<img class="mini" src="${b.referenceUrl}" alt="reference" />` : ''}
      ${b.sourceDescription ? `<p class="desc"><em>Image read as:</em> ${esc(b.sourceDescription)}</p>` : ''}
      ${b.stage ? `<p class="stage"><span class="spinner"></span> ${esc(b.stage)}</p>` : ''}
      ${b.error ? `<p class="error">${esc(b.error)}</p>` : ''}
      ${b.keywordError ? `<p class="error">Keyword extraction failed: ${esc(b.keywordError)}</p>` : ''}
      <div class="cards">${items}</div></section>`;
  }).join('');
}

function renderHistory() {
  if (!state.history.length) return;
  $('#history').innerHTML = state.history.map((h, i) => `
    <button class="hist" data-action="revert" data-idx="${i}" title="${esc(h.prompt)}">
      <img src="${h.image.url}" alt="" /><span>${esc(h.prompt.slice(0, 60))}…</span></button>`).join('');
}

function render() {
  // keep typed text in the workspace fields across re-renders
  const keep = ['edit-instruction', 'direction-instruction'].map(id => [id, document.getElementById(id)?.value ?? '']);
  const focused = document.activeElement?.id;
  const sel = [document.activeElement?.selectionStart, document.activeElement?.selectionEnd];
  renderCurrent(); renderBatches(); renderHistory();
  keep.forEach(([id, v]) => { const el = document.getElementById(id); if (el) el.value = v; });
  if (focused && keep.some(([id]) => id === focused)) {
    const el = document.getElementById(focused);
    if (el) { el.focus(); el.setSelectionRange(sel[0], sel[1]); }
  }
  const busy = state.batches.some(b => b.stage || b.items.some(i => i.status === 'rendering'));
  setStatus(busy ? 'Working…' : '');
}

// ---------- events ----------
document.addEventListener('click', e => {
  const t = e.target.closest('[data-action]');
  if (!t) return;
  const a = t.dataset.action;
  if (a === 'select') selectCandidate(+t.dataset.batch, +t.dataset.idx);
  else if (a === 'rerender') { const b = state.batches.find(x => x.id === +t.dataset.batch); if (b) renderItem(b.items[+t.dataset.idx]); }
  else if (a === 'keyword') selectKeyword(t.dataset.kw);
  else if (a === 'reference') useReference(+t.dataset.idx);
  else if (a === 'edit') applyEdit();
  else if (a === 'direction') newDirection();
  else if (a === 'revert') revertTo(+t.dataset.idx);
});

$('#btn-generate').addEventListener('click', startGeneration);

for (const key of ['count', 'divergence', 'detail']) {
  const input = $(`#set-${key}`);
  input.addEventListener('input', () => {
    state.settings[key] = +input.value;
    $(`#out-${key}`).textContent = key === 'count' ? input.value : (+input.value).toFixed(2);
  });
}

$('#upload').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) { state.upload = null; $('#upload-preview').innerHTML = ''; return; }
  const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  try {
    state.upload = await api('/api/upload', { dataUrl });
    $('#upload-preview').innerHTML = `<img src="${state.upload.url}" alt="reference" /><button id="clear-upload">Remove</button>`;
    $('#clear-upload').onclick = () => { state.upload = null; $('#upload').value = ''; $('#upload-preview').innerHTML = ''; };
  } catch (err) { setStatus(err.message); }
});

render();
