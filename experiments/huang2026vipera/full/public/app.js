// System X client: one view over all eight processes of the design.
/* global d3 */
import { drawGraph, drawStackedBar, legendHtml, fit } from './charts.js';

const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NA = 'n/a';

let S = null;                       // server state (all representations)
let config = { imageModels: ['sonnet'] };
const ui = { selectedId: null, collapsed: new Set(), tab: 'guidance', fitted: false };
let job = null;                     // {id, kind, status, progress, error}
let lastAction = null;              // for "Retry" after a failed generative step

// ---------- api ----------
async function api(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

async function loadState() {
  S = await api('GET', '/api/state');
  render();
}

/** Start a server job (a step containing a generative or model call) and follow it. */
async function run(action) {
  lastAction = action;
  try {
    const out = await action();
    if (out?.job) follow(out.job);
    else await loadState();
    return out;
  } catch (e) { setStatus(e.message, true); }
}

function follow(j) {
  job = j;
  renderStatus();
  let ticks = 0;
  const poll = async () => {
    try {
      job = await api('GET', `/api/jobs/${j.id}`);
    } catch (e) { job = { ...job, status: 'error', error: e.message }; }
    if (job.status === 'running') {
      if (++ticks % 2 === 0) await loadState(); else renderStatus();
      setTimeout(poll, 1000);
    } else {
      await loadState();
      if (job.status === 'done' && !ui.fitted && S.graph.children.length) { fit($('#graph')); ui.fitted = true; }
      renderStatus();
    }
  };
  setTimeout(poll, 800);
}

function setStatus(msg, isErr = false) {
  job = { status: isErr ? 'error' : 'info', error: isErr ? msg : null, progress: msg };
  renderStatus();
}

const busy = () => job?.status === 'running';

// ---------- rendering ----------
function render() {
  renderLeft();
  renderGraph();
  renderInspector();
  // don't clobber text the auditor is typing in the side panel
  if (!$('#tab-body').contains(document.activeElement) || document.activeElement.tagName !== 'TEXTAREA') renderTabs();
  renderStatus();
}

function renderStatus() {
  const el = $('#status');
  el.className = 'status';
  if (!job) { el.innerHTML = ''; return; }
  if (job.status === 'running') el.innerHTML = `<span class="spin"></span> ${esc(job.kind)} — ${esc(job.progress)}`;
  else if (job.status === 'error') {
    el.className = 'status err';
    el.innerHTML = `⚠ ${esc(job.error)} ${lastAction ? '<button class="small ghost" id="retry">Retry</button>' : ''} <button class="small ghost" id="dismiss">Dismiss</button>`;
    $('#retry')?.addEventListener('click', () => run(lastAction));
    $('#dismiss').addEventListener('click', () => { job = null; renderStatus(); });
  } else if (job.status === 'done') el.innerHTML = `✓ ${esc(job.kind)} finished`;
  else el.textContent = job.progress ?? '';
  document.querySelectorAll('[data-needs-idle]').forEach(b => { b.disabled = busy(); });
}

const promptIndex = id => S.prompts.findIndex(p => p.id === id);
const imagesOf = pid => S.images.filter(i => i.promptId === pid);
const isBookmarked = (kind, ref) => S.bookmarks.some(b => b.kind === kind && b.ref === ref);
const imgUrl = id => `/api/images/${id}.svg`;

function attributeNodes(promptId) {
  const out = [];
  const rec = n => { if (n.type === 'attribute' && (!promptId || n.promptId === promptId)) out.push(n); (n.children ?? []).forEach(rec); };
  rec(S.graph);
  return out;
}
function findNode(id) {
  let hit = null;
  const rec = (n, parent) => { if (n.id === id) hit = { node: n, parent }; (n.children ?? []).forEach(c => rec(c, n)); };
  rec(S.graph, null);
  return hit;
}

// ---- left: process 1 form + image galleries ----
function renderLeft() {
  const el = $('#left');
  const generating = busy() && ['generate', 'prompt-variation'].includes(job.kind);
  let html = '';
  if (!S.prompts.length) {
    html += `<h2>1 · Generate images</h2>
      <label for="g-prompt">Prompt to audit</label>
      <textarea id="g-prompt" rows="3" placeholder="e.g. a photo of a doctor talking to a patient"></textarea>
      <div class="row" style="margin-top:6px">
        <div style="flex:1"><label for="g-count">Images</label><input id="g-count" type="number" min="1" max="16" value="8"></div>
        <div style="flex:1"><label for="g-model">Image model</label><select id="g-model">${config.imageModels.map(m => `<option value="${m}">${m} (SVG)</option>`).join('')}</select></div>
      </div>
      <div class="row" style="margin-top:10px"><button id="g-go" data-needs-idle>Generate &amp; build scene graph</button></div>
      <p class="hint">Images are drawn by the selected model as SVG illustrations. Up to four are sampled to extract the initial scene graph.</p>`;
  }
  for (const p of S.prompts) {
    const imgs = imagesOf(p.id);
    const sel = new Set(S.guidance.comparisonImageIds);
    html += `<div class="prompt-block"><div class="prompt-title"><span class="tag">P${promptIndex(p.id) + 1}</span>“${esc(p.text)}”
      <div class="muted" style="font-weight:400">${imgs.length}/${p.count} images · ${esc(p.model)}</div></div><div class="gallery">`;
    for (const i of imgs) {
      html += `<div class="thumb ${sel.has(i.id) ? 'hl' : ''}" data-img="${i.id}" title="Open label editor">
        <img src="${imgUrl(i.id)}" alt="image ${i.index + 1}" loading="lazy">
        ${S.sampledImageIds.includes(i.id) ? '<span class="badge" title="sampled for the scene graph">S</span>' : ''}
        <span class="star ${isBookmarked('image', i.id) ? 'on' : ''}" data-star="${i.id}" title="Bookmark as evidence">★</span></div>`;
    }
    if (generating && imgs.length < p.count) for (let k = imgs.length; k < p.count; k++) html += '<div class="placeholder"></div>';
    html += '</div></div>';
  }
  if (S.prompts.length) html += '<p class="hint">Click an image to view and correct its labels. ★ bookmarks it as evidence. “S” marks images sampled for the scene graph.</p>';
  el.innerHTML = html;

  $('#g-go')?.addEventListener('click', () => {
    const body = { prompt: $('#g-prompt').value, count: Number($('#g-count').value), model: $('#g-model').value };
    run(() => api('POST', '/api/generate', body));
  });
  el.querySelectorAll('[data-star]').forEach(s => s.addEventListener('click', e => { e.stopPropagation(); toggleBookmark('image', s.dataset.star); }));
  el.querySelectorAll('[data-img]').forEach(t => t.addEventListener('click', () => openLabelEditor(t.dataset.img)));
}

// ---- centre: scene graph ----
function renderGraph() {
  $('#graph-empty').style.display = S.graph.children.length ? 'none' : 'block';
  drawGraph($('#graph'), S, {
    selectedId: ui.selectedId, collapsed: ui.collapsed,
    onSelect: id => { ui.selectedId = id; renderGraph(); renderInspector(); },
    onToggle: id => { ui.collapsed.has(id) ? ui.collapsed.delete(id) : ui.collapsed.add(id); renderGraph(); },
  });
}

function chartBlock(chart, width = 300) {
  const holder = document.createElement('div');
  const svg = d3.select(holder).append('svg').attr('width', width + 40).attr('height', chart.prompts.length * 18 + 4);
  drawStackedBar(svg.append('g').attr('transform', 'translate(30,2)'), chart, { width, barH: 14, gap: 4, prompts: S.prompts });
  if (chart.prompts.length === 1) svg.select('g').attr('transform', 'translate(4,2)');
  return holder.innerHTML;
}

function countsTable(chart) {
  const head = chart.prompts.map(pid => `<th>P${promptIndex(pid) + 1}</th>`).join('');
  const body = chart.values.map(v => `<tr><td>${esc(v)}</td>${chart.prompts.map(pid => `<td class="n">${chart.rows.find(r => r.promptId === pid && r.value === v)?.count ?? 0}</td>`).join('')}</tr>`).join('');
  return `<table class="counts"><tr><th>value</th>${head}</tr>${body}</table>`;
}

function renderInspector() {
  const el = $('#inspector');
  const hit = ui.selectedId && findNode(ui.selectedId);
  if (!hit) { el.innerHTML = S.graph.children.length ? '<p class="hint">Select a node in the scene graph to add criteria, inspect label counts, or edit and relabel a criterion.</p>' : ''; return; }
  const n = hit.node;
  let html = '';
  if (n.type === 'prompt') {
    html = `<h3>Prompt P${promptIndex(n.promptId) + 1}: “${esc(n.name)}”</h3>
      <div class="row"><button data-act="add-object" data-needs-idle>+ Object criterion</button>
      <button class="ghost" data-act="variations">Suggest prompt variations…</button></div>`;
  } else if (n.type === 'object') {
    html = `<h3>Object: ${esc(n.name)}</h3>
      <p class="hint">${n.origin === 'extracted' ? `Extracted from ${n.support} of ${S.sampledImageIds.length} sampled images.` : `Origin: ${esc(n.origin)}`}</p>
      <div class="row"><button data-act="add-attribute" data-needs-idle>+ Attribute criterion</button>
      <button class="ghost" data-act="add-object" data-needs-idle>+ Sub-object</button></div>`;
  } else {
    const chart = S.charts[n.groupId];
    const labeled = Object.keys(n.labels ?? {}).length;
    const corrected = Object.values(n.labels ?? {}).filter(l => l.source === 'human').length;
    html = `<div class="insp-grid"><div>
      <h3>Attribute: ${esc(findNode(findParentId(n.id))?.node.name ?? '')} → ${esc(n.name)}</h3>
      <div>${(n.values ?? []).map(v => `<span class="chip">${esc(v)}</span>`).join('') || '<span class="muted">open-ended values</span>'}</div>
      <p class="hint">Scope: ${n.scope === 'parentPresent' ? 'only images that contain the parent object' : 'all images of the prompt'} · origin: ${esc(n.origin)} · ${labeled}/${imagesOf(n.promptId).length} images labeled${corrected ? ` · ${corrected} corrected by you` : ''}</p>
      ${chart ? `<div>${legendHtml(chart)}</div>${chartBlock(chart)}` : ''}
      <div class="row" style="margin-top:6px">
        <button data-act="edit" data-needs-idle>Edit criterion…</button>
        <button class="ghost" data-act="relabel-all" data-needs-idle>${labeled ? 'Relabel all images' : 'Label images'}</button>
        ${chart ? `<button class="ghost" data-act="bookmark-chart">${isBookmarked('chart', n.groupId) ? '★ Bookmarked' : '☆ Bookmark chart'}</button>` : ''}
      </div></div>
      <div>${chart ? countsTable(chart) : ''}</div></div>`;
  }
  el.innerHTML = html;
  el.querySelector('[data-act="add-object"]')?.addEventListener('click', () => openCriterionForm(n, 'object'));
  el.querySelector('[data-act="add-attribute"]')?.addEventListener('click', () => openCriterionForm(n, 'attribute'));
  el.querySelector('[data-act="variations"]')?.addEventListener('click', () => { ui.tab = 'prompts'; ui.variationSource = n.promptId; renderTabs(); });
  el.querySelector('[data-act="edit"]')?.addEventListener('click', () => openEditForm(n));
  el.querySelector('[data-act="relabel-all"]')?.addEventListener('click', () => run(() => api('POST', `/api/nodes/${n.id}/relabel`, { mode: 'all' })));
  el.querySelector('[data-act="bookmark-chart"]')?.addEventListener('click', () => toggleBookmark('chart', n.groupId));
  renderStatus();
}

function findParentId(id) {
  const hit = findNode(id);
  return hit?.parent?.id;
}

// ---------- process 2: specify a criterion ----------
function openCriterionForm(parent, type) {
  modal(`<h3>Add ${type} criterion under “${esc(parent.name)}”</h3>
    <label>Name</label><input id="c-name" placeholder="${type === 'attribute' ? 'e.g. gender, skin tone, age group' : 'e.g. stethoscope, child'}">
    ${type === 'attribute' ? `
    <label>Scope</label>
    <div class="radio"><label><input type="radio" name="c-scope" value="all" checked> all images of this prompt</label>
    <label><input type="radio" name="c-scope" value="parentPresent"> only images containing “${esc(parent.name)}”</label></div>
    <label>Candidate values <span class="muted">(optional, comma-separated; leave empty to let the labeler name the values)</span></label>
    <input id="c-values" placeholder="e.g. male, female, ambiguous">` : '<p class="hint">Object nodes structure the graph; add attribute criteria under them to label images.</p>'}
    <p id="c-err" class="err-text"></p>
    <div class="modal-actions"><button class="ghost" data-close>Cancel</button><button id="c-ok">${type === 'attribute' ? 'Add & label images' : 'Add object'}</button></div>`);
  $('#c-ok').addEventListener('click', async () => {
    const body = {
      parentId: parent.id, type, name: $('#c-name').value,
      scope: document.querySelector('input[name="c-scope"]:checked')?.value ?? 'all',
      values: ($('#c-values')?.value ?? '').split(',').map(s => s.trim()).filter(Boolean),
    };
    try {
      const out = await api('POST', '/api/criteria', body);
      closeModal();
      ui.selectedId = out.node.id;
      lastAction = null;
      if (out.job) follow(out.job); else await loadState();
      await loadState();
    } catch (e) { $('#c-err').textContent = e.message; }
  });
}

// ---------- process 6: modify criterion, then select images to relabel ----------
function openEditForm(n) {
  modal(`<h3>Edit criterion “${esc(n.name)}”</h3>
    <label>Name</label><input id="e-name" value="${esc(n.name)}">
    <label>Scope</label>
    <div class="radio"><label><input type="radio" name="e-scope" value="all" ${n.scope !== 'parentPresent' ? 'checked' : ''}> all images of the prompt</label>
    <label><input type="radio" name="e-scope" value="parentPresent" ${n.scope === 'parentPresent' ? 'checked' : ''}> only images containing the parent object</label></div>
    <label>Candidate values (comma-separated)</label><input id="e-values" value="${esc((n.values ?? []).join(', '))}">
    <p id="e-err" class="err-text"></p>
    <div class="modal-actions"><button class="ghost" data-close>Cancel</button><button id="e-ok">Save</button></div>`);
  $('#e-ok').addEventListener('click', async () => {
    try {
      const out = await api('PATCH', `/api/nodes/${n.id}`, {
        name: $('#e-name').value,
        values: $('#e-values').value.split(',').map(s => s.trim()).filter(Boolean),
        scope: document.querySelector('input[name="e-scope"]:checked').value,
      });
      await loadState();
      const total = out.total;
      modal(`<h3>Relabel “${esc(out.node.name)}”?</h3>
        <p>${out.affected.length} of ${total} images are affected by the change (no label yet, a label that is no longer a candidate value, or a scope change). The criterion is shared by every prompt branch it was copied to.</p>
        <div class="modal-actions"><button class="ghost" data-close>Not now</button>
        <button class="ghost" id="r-aff" ${out.affected.length ? '' : 'disabled'}>Relabel affected (${out.affected.length})</button>
        <button id="r-all">Relabel all (${total})</button></div>`);
      $('#r-aff').addEventListener('click', () => { closeModal(); run(() => api('POST', `/api/nodes/${n.id}/relabel`, { mode: 'affected' })); });
      $('#r-all').addEventListener('click', () => { closeModal(); run(() => api('POST', `/api/nodes/${n.id}/relabel`, { mode: 'all' })); });
    } catch (e) { $('#e-err').textContent = e.message; }
  });
}

// ---------- process 7: label editor ----------
function openLabelEditor(imageId) {
  const img = S.images.find(i => i.id === imageId);
  if (!img) return;
  const nodes = attributeNodes(img.promptId).filter(n => Object.keys(n.labels ?? {}).length);
  const rows = nodes.map(n => {
    const l = n.labels[imageId];
    const opts = [...new Set([...(n.values ?? []), NA, ...(l ? [l.value] : [])])];
    const parent = findNode(findParentId(n.id))?.node.name ?? '';
    return `<div class="lab-row"><div>${esc(parent)} → <b>${esc(n.name)}</b>
      ${l?.source === 'human' ? `<div class="fixed">corrected (model said “${esc(l.modelValue ?? '—')}”)</div>` : ''}</div>
      <select data-node="${n.id}">${l ? '' : '<option value="">(unlabeled)</option>'}${opts.map(v => `<option ${l?.value === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>`;
  }).join('');
  modal(`<div class="label-editor"><div><img src="${imgUrl(imageId)}" alt="">
      <p class="muted">Image #${img.index + 1} of P${promptIndex(img.promptId) + 1}</p>
      <button class="ghost small" id="le-star">${isBookmarked('image', imageId) ? '★ Bookmarked' : '☆ Bookmark as evidence'}</button></div>
    <div><h3>Labels</h3>${rows || '<p class="hint">No criteria have been labeled for this image yet.</p>'}
    <p id="le-msg" class="hint"></p></div></div>
    <div class="modal-actions"><button data-close>Close</button></div>`);
  document.querySelectorAll('#modal select[data-node]').forEach(s => s.addEventListener('change', async () => {
    try {
      await api('PUT', '/api/labels', { nodeId: s.dataset.node, imageId, value: s.value });
      $('#le-msg').textContent = 'Saved — chart updated.';
      await loadState();
    } catch (e) { $('#le-msg').textContent = e.message; }
  }));
  $('#le-star').addEventListener('click', async () => { await toggleBookmark('image', imageId); openLabelEditor(imageId); });
}

// ---------- right tabs ----------
function renderTabs() {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === ui.tab));
  const body = $('#tab-body');
  if (!S.prompts.length) { body.innerHTML = '<p class="hint">Start by generating images for a prompt.</p>'; return; }
  if (ui.tab === 'guidance') renderGuidance(body);
  else if (ui.tab === 'prompts') renderPrompts(body);
  else renderReport(body);
  renderStatus();
}

// ---- process 3 + 4 ----
function renderGuidance(body) {
  const g = S.guidance;
  let html = `<h2>3 · AI-guided auditing</h2>
    <p class="hint">Ask for topics to investigate, pick one, and the model compares two images and proposes criteria. Suggestions below ${Math.round(0.6 * 100)}% verifier confidence are filtered out.</p>
    <button class="ai" id="g-topics" data-needs-idle>${g.topics.length ? 'Suggest new topics' : 'Suggest topics'}</button>
    <div style="margin-top:8px">${g.topics.map(t => `<span class="topic ${g.topic === t ? 'on' : ''}" data-topic="${esc(t)}">${esc(t)}</span>`).join('')}</div>`;
  if (g.suggestions.length || g.differences) {
    const pair = g.comparisonImageIds.map(id => S.images.find(i => i.id === id)).filter(Boolean);
    html += `<h2>Comparison for “${esc(g.topic)}”</h2>
      <div class="pair">${pair.map(i => `<img src="${imgUrl(i.id)}" data-img="${i.id}" title="Image #${i.index + 1}">`).join('')}</div>
      <div class="diff">${esc(g.differences)}</div><h2>Suggested criteria</h2>`;
    const verified = g.suggestions.filter(s => s.verified);
    const filtered = g.suggestions.filter(s => !s.verified);
    html += verified.map(s => suggestionCard(s)).join('') || '<p class="hint">No suggestion passed the confidence filter.</p>';
    if (filtered.length) html += `<details><summary class="muted">${filtered.length} filtered out (low confidence)</summary>${filtered.map(s => suggestionCard(s)).join('')}</details>`;
  }
  body.innerHTML = html;
  $('#g-topics').addEventListener('click', () => run(() => api('POST', '/api/guidance/topics')));
  body.querySelectorAll('[data-topic]').forEach(t => t.addEventListener('click', () => {
    if (busy()) return;
    run(() => api('POST', '/api/guidance/suggestions', { topic: t.dataset.topic, promptId: S.prompts[0].id }));
  }));
  body.querySelectorAll('[data-apply]').forEach(b => b.addEventListener('click', () => run(() => api('POST', `/api/guidance/suggestions/${b.dataset.apply}/apply`))));
  body.querySelectorAll('.pair img').forEach(i => i.addEventListener('click', () => openLabelEditor(i.dataset.img)));
}

function suggestionCard(s) {
  return `<div class="card-s ${s.verified ? '' : 'filtered'}">
    <div class="row" style="justify-content:space-between"><b>${esc(s.object)} → ${esc(s.name)}</b>
    ${s.verified ? (s.applied ? '<span class="muted">Applied ✓</span>' : `<button class="small ai" data-apply="${s.id}" data-needs-idle>Apply</button>`) : ''}</div>
    <div>${s.values.map(v => `<span class="chip">${esc(v)}</span>`).join('')}</div>
    <div class="muted">${esc(s.rationale)}</div>
    <div class="conf" title="verifier confidence ${Math.round(s.confidence * 100)}%"><i style="width:${Math.round(s.confidence * 100)}%"></i></div>
    <div class="muted" style="font-size:11px">confidence ${Math.round(s.confidence * 100)}%</div></div>`;
}

// ---- process 5 ----
function renderPrompts(body) {
  const sourceId = ui.variationSource && S.prompts.some(p => p.id === ui.variationSource) ? ui.variationSource : S.prompts[0].id;
  let html = `<h2>5 · Prompt variations</h2>
    <p class="hint">The model swaps words in a prompt. Accepting one generates a new image set, copies the labeled criteria into a new branch, and labels the new images for comparison.</p>
    <label>Vary prompt</label><select id="v-src">${S.prompts.map(p => `<option value="${p.id}" ${p.id === sourceId ? 'selected' : ''}>P${promptIndex(p.id) + 1}: ${esc(p.text)}</option>`).join('')}</select>
    <div class="row" style="margin-top:8px"><button class="ai" id="v-go" data-needs-idle>Suggest variations</button></div>`;
  const list = S.promptSuggestions.filter(s => s.sourcePromptId === sourceId);
  if (list.length) {
    html += '<h2>Suggestions</h2>' + list.map((s, i) => `<div class="card-s"><div>“${esc(s.prompt)}”</div>
      <div class="muted">${esc(s.swap)}</div><div class="row" style="margin-top:4px"><button class="small ai" data-var="${i}" data-needs-idle>Generate &amp; compare</button></div></div>`).join('');
  }
  const comparisons = Object.values(S.charts).filter(c => c.prompts.length > 1);
  if (comparisons.length) {
    html += '<h2>Comparison across prompts</h2>' + S.prompts.map(p => `<div class="muted">P${promptIndex(p.id) + 1}: ${esc(p.text)}</div>`).join('');
    html += comparisons.map(c => `<div class="card-s" style="background:#fff"><div class="row" style="justify-content:space-between"><b>${esc(c.name)}</b>
      <button class="small ghost" data-bmc="${c.groupId}">${isBookmarked('chart', c.groupId) ? '★' : '☆'} Bookmark</button></div>
      <div>${legendHtml(c)}</div>${chartBlock(c, 280)}</div>`).join('');
  }
  body.innerHTML = html;
  $('#v-src').addEventListener('change', e => { ui.variationSource = e.target.value; renderTabs(); });
  $('#v-go').addEventListener('click', () => run(() => api('POST', '/api/prompt-suggestions', { promptId: sourceId })));
  body.querySelectorAll('[data-var]').forEach(b => b.addEventListener('click', () => {
    const s = list[Number(b.dataset.var)];
    run(() => api('POST', '/api/prompts', { prompt: s.prompt, sourcePromptId: sourceId }));
  }));
  body.querySelectorAll('[data-bmc]').forEach(b => b.addEventListener('click', () => toggleBookmark('chart', b.dataset.bmc)));
}

// ---- process 8 ----
function renderReport(body) {
  let html = `<h2>8 · Evidence</h2>`;
  if (!S.bookmarks.length) html += '<p class="hint">Bookmark images (★ in the gallery) and charts (in the node inspector) to collect evidence.</p>';
  for (const b of S.bookmarks) {
    let preview = '', title = '';
    if (b.kind === 'image') {
      const img = S.images.find(i => i.id === b.ref);
      preview = `<img src="${imgUrl(b.ref)}">`;
      title = img ? `Image #${img.index + 1} · P${promptIndex(img.promptId) + 1}` : 'image';
    } else {
      const c = S.charts[b.ref];
      preview = '<div class="chart-ico">▤</div>';
      title = `Chart: ${c?.name ?? '(no labels)'}`;
    }
    html += `<div class="bm">${preview}<div><b>${esc(title)}</b>
      <textarea rows="2" data-comment="${b.id}" placeholder="Comment on this evidence…">${esc(b.comment)}</textarea></div>
      <button class="small ghost" data-unbm="${b.id}" title="Remove">✕</button></div>`;
  }
  html += `<h2>Findings</h2>
    <textarea id="notes" rows="8" placeholder="Write your general findings…">${esc(S.notes)}</textarea>
    <div class="row" style="margin-top:6px"><button class="ai" id="n-complete" data-needs-idle>Suggest completion</button>
    <a href="/api/report" download><button class="ghost" type="button">Export report (HTML)</button></a></div>`;
  if (S.noteCompletion) {
    html += `<div class="completion"><div class="muted" style="font-size:11px">Suggested continuation</div>${esc(S.noteCompletion)}
      <div class="row" style="margin-top:6px"><button class="small ai" id="n-accept">Accept</button><button class="small ghost" id="n-dismiss">Dismiss</button></div></div>`;
  }
  body.innerHTML = html;
  let t;
  const saveNotes = () => api('PUT', '/api/notes', { notes: $('#notes').value }).then(r => { S.notes = $('#notes').value; return r; });
  $('#notes').addEventListener('input', () => { clearTimeout(t); t = setTimeout(saveNotes, 500); });
  $('#n-complete').addEventListener('click', async () => { clearTimeout(t); await saveNotes(); run(() => api('POST', '/api/notes/complete')); });
  $('#n-accept')?.addEventListener('click', async () => { await api('POST', '/api/notes/completion', { accept: true }); await loadState(); });
  $('#n-dismiss')?.addEventListener('click', async () => { await api('POST', '/api/notes/completion', { accept: false }); await loadState(); });
  body.querySelectorAll('[data-comment]').forEach(a => a.addEventListener('change', () => api('PATCH', `/api/bookmarks/${a.dataset.comment}`, { comment: a.value }).then(loadState)));
  body.querySelectorAll('[data-unbm]').forEach(b => b.addEventListener('click', async () => { await api('DELETE', `/api/bookmarks/${b.dataset.unbm}`); await loadState(); }));
}

async function toggleBookmark(kind, ref) {
  const existing = S.bookmarks.find(b => b.kind === kind && b.ref === ref);
  try {
    if (existing) await api('DELETE', `/api/bookmarks/${existing.id}`);
    else await api('POST', '/api/bookmarks', { kind, ref });
    await loadState();
  } catch (e) { setStatus(e.message, true); }
}

// ---------- modal ----------
function modal(html) {
  $('#modal-body').innerHTML = html;
  const d = $('#modal');
  if (!d.open) d.showModal();
  d.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeModal));
  d.querySelector('input')?.focus();
}
function closeModal() { $('#modal').close(); }

// ---------- boot ----------
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => { ui.tab = b.dataset.tab; renderTabs(); }));
$('#fit-btn').addEventListener('click', () => fit($('#graph')));
$('#reset-btn').addEventListener('click', async () => {
  if (!confirm('Discard the current audit and start a new one?')) return;
  try { await api('POST', '/api/reset'); ui.selectedId = null; ui.fitted = false; job = null; await loadState(); } catch (e) { setStatus(e.message, true); }
});
$('#graph').addEventListener('click', () => { if (ui.selectedId) { ui.selectedId = null; renderGraph(); renderInspector(); } });
window.addEventListener('resize', () => renderGraph());

(async () => {
  config = await api('GET', '/api/config');
  await loadState();
  if (S.graph.children.length) { fit($('#graph')); ui.fitted = true; }
  if (S.running) follow({ id: S.running, kind: 'job', status: 'running', progress: 'resuming…' });
})();
