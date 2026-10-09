import { Viewer } from './viewer.js';

const $ = s => document.querySelector(s);
const PALETTE = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#bfef45', '#fabed4', '#469990'];

const state = {
  pid: null,
  project: null,       // server state (r2 names, r5, r6, r7, r8, r9, r10, r14, job)
  tab: 'reconstruct',
  current: 0,          // frame shown in the annotate canvas
  activeLabel: null,
  busy: {},            // "frame:label" -> true while model_1 runs
  images: {},          // frame index -> HTMLImageElement
  selectedObject: null // r17
};

const api = async (path, opts = {}) => {
  const r = await fetch(`/api${path}`, opts);
  if (!r.ok) {
    let msg = r.statusText;
    try { msg = (await r.json()).detail || msg; } catch {}
    throw new Error(msg);
  }
  return r.json();
};
const P = () => state.project;
const key = (f, l) => `${f}:${l}`;
const labelColor = name => (P().labels.find(l => l.name === name) || {}).color || '#fff';
const frameUrl = i => `/api/projects/${state.pid}/frames/${P().frames[i]}`;

function img(i) {
  if (!state.images[i]) {
    const im = new Image();
    im.src = frameUrl(i);
    im.onload = () => render();
    state.images[i] = im;
  }
  return state.images[i];
}

// ------------------------------------------------------------------ projects
async function refreshProjects() {
  const list = await api('/projects');
  const sel = $('#project-select');
  sel.innerHTML = '<option value="">— open project —</option>' +
    list.map(p => `<option value="${p.id}">${p.name} · ${p.n_frames} frames · ${p.n_objects} objects</option>`).join('');
  if (state.pid) sel.value = state.pid;
}

async function openProject(pid) {
  state.pid = pid; state.images = {}; state.current = 0; state.selectedObject = null;
  location.hash = pid;
  await reload();
  state.activeLabel = P().labels[0]?.name || null;
  if (P().keyframes.length) state.current = P().keyframes[0];
  await loadCloud();
  if (Object.keys(P().boxes || {}).length) await loadObjects();
  render();
}

async function reload() {
  state.project = await api(`/projects/${state.pid}`);
  await refreshProjects();
}

let lastJob = null;
async function poll() {
  if (state.pid) {
    try {
      const prev = P()?.job;
      await reload();
      const job = P().job;
      if (job && prev && prev.status === 'running' && job.status === 'done') {
        if (job.name === 'reconstruct') await loadCloud();
        if (job.name === 'lift') { await loadObjects(); }
      }
      if (JSON.stringify(job) !== lastJob) { lastJob = JSON.stringify(job); render(); }
    } catch (e) { console.warn(e); }
  }
  setTimeout(poll, P()?.job?.status === 'running' ? 1000 : 4000);
}

async function saveAnnotations(fields) {
  state.project = { ...P(), ...(await api(`/projects/${state.pid}/annotations`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields)
  })), cameras: P().cameras };
}

// ------------------------------------------------------------------ process 1 (reconstruct)
const reconViewer = new Viewer($('#recon-canvas'));
const exploreViewer = new Viewer($('#explore-canvas'));

async function loadCloud() {
  try {
    const c = await api(`/projects/${state.pid}/cloud`);
    reconViewer.setCloud(c.points, c.colors);
    exploreViewer.setCloud(c.points, c.colors);
  } catch { reconViewer.setCloud([], []); exploreViewer.setCloud([], []); }
}

function renderReconstruct() {
  const p = P();
  $('#frame-count').textContent = p ? `${p.frames.length}` : '';
  const reg = new Set(p?.cameras?.registered || []);
  $('#recon-frames').innerHTML = (p?.frames || []).map((f, i) =>
    `<figure><img src="${frameUrl(i)}" loading="lazy"><figcaption>#${i} ${p.cameras ? (reg.has(i) ? '✓ pose' : '✗ no pose') : ''}</figcaption></figure>`).join('');
  $('#recon-stats').textContent = p?.cameras ? `${p.n_registered} cameras · ${p.n_points} points` : '';
  reconViewer.draw();
}

// ------------------------------------------------------------------ process 2/3 (annotate)
function renderStrip() {
  const p = P();
  $('#strip').innerHTML = p.frames.map((f, i) => {
    const isKey = p.keyframes.includes(i);
    return `<div class="thumb ${i === state.current ? 'current' : ''} ${isKey ? 'key' : ''}" data-i="${i}">
      <img src="${frameUrl(i)}"><button class="star" data-star="${i}" title="toggle keyframe">★</button><span class="n">${i}</span></div>`;
  }).join('');
}

$('#strip').addEventListener('click', async e => {
  const star = e.target.closest('[data-star]');
  const th = e.target.closest('.thumb');
  if (!th) return;
  const i = +th.dataset.i;
  if (star) {   // [human select] keyframes r5
    const ks = new Set(P().keyframes);
    ks.has(i) ? ks.delete(i) : ks.add(i);
    await saveAnnotations({ keyframes: [...ks].sort((a, b) => a - b) });
  }
  state.current = i;
  render();
});

function renderLabels() {
  const p = P();
  $('#labels').innerHTML = p.labels.map(l => `<li class="${l.name === state.activeLabel ? 'active' : ''}" data-label="${esc(l.name)}">
    <span class="swatch" style="background:${l.color}"></span>${esc(l.name)}
    <button class="del" data-del="${esc(l.name)}" title="remove label">✕</button></li>`).join('') ||
    '<li class="muted">No labels yet — name the objects you want in 3D.</li>';
}

// [human specify] labels r6
$('#label-form').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#label-input').value.trim();
  if (!name || !state.pid) return;
  if (P().labels.some(l => l.name.toLowerCase() === name.toLowerCase())) return;
  const used = new Set(P().labels.map(l => l.color));
  const color = PALETTE.find(c => !used.has(c)) || PALETTE[P().labels.length % PALETTE.length];
  await saveAnnotations({ labels: [...P().labels, { name, color }] });
  state.activeLabel = name;
  $('#label-input').value = '';
  render();
});

$('#labels').addEventListener('click', async e => {
  const del = e.target.closest('[data-del]');
  if (del) {
    const name = del.dataset.del;
    if (!confirm(`Remove label "${name}" and its prompts?`)) return;
    const prompts = Object.fromEntries(Object.entries(P().prompts).filter(([k]) => !k.endsWith(':' + name)));
    await saveAnnotations({ labels: P().labels.filter(l => l.name !== name), prompts,
      seeds: P().seeds.filter(k => !k.endsWith(':' + name)) });
    if (state.activeLabel === name) state.activeLabel = P().labels[0]?.name || null;
    return render();
  }
  const li = e.target.closest('[data-label]');
  if (li) { state.activeLabel = li.dataset.label; render(); }
});

// --- frame canvas: prompts r7 and masks r8
const canvas = $('#frame-canvas');
const ctx = canvas.getContext('2d');

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return [(e.clientX - r.left) * canvas.width / r.width, (e.clientY - r.top) * canvas.height / r.height];
}

function currentPrompt() {
  const k = key(state.current, state.activeLabel);
  return P().prompts[k] || { pos: [], neg: [], box: null };
}

let drag = null;
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('mousedown', e => {
  if (!state.activeLabel || !P().keyframes.includes(state.current)) return;
  const [x, y] = canvasPos(e);
  const pr = structuredClone(currentPrompt());
  const hit = ['pos', 'neg'].flatMap(t => pr[t].map((p, i) => ({ t, i, d: Math.hypot(p[0] - x, p[1] - y) })))
    .filter(h => h.d < 9).sort((a, b) => a.d - b.d)[0];
  if (hit && e.altKey) {  // [human modify] delete a prompt point
    pr[hit.t].splice(hit.i, 1);
    return setPrompt(pr);
  }
  drag = { x0: x, y0: y, x, y, hit, pr, neg: e.shiftKey || e.button === 2 };
});
window.addEventListener('mousemove', e => {
  if (!drag) return;
  const [x, y] = canvasPos(e);
  drag.x = x; drag.y = y;
  if (drag.hit) drag.pr[drag.hit.t][drag.hit.i] = [Math.round(x), Math.round(y)];
  render();
});
window.addEventListener('mouseup', () => {
  if (!drag) return;
  const d = drag; drag = null;
  const pr = d.pr;
  const moved = Math.hypot(d.x - d.x0, d.y - d.y0) > 6;
  if (d.hit) { if (!moved) return render(); }
  else if (moved) pr.box = [Math.min(d.x0, d.x), Math.min(d.y0, d.y), Math.max(d.x0, d.x), Math.max(d.y0, d.y)].map(Math.round);
  else pr[d.neg ? 'neg' : 'pos'].push([Math.round(d.x0), Math.round(d.y0)]);
  setPrompt(pr);
});

async function setPrompt(pr) {
  const prompts = { ...P().prompts, [key(state.current, state.activeLabel)]: pr };
  P().prompts = prompts; render();
  await saveAnnotations({ prompts });
  render();
}

function drawPoly(c, poly, color, fill = 0.3, width = 2) {
  if (!poly || poly.length < 3) return;
  c.beginPath();
  poly.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.globalAlpha = fill; c.fillStyle = color; c.fill();
  c.globalAlpha = 1;
  c.strokeStyle = '#fff'; c.lineWidth = width + 2; c.stroke();
  c.strokeStyle = color; c.lineWidth = width; c.stroke();
}

function renderFrameCanvas() {
  const p = P();
  const im = img(state.current);
  if (!im.complete || !im.naturalWidth) return;
  canvas.width = im.naturalWidth; canvas.height = im.naturalHeight;
  ctx.drawImage(im, 0, 0);
  const isKey = p.keyframes.includes(state.current);
  $('#frame-title').innerHTML = `Frame #${state.current} ${isKey ? '<b>★ keyframe</b>' : '<span class="muted">(not a keyframe — toggle ★ to annotate)</span>'}`;
  // r8 key masks on this frame (all labels), else r10 propagated masks
  for (const l of p.labels) {
    const km = p.key_masks[key(state.current, l.name)];
    const fm = p.frame_masks[key(state.current, l.name)];
    if (km) drawPoly(ctx, km.polygon, l.color, l.name === state.activeLabel ? 0.35 : 0.2, l.name === state.activeLabel ? 2.5 : 1.5);
    else if (fm) drawPoly(ctx, fm, l.color, 0.15, 1);
  }
  if (!isKey || !state.activeLabel) return;
  const pr = drag?.pr || currentPrompt();
  const col = labelColor(state.activeLabel);
  if (pr.box) { ctx.strokeStyle = col; ctx.setLineDash([6, 4]); ctx.lineWidth = 2; ctx.strokeRect(pr.box[0], pr.box[1], pr.box[2] - pr.box[0], pr.box[3] - pr.box[1]); ctx.setLineDash([]); }
  if (drag && !drag.hit && Math.hypot(drag.x - drag.x0, drag.y - drag.y0) > 6) {
    ctx.strokeStyle = '#fff'; ctx.setLineDash([4, 4]);
    ctx.strokeRect(drag.x0, drag.y0, drag.x - drag.x0, drag.y - drag.y0); ctx.setLineDash([]);
  }
  for (const [t, c] of [['pos', '#22c55e'], ['neg', '#ef4444']]) {
    for (const [x, y] of pr[t]) {
      ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fillStyle = c; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 10px system-ui'; ctx.fillText(t === 'pos' ? '+' : '−', x - 3, y + 3.5);
    }
  }
}

function renderMaskPanel() {
  const p = P();
  const el = $('#mask-panel');
  if (!state.activeLabel) { el.innerHTML = '<p class="muted">Add a label first.</p>'; return; }
  if (!p.keyframes.includes(state.current)) { el.innerHTML = '<p class="muted">Pick a keyframe (★) to segment.</p>'; return; }
  const k = key(state.current, state.activeLabel);
  const km = p.key_masks[k];
  const pr = p.prompts[k];
  const busy = state.busy[k];
  const stale = km && JSON.stringify(km.prompt) !== JSON.stringify(pr);
  el.innerHTML = `
    <div><span class="swatch" style="background:${labelColor(state.activeLabel)}"></span>
      <b>${esc(state.activeLabel)}</b> on frame #${state.current}
      ${km ? `· v${km.version}${km.confidence != null ? ` · confidence ${(km.confidence * 100).toFixed(0)}%` : ''}` : ''}</div>
    ${km?.issues?.length ? `<ul class="issues">${km.issues.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}
    ${stale ? '<div class="hint">Prompts changed since this mask — re-segment to update it.</div>' : ''}
    <div class="row">
      <button id="seg-btn" class="primary" ${busy || !pr || !(pr.pos?.length || pr.box) ? 'disabled' : ''}>
        ${busy ? '<span class="spinner"></span> Segmenting…' : km ? 'Re-segment' : 'Segment'}</button>
      <button id="clear-btn" ${pr ? '' : 'disabled'}>Clear prompts</button>
      <button id="revert-btn" ${km?.history?.length ? '' : 'disabled'}>Revert to v${km?.history?.at(-1)?.version ?? '–'}</button>
    </div>
    ${km ? `<label><input type="checkbox" id="seed-cb" ${p.seeds.includes(k) ? 'checked' : ''}> Use this mask as a seed for 3D</label>` : ''}`;
  $('#seg-btn').onclick = () => runSegment(state.current, state.activeLabel);
  $('#clear-btn').onclick = () => setPrompt({ pos: [], neg: [], box: null });
  $('#revert-btn').onclick = async () => {
    state.project = { ...(await api(`/projects/${state.pid}/key_masks/${encodeURIComponent(k)}/revert`, { method: 'POST' })), cameras: P().cameras };
    render();
  };
  const cb = $('#seed-cb');
  if (cb) cb.onchange = () => toggleSeed(k, cb.checked);
}

// [model_1 extract]: r5 + r6 + r7 -> r8 (process 2), and the re-segment loop (process 3)
async function runSegment(frame, label) {
  const k = key(frame, label);
  state.busy[k] = true; render();
  try {
    const km = await api(`/projects/${state.pid}/segment`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ frame, label })
    });
    P().key_masks[k] = km;
    if (km.version === 1 && !km.issues.length && !P().seeds.includes(k)) await toggleSeed(k, true);
  } catch (e) { alert('Segmentation failed: ' + e.message); }
  delete state.busy[k];
  render();
}

// [human select] seeds r9
async function toggleSeed(k, on) {
  const s = new Set(P().seeds);
  on ? s.add(k) : s.delete(k);
  await saveAnnotations({ seeds: [...s] });
  render();
}

function renderMaskList() {
  const p = P();
  const keys = Object.keys(p.key_masks).sort((a, b) => parseInt(a) - parseInt(b));
  $('#mask-list').innerHTML = keys.map(k => {
    const [f, ...rest] = k.split(':'); const l = rest.join(':');
    return `<li data-goto="${esc(k)}"><input type="checkbox" data-seed="${esc(k)}" ${p.seeds.includes(k) ? 'checked' : ''}>
      <span class="swatch" style="background:${labelColor(l)}"></span>${esc(l)} <span class="muted">frame #${f} · v${p.key_masks[k].version}</span>
      ${p.key_masks[k].issues?.length ? '<span title="validation issues">⚠︎</span>' : ''}</li>`;
  }).join('') || '<li class="muted">No masks yet.</li>';
}

$('#mask-list').addEventListener('click', e => {
  const cb = e.target.closest('[data-seed]');
  if (cb) return toggleSeed(cb.dataset.seed, cb.checked);
  const li = e.target.closest('[data-goto]');
  if (li) {
    const [f, ...rest] = li.dataset.goto.split(':');
    state.current = +f; state.activeLabel = rest.join(':'); render();
  }
});

// ------------------------------------------------------------------ process 4 (lift)
function renderLift() {
  const p = P();
  const seedLabels = [...new Set(p.seeds.map(k => k.split(':').slice(1).join(':')))];
  $('#seed-summary').innerHTML = p.seeds.length
    ? `${p.seeds.length} seed mask(s) for <b>${seedLabels.map(esc).join(', ')}</b>`
    : '<span class="muted">No seeds — tick “Use as seed” on key masks in step 2.</span>';
  const running = p.job?.status === 'running';
  $('#lift-btn').disabled = running || !p.seeds.length || !p.cameras;
  // gallery of r10 propagated masks
  const frames = p.lift_frames || [];
  const g = $('#lift-gallery');
  g.innerHTML = frames.map(f => `<figure><canvas data-f="${f}"></canvas><figcaption>frame #${f} · ${
    p.labels.filter(l => p.frame_masks[key(f, l.name)]).map(l => `<span style="color:${l.color}">■</span> ${esc(l.name)}`).join(' ') || 'no masks'}</figcaption></figure>`).join('') ||
    '<p class="muted">Propagated masks for each frame appear here after lifting.</p>';
  g.querySelectorAll('canvas').forEach(c => {
    const f = +c.dataset.f, im = img(f);
    if (!im.complete || !im.naturalWidth) return;
    c.width = im.naturalWidth; c.height = im.naturalHeight;
    const cc = c.getContext('2d'); cc.drawImage(im, 0, 0);
    for (const l of p.labels) drawPoly(cc, p.frame_masks[key(f, l.name)], l.color, 0.35, 3);
  });
}

$('#lift-btn').onclick = async () => {
  try {
    await api(`/projects/${state.pid}/lift`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ max_frames: +$('#lift-frames').value || 10 }) });
    await reload(); render();
  } catch (e) { alert(e.message); }
};

// ------------------------------------------------------------------ process 5 (explore)
let objectsData = null;
async function loadObjects() {
  objectsData = await api(`/projects/${state.pid}/objects`);
  // [tool_4 compose]: r4 + r14 + r6 -> r15 view and r16 rows
  exploreViewer.setObjects(objectsData.labels.filter(l => objectsData.boxes[l.name]).map(l => ({
    label: l.name, color: l.color, box: objectsData.boxes[l.name], cloud: objectsData.clouds[l.name]
  })));
}

function renderExplore() {
  const rows = objectsData ? objectsData.labels.filter(l => objectsData.boxes[l.name]) : [];
  const f = v => v.map(x => x.toFixed(2)).join(', ');
  $('#objects tbody').innerHTML = rows.map(l => {
    const b = objectsData.boxes[l.name];
    return `<tr data-obj="${esc(l.name)}" class="${state.selectedObject === l.name ? 'selected' : ''}">
      <td><span class="swatch" style="background:${l.color}"></span> ${esc(l.name)}</td>
      <td>${f(b.center)}</td><td>${b.size.map(x => x.toFixed(2)).join(' × ')}</td><td>${b.n_points}</td></tr>`;
  }).join('') || '<tr><td colspan="4" class="muted">No 3D objects yet — run step 3.</td></tr>';
  exploreViewer.draw();
}

// [human select] r17 -> [tool_4 modify] -> r18
function selectObject(label) {
  state.selectedObject = label;
  exploreViewer.focus(label);
  renderExplore();
}
$('#objects tbody').addEventListener('click', e => {
  const tr = e.target.closest('[data-obj]');
  if (tr) selectObject(state.selectedObject === tr.dataset.obj ? null : tr.dataset.obj);
});
exploreViewer.onPick = label => { if (label) selectObject(label); };
$('#show-all').onclick = () => selectObject(null);
$('#export').onclick = () => {
  if (!objectsData) return;
  const blob = new Blob([JSON.stringify({ labels: objectsData.labels, boxes: objectsData.boxes }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'objects.json'; a.click();
};

// ------------------------------------------------------------------ shell
function renderJob() {
  const j = P()?.job;
  const el = $('#job');
  el.className = j?.status === 'error' ? 'error' : '';
  if (!j) { el.innerHTML = ''; return; }
  const name = j.name === 'reconstruct' ? 'Reconstruction' : 'Lifting to 3D';
  if (j.status === 'running') el.innerHTML = `<span class="spinner"></span> ${name}: ${esc(j.message)}<div class="bar"><div style="width:${j.progress * 100}%"></div></div>`;
  else if (j.status === 'error') el.textContent = `${name} failed: ${j.error}`;
  else el.textContent = `${name}: ${j.message}`;
}

function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + state.tab));
  if (!P()) return;
  renderJob();
  if (state.tab === 'reconstruct') renderReconstruct();
  if (state.tab === 'annotate') { renderStrip(); renderLabels(); renderFrameCanvas(); renderMaskPanel(); renderMaskList(); }
  if (state.tab === 'lift') renderLift();
  if (state.tab === 'explore') renderExplore();
}

$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('[data-tab]');
  if (b) { state.tab = b.dataset.tab; render(); }
});
$('#project-select').onchange = e => e.target.value && openProject(e.target.value);
$('#demo').onclick = async () => { const { id } = await api('/projects/demo', { method: 'POST' }); state.tab = 'reconstruct'; openProject(id); };
$('#upload').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  const fd = new FormData(); fd.append('file', file);
  const { id } = await api('/projects', { method: 'POST', body: fd });
  state.tab = 'reconstruct'; openProject(id);
};

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

(async () => {
  await refreshProjects();
  if (location.hash.length > 1) await openProject(location.hash.slice(1)).catch(() => {});
  render();
  poll();
})();
