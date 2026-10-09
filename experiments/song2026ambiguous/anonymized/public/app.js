import { LIBRARY, LIBRARY_BY_ID } from '/shared/library.js';
import { renderSceneSvg } from '/shared/render.js';

const $ = (s) => document.querySelector(s);
const api = async (url, opts = {}) => {
  const res = await fetch(url, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body;
};
const putJson = (url, data) => api(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });

// Application state, named after the design identifiers.
const state = {
  project: null, // holds page (r1), elements (r2*), scenes (r3 versions), narrations (r4*)
  composing: false,
};
const page = () => state.project.page; // r1
const elements = () => state.project.elements; // r2*
const scene = () => state.project.scenes[state.project.currentScene] || null; // r3
const narrations = () => state.project.narrations; // r4*

/** Resolve stored element refs to drawable elements. */
const drawable = (list) => list.map((e) => (e.kind === 'library' ? { ...e, svg: LIBRARY_BY_ID[e.id]?.svg || '' } : e));
const thumbHtml = (e) => (e.kind === 'upload' ? `<img src="${e.dataUrl}" alt="">` : `<svg viewBox="0 0 100 100">${LIBRARY_BY_ID[e.id]?.svg || ''}</svg>`);
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- projects ----------
async function loadProjectList(selectId) {
  const list = await api('/api/projects');
  $('#project-select').innerHTML = list.map((p) => `<option value="${p.id}">${escapeHtml(p.title)} · ${p.createdAt.slice(0, 10)}</option>`).join('');
  if (selectId) $('#project-select').value = selectId;
  return list;
}
async function openProject(id) {
  state.project = await api(`/api/projects/${id}`);
  localStorage.setItem('lastProject', id);
  renderAll();
}
async function newProject() {
  const p = await api('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ page: { title: 'Untitled page' } }) });
  await loadProjectList(p.id);
  await openProject(p.id);
}

// ---------- r1: page record ----------
function renderPage() {
  const f = $('#page-form');
  for (const k of ['title', 'text', 'setting', 'mood', 'age']) f.elements[k].value = page()[k] || '';
}
let saveTimer;
$('#page-form').addEventListener('input', () => {
  const f = $('#page-form');
  const data = Object.fromEntries(['title', 'text', 'setting', 'mood', 'age'].map((k) => [k, f.elements[k].value]));
  state.project.page = data;
  $('#save-status').textContent = 'Saving…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await putJson(`/api/projects/${state.project.id}`, { page: data });
    $('#save-status').textContent = 'Saved';
    const opt = $('#project-select').selectedOptions[0];
    if (opt) opt.textContent = `${data.title || '(untitled)'} · ${state.project.createdAt.slice(0, 10)}`;
    renderScenePanel();
  }, 500);
});

// ---------- [human select] -> r2*: elements ----------
async function setElements(list) {
  state.project = await putJson(`/api/projects/${state.project.id}`, { elements: list });
  renderElements();
  renderScenePanel();
}
function toggleLibrary(id) {
  const has = elements().some((e) => e.id === id);
  setElements(has ? elements().filter((e) => e.id !== id) : [...elements(), { id, kind: 'library' }]);
}
function renderElements() {
  const sel = new Set(elements().map((e) => e.id));
  $('#sel-count').textContent = `(${sel.size})`;
  $('#tray').innerHTML = elements().length
    ? elements().map((e) => `<div class="card on" data-id="${e.id}" title="Remove">${thumbHtml(e)}${escapeHtml(e.name || LIBRARY_BY_ID[e.id]?.name || '')}<span class="x">×</span></div>`).join('')
    : '<span class="hint">Click library items below to select them for this page.</span>';
  const q = $('#lib-filter').value.trim().toLowerCase();
  $('#library').innerHTML = LIBRARY.filter((l) => !q || l.name.toLowerCase().includes(q) || l.tags.some((t) => t.includes(q)))
    .map((l) => `<div class="card ${sel.has(l.id) ? 'on' : ''}" data-id="${l.id}" title="${l.tags.join(', ')}"><svg viewBox="0 0 100 100">${l.svg}</svg>${l.name}</div>`).join('');
}
$('#library').addEventListener('click', (ev) => { const c = ev.target.closest('.card'); if (c) toggleLibrary(c.dataset.id); });
$('#tray').addEventListener('click', (ev) => { const c = ev.target.closest('.card'); if (c) setElements(elements().filter((e) => e.id !== c.dataset.id)); });
$('#lib-filter').addEventListener('input', renderElements);
$('#upload').addEventListener('change', async (ev) => {
  const file = ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  const name = prompt('What is in this picture? (the model uses this name to place it)', file.name.replace(/\.[^.]+$/, ''));
  if (name === null) return;
  const dataUrl = await downscale(file, 512);
  setElements([...elements(), { id: `up_${Date.now().toString(36)}`, kind: 'upload', name: name || 'picture', dataUrl }]);
});
function downscale(file, max) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

// ---------- [model compose]~ -> r3: scene ----------
const sceneSvg = (s) => renderSceneSvg(s, drawable(elementsForScene(s)));
// A scene version draws the elements it was composed from; uploads removed later are kept only if still present.
const elementsForScene = (s) => (s.elementIds || []).map((id) => elements().find((e) => e.id === id) || (LIBRARY_BY_ID[id] ? { id, kind: 'library' } : null)).filter(Boolean);

function renderScenePanel() {
  const s = scene();
  $('#compose').disabled = state.composing || elements().length === 0;
  $('#compose').textContent = state.project.scenes.length ? 'Recompose scene' : 'Compose scene';
  $('#download').disabled = !s;
  $('#record').disabled = !s && !recorder;
  const box = $('#scene');
  box.classList.toggle('loading', state.composing);
  box.classList.toggle('empty', !s);
  box.innerHTML = s ? sceneSvg(s) : 'No scene yet. Pick elements, then compose.';
  $('#rationale').textContent = s ? (s.rationale || '') + (s.repaired?.length ? ` (placed by fallback: ${s.repaired.join(', ')})` : '') : '';
  const sameSel = s && JSON.stringify([...s.elementIds].sort()) === JSON.stringify(elements().map((e) => e.id).sort());
  if (!state.composing && s && !sameSel) setStatus('#compose-status', 'Element selection changed since this scene was composed — recompose to include it.', 'warn');
  else if (!state.composing && !$('#compose-status').classList.contains('err')) setStatus('#compose-status', '');
  $('#history').innerHTML = state.project.scenes.length > 1
    ? state.project.scenes.map((v, i) => `<button class="thumb ${i === state.project.currentScene ? 'on' : ''}" data-i="${i}" title="Version ${i + 1}">${sceneSvg(v)}</button>`).join('')
    : '';
  renderNarrations();
}
function setStatus(sel, text, kind = '') {
  const el = $(sel);
  el.textContent = text;
  el.className = `hint ${kind}`;
}
$('#compose').addEventListener('click', async () => {
  state.composing = true;
  setStatus('#compose-status', 'The model is composing your scene (this can take 10–60 s)…');
  renderScenePanel();
  try {
    state.project = await api(`/api/projects/${state.project.id}/compose`, { method: 'POST' });
    setStatus('#compose-status', `Version ${state.project.scenes.length} composed. Recompose for another arrangement; earlier versions are kept below.`);
  } catch (e) {
    setStatus('#compose-status', `Compose failed: ${e.message}`, 'err');
  } finally {
    state.composing = false;
    renderScenePanel();
  }
});
$('#history').addEventListener('click', async (ev) => {
  const b = ev.target.closest('.thumb');
  if (!b) return;
  state.project = await putJson(`/api/projects/${state.project.id}`, { currentScene: +b.dataset.i });
  renderScenePanel();
});
$('#download').addEventListener('click', () => {
  const blob = new Blob([sceneSvg(scene())], { type: 'image/svg+xml' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${page().title || 'scene'}.svg` });
  a.click();
});

// ---------- [human generate] -> r4*: narrations ----------
let recorder = null;
let recStart = 0;
let recTick;
$('#record').addEventListener('click', async () => {
  if (recorder) { recorder.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      clearInterval(recTick);
      const duration = (Date.now() - recStart) / 1000;
      const type = recorder.mimeType || 'audio/webm';
      recorder = null;
      $('#record').classList.remove('on');
      $('#record').textContent = '● Record';
      $('#rec-timer').textContent = '';
      setStatus('#rec-status', 'Saving take…');
      try {
        state.project = await api(`/api/projects/${state.project.id}/narrations?duration=${duration.toFixed(1)}`, { method: 'POST', headers: { 'content-type': type }, body: new Blob(chunks, { type }) });
        setStatus('#rec-status', 'Take saved.');
      } catch (e) { setStatus('#rec-status', `Could not save: ${e.message}`, 'err'); }
      renderScenePanel();
    };
    recorder.start();
    recStart = Date.now();
    $('#record').classList.add('on');
    $('#record').textContent = '■ Stop';
    setStatus('#rec-status', 'Recording — read the page text aloud.');
    recTick = setInterval(() => ($('#rec-timer').textContent = `${((Date.now() - recStart) / 1000).toFixed(0)} s`), 250);
  } catch (e) {
    recorder = null;
    setStatus('#rec-status', `Microphone unavailable: ${e.message}`, 'err');
  }
});
function renderNarrations() {
  const cur = scene()?.id;
  const list = narrations();
  $('#narrations').innerHTML = list.length
    ? list.map((n, i) => `<li>Take ${i + 1} ${n.duration ? `· ${n.duration.toFixed(1)} s` : ''} ${n.sceneId !== cur ? '<span class="stale">(recorded over another scene version)</span>' : ''}<br>
        <audio controls src="/audio/${n.file}"></audio> <button data-del="${n.id}" title="Delete take">Delete</button></li>`).join('')
    : '<li class="hint" style="list-style:none">No takes yet. Compose a scene, then record yourself reading the page.</li>';
}
$('#narrations').addEventListener('click', async (ev) => {
  const id = ev.target.dataset?.del;
  if (!id || !confirm('Delete this take?')) return;
  state.project = await api(`/api/projects/${state.project.id}/narrations/${id}`, { method: 'DELETE' });
  renderNarrations();
});

// ---------- boot ----------
function renderAll() { renderPage(); renderElements(); renderScenePanel(); }
$('#project-select').addEventListener('change', (e) => openProject(e.target.value));
$('#new-project').addEventListener('click', newProject);
(async () => {
  const list = await loadProjectList();
  const last = localStorage.getItem('lastProject');
  const id = list.find((p) => p.id === last)?.id || list[0]?.id;
  if (id) { $('#project-select').value = id; await openProject(id); } else await newProject();
})();
