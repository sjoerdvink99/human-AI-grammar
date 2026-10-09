// @ts-check
// Client for System X. Holds the UI-side copies of the design's representations:
// room_image, segmentation_map, depth_map (process 1); requirements, controls (human modify);
// designs* and liked_bookmarked (human select).

const $ = (id) => /** @type {any} */ (document.getElementById(id));
const LABEL_COLORS = {
  wall: '#8fb3d9', floor: '#c69060', ceiling: '#e8e2a0', window: '#7fd3e6', door: '#a67dc4',
  cabinet: '#9e6b4a', bed: '#e08aa8', sofa: '#e0795a', chair: '#f0a35a', table: '#b89a6a',
  shelf: '#7a8f5a', lamp: '#f5d04a', rug: '#d36a8a', curtain: '#9cb0e0', plant: '#5ab36a',
  artwork: '#c45ad0', fireplace: '#d05a3a', appliance: '#909090', other: '#bbbbbb',
};

/** @type {any} */
let project = null;
// A ?project=<id> link opens a shared session (e.g. homeowner and designer on the same room).
let projectId = new URLSearchParams(location.search).get('project') || localStorage.getItem('systemx.project');
let pollTimer = 0;
let lastRoundsSig = '';
let ratioTouched = false;
let layer = 'photo';
let lastAnalysis = '';

// ---- API ----------------------------------------------------------------------
async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

// ---- Process 1: upload room_image --------------------------------------------
async function upload(file) {
  if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type)) return alert('Please choose a PNG, JPEG or WebP photo.');
  const dataUrl = await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(file); });
  const img = new Image();
  img.src = /** @type {string} */ (dataUrl);
  await img.decode();
  // Downscale large photos so model input stays small.
  const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const jpeg = c.toDataURL('image/jpeg', 0.9);
  project = await api('POST', '/api/projects', {
    imageBase64: jpeg.split(',')[1], mime: 'image/jpeg', width: c.width, height: c.height,
  });
  projectId = project.id;
  localStorage.setItem('systemx.project', projectId);
  ratioTouched = false;
  lastRoundsSig = '';
  lastAnalysis = '';
  initControls();
  render();
  poll();
}

// ---- Rendering ----------------------------------------------------------------
function render() {
  const hasProject = !!project;
  $('drop').hidden = hasProject;
  $('roomView').hidden = !hasProject;
  $('newRoom').hidden = !hasProject;
  if (!hasProject) return;
  renderRoom();
  renderControlsState();
  renderPreferred();
  renderRounds();
}

function renderRoom() {
  const img = $('roomImg');
  if (img.getAttribute('src') !== project.room_image.url) img.src = project.room_image.url;
  const a = project.analysis;
  const st = $('analysisStatus');
  st.className = 'status' + (a.status === 'error' ? ' error' : '');
  if (a.status === 'running' || a.status === 'pending') st.innerHTML = `<span class="spinner"></span>${a.step || 'Starting analysis…'}`;
  else if (a.status === 'error') st.innerHTML = `Analysis failed: ${escapeHtml(a.error)} <button id="reanalyze">Retry</button>`;
  else st.textContent = `Analyzed: ${project.segmentation_map.segments.length} regions, ${project.depth_map.rows}×${project.depth_map.cols} depth grid.`;
  $('reanalyze')?.addEventListener('click', async () => { project = await api('POST', `/api/projects/${projectId}/analyze`); render(); poll(); });

  const sig = a.status + JSON.stringify(project.segmentation_map?.segments?.length) + !!project.depth_map;
  if (sig !== lastAnalysis) {
    lastAnalysis = sig;
    drawSegmentation();
    drawDepth();
  }
  for (const b of document.querySelectorAll('.seg-toggle button')) {
    const l = /** @type {HTMLElement} */ (b).dataset.layer;
    b.classList.toggle('on', l === layer);
    /** @type {HTMLButtonElement} */ (b).disabled = l === 'seg' ? !project.segmentation_map : l === 'depth' ? !project.depth_map : false;
  }
  $('segSvg').toggleAttribute('hidden', layer !== 'seg' || !project.segmentation_map); // SVG has no .hidden property
  $('segLabels').hidden = layer !== 'seg' || !project.segmentation_map;
  $('depthCanvas').hidden = layer !== 'depth' || !project.depth_map;
  $('legend').hidden = layer !== 'seg';
}

function drawSegmentation() {
  const svg = $('segSvg');
  const labels = $('segLabels');
  svg.innerHTML = '';
  labels.innerHTML = '';
  $('legend').innerHTML = '';
  const seg = project.segmentation_map;
  if (!seg) return;
  const used = new Set();
  for (const s of seg.segments) {
    const color = LABEL_COLORS[s.label] || '#bbb';
    used.add(s.label);
    const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    poly.setAttribute('points', s.polygon.map((p) => p.join(',')).join(' '));
    poly.setAttribute('fill', color);
    poly.setAttribute('fill-opacity', '0.55');
    poly.setAttribute('stroke', '#fff');
    poly.setAttribute('stroke-width', '0.003');
    svg.appendChild(poly);
    const cx = s.polygon.reduce((t, p) => t + p[0], 0) / s.polygon.length;
    const cy = s.polygon.reduce((t, p) => t + p[1], 0) / s.polygon.length;
    const span = document.createElement('span');
    span.textContent = s.label;
    span.style.left = `${cx * 100}%`;
    span.style.top = `${cy * 100}%`;
    labels.appendChild(span);
  }
  $('legend').innerHTML = [...used].map((l) => `<span><i style="background:${LABEL_COLORS[l]}"></i>${l}</span>`).join('');
}

function drawDepth() {
  const d = project.depth_map;
  const canvas = $('depthCanvas');
  if (!d) return;
  // Paint the coarse grid into a tiny canvas, then upscale with smoothing.
  const small = document.createElement('canvas');
  small.width = d.cols;
  small.height = d.rows;
  const ctx = small.getContext('2d');
  const im = ctx.createImageData(d.cols, d.rows);
  d.values.forEach((row, r) => row.forEach((v, c) => {
    const i = (r * d.cols + c) * 4;
    // near = warm/light, far = cool/dark
    im.data[i] = Math.round(255 * (1 - v) * 0.95 + 20);
    im.data[i + 1] = Math.round(200 * (1 - v) + 30);
    im.data[i + 2] = Math.round(120 + 100 * v);
    im.data[i + 3] = 255;
  }));
  ctx.putImageData(im, 0, 0);
  canvas.width = project.room_image.width;
  canvas.height = project.room_image.height;
  const big = canvas.getContext('2d');
  big.imageSmoothingEnabled = true;
  big.imageSmoothingQuality = 'high';
  big.drawImage(small, 0, 0, canvas.width, canvas.height);
}

function initControls() {
  const req = project.requirements[project.requirements.length - 1];
  const ctl = project.controls[project.controls.length - 1];
  $('requirements').value = req;
  $('adherence').value = ctl.adherence;
  $('newRatio').value = ctl.newRatio;
  $('batchSize').value = ctl.batchSize;
  updateOutputs();
}

function updateOutputs() {
  $('adherenceOut').textContent = Number($('adherence').value).toFixed(2);
  const r = Number($('newRatio').value);
  const n = Number($('batchSize').value);
  $('batchOut').textContent = n;
  const pref = project?.preferred_prompts?.length || 0;
  const nNew = pref ? Math.round(n * r) : n;
  $('newRatioOut').textContent = `${Math.round(r * 100)}%`;
  $('ratioHint').textContent = pref
    ? `Next batch: ${nNew} new direction${nNew === 1 ? '' : 's'}, ${n - nNew} variation${n - nNew === 1 ? '' : 's'} of preferred designs.`
    : 'All designs use new directions until you like or bookmark one.';
}

function renderControlsState() {
  const ready = project.analysis.status === 'done';
  const busy = project.busy;
  const btn = $('generate');
  btn.disabled = !ready || busy;
  btn.textContent = project.rounds.length ? 'Generate more' : 'Generate designs';
  const gs = $('genStatus');
  const r = project.rounds[project.rounds.length - 1];
  gs.className = 'status';
  if (!ready) gs.textContent = 'Waiting for room analysis…';
  else if (busy && r) {
    const steps = { queued: 'Queued…', directions: 'model_3: proposing new design directions…', composing: 'Composing image prompts…', generating: `model_4: rendering designs (${r.designs.filter((d) => d.status === 'done').length}/${r.designs.length})…` };
    gs.innerHTML = `<span class="spinner"></span>${steps[r.status] || r.status}`;
  } else if (r?.status === 'error') { gs.className = 'status error'; gs.textContent = `Round ${r.n} failed: ${r.error}`; }
  else gs.textContent = '';
  // Default to a 50/50 mix once preferences exist, unless the user set the slider.
  if (project.preferred_prompts.length && !ratioTouched && Number($('newRatio').value) === 1) {
    $('newRatio').value = 0.5;
  }
  updateOutputs();
}

function renderPreferred() {
  const list = $('preferred');
  const pp = project.preferred_prompts;
  $('prefCount').textContent = pp.length ? `(${pp.length}, v${project.preferred_prompts_versions})` : '';
  list.innerHTML = pp.length
    ? pp.map((p) => `<li><b title="sampling weight">×${p.weight}</b>${escapeHtml(p.direction)}</li>`).join('')
    : '<li class="muted">Like ♥ or bookmark ★ a design to add its prompt here.</li>';
  const all = project.rounds.flatMap((r) => r.designs);
  const bms = all.filter((d) => project.liked_bookmarked[d.id]?.bookmarked && d.url);
  $('bookmarks').innerHTML = bms.length
    ? bms.map((d) => `<img src="${d.url}" data-id="${d.id}" alt="Bookmarked design" />`).join('')
    : '<span class="muted">None yet.</span>';
  for (const img of $('bookmarks').querySelectorAll('img')) img.onclick = () => openLightbox(all.find((d) => d.id === img.dataset.id));
}

function renderRounds() {
  const sig = JSON.stringify([project.rounds, project.liked_bookmarked]);
  if (sig === lastRoundsSig) return;
  lastRoundsSig = sig;
  const box = $('rounds');
  if (!project.rounds.length) {
    box.innerHTML = '<p class="muted">Designs appear here after the room has been analyzed and you press <em>Generate designs</em>.</p>';
    return;
  }
  const ar = `${project.room_image.width}/${project.room_image.height}`;
  box.innerHTML = [...project.rounds].reverse().map((r) => `
    <div class="round">
      <div class="round-head">
        <h3>Round ${r.n}${r.n === 1 ? ' · initial' : ''}</h3>
        <span class="meta">requirements v${r.requirements_version} · controls v${r.controls_version} (adherence ${r.controls.adherence.toFixed(2)}, new ${Math.round(r.controls.newRatio * 100)}%) · preferred prompts v${r.preferred_prompts_version}</span>
      </div>
      ${r.requirements ? `<div class="meta muted">“${escapeHtml(r.requirements)}”</div>` : ''}
      <div class="chips">${r.new_directions.map((d) => `<span class="chip" title="new direction (model_3)">${escapeHtml(d)}</span>`).join('')}
        ${!r.new_directions.length && ['queued', 'directions'].includes(r.status) ? '<span class="muted"><span class="spinner"></span>proposing directions…</span>' : ''}</div>
      ${r.status === 'error' ? `<p class="status error">${escapeHtml(r.error)}</p>` : ''}
      <div class="grid">${r.designs.map((d) => card(d, ar)).join('')}</div>
    </div>`).join('');
  for (const el of box.querySelectorAll('[data-act]')) el.addEventListener('click', onCardAction);
}

function card(d, ar) {
  const sel = project.liked_bookmarked[d.id] || {};
  const pref = sel.liked || sel.bookmarked;
  const img = d.status === 'done'
    ? `<img src="${d.url}" alt="Design ${d.id}" data-act="zoom" data-id="${d.id}" loading="lazy" />`
    : d.status === 'error'
      ? `<span>Generation failed.<br/><small>${escapeHtml(d.error.slice(0, 120))}</small></span>`
      : '<span><span class="spinner"></span>rendering…</span>';
  return `<div class="card ${pref ? 'preferred-card' : ''}">
    <div class="img" style="--ar:${ar}">${img}</div>
    <div class="body">
      <span class="badge ${d.source === 'preferred' ? 'preferred' : ''}">${d.source === 'preferred' ? 'variation of favourite' : 'new direction'}</span>
      <details><summary>${escapeHtml(d.direction.slice(0, 70))}${d.direction.length > 70 ? '…' : ''}</summary><p>${escapeHtml(d.prompt)}</p></details>
    </div>
    <div class="actions">
      <button class="like ${sel.liked ? 'on' : ''}" data-act="like" data-id="${d.id}" title="Like" ${d.status !== 'done' ? 'disabled' : ''}>♥</button>
      <button class="bm ${sel.bookmarked ? 'on' : ''}" data-act="bookmark" data-id="${d.id}" title="Bookmark" ${d.status !== 'done' ? 'disabled' : ''}>★</button>
      <button class="regen" data-act="regen" data-id="${d.id}" title="Regenerate this design with the same prompt" ${d.status === 'pending' ? 'disabled' : ''}>⟳ Regenerate</button>
    </div>
  </div>`;
}

// human select -> liked_bookmarked (server runs tool expand)
async function onCardAction(e) {
  const el = e.currentTarget;
  const id = el.dataset.id;
  const sel = project.liked_bookmarked[id] || { liked: false, bookmarked: false };
  try {
    if (el.dataset.act === 'zoom') return openLightbox(project.rounds.flatMap((r) => r.designs).find((d) => d.id === id));
    if (el.dataset.act === 'like') project = await api('POST', `/api/projects/${projectId}/feedback`, { designId: id, liked: !sel.liked });
    if (el.dataset.act === 'bookmark') project = await api('POST', `/api/projects/${projectId}/feedback`, { designId: id, bookmarked: !sel.bookmarked });
    if (el.dataset.act === 'regen') { project = await api('POST', `/api/projects/${projectId}/designs/${id}/regenerate`); poll(); }
    render();
  } catch (err) { alert(err.message); }
}

function openLightbox(d) {
  if (!d?.url) return;
  $('lbImg').src = d.url;
  $('lbPrompt').textContent = d.prompt;
  $('lightbox').showModal();
}

// human modify (requirements, controls) -> model_3 expand -> tool compose -> model_4 generate
async function generate() {
  try {
    project = await api('POST', `/api/projects/${projectId}/generate`, {
      requirements: $('requirements').value,
      controls: { adherence: Number($('adherence').value), newRatio: Number($('newRatio').value), batchSize: Number($('batchSize').value) },
    });
    render();
    poll();
  } catch (err) { alert(err.message); }
}

// ---- Polling for generative steps ----------------------------------------------
function needsPoll() {
  if (!project) return false;
  return project.analysis.status === 'running' || project.analysis.status === 'pending' || project.busy
    || project.rounds.some((r) => r.designs.some((d) => d.status === 'pending'));
}
function poll() {
  clearTimeout(pollTimer);
  pollTimer = window.setTimeout(async () => {
    try { project = await api('GET', `/api/projects/${projectId}`); render(); } catch { /* retry next tick */ }
    if (needsPoll()) poll();
  }, 1500);
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---- Wiring ---------------------------------------------------------------------
$('file').addEventListener('change', (e) => upload(e.target.files[0]));
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('drag'); });
drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('drag'); upload(e.dataTransfer.files[0]); });
$('generate').addEventListener('click', generate);
$('newRatio').addEventListener('input', () => { ratioTouched = true; updateOutputs(); });
$('adherence').addEventListener('input', updateOutputs);
$('batchSize').addEventListener('input', updateOutputs);
for (const b of document.querySelectorAll('.seg-toggle button')) {
  b.addEventListener('click', () => { layer = /** @type {HTMLElement} */ (b).dataset.layer || 'photo'; renderRoom(); });
}
$('newRoom').addEventListener('click', () => {
  if (!confirm('Start over with a new room photo? The current session stays on the server until restart.')) return;
  localStorage.removeItem('systemx.project');
  project = null; projectId = null; lastRoundsSig = '';
  $('rounds').innerHTML = '';
  $('preferred').innerHTML = '';
  $('bookmarks').innerHTML = '';
  $('generate').disabled = true;
  render();
});

(async () => {
  if (projectId) {
    try { project = await api('GET', `/api/projects/${projectId}`); initControls(); render(); if (needsPoll()) poll(); return; } catch { localStorage.removeItem('systemx.project'); projectId = null; }
  }
  render();
})();
