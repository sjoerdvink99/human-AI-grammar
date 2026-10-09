// Client state, named after the design's identifiers (without version suffix).
const STYLES = ['flat illustration', 'line art', 'isometric', 'geometric abstract', 'architectural sketch', 'poster'];
const ASPECTS = ['1:1', '4:3', '3:4', '16:9'];
const DETAILS = ['low', 'medium', 'high'];

const state = {
  // Process 1
  keywords: '',
  generationSettings: { count: 4, style: STYLES[0], aspectRatio: '1:1', detail: 'medium', palette: '' },
  designImages: [], // (design_images_1: artifact visual)*
  design: null, // (design_1: artifact visual)
  // Process 2
  referenceImage: null, // data URL
  imagePrompt: '',
  imageWeight: 0.6,
  // Process 2 → 3 (shared): render with version history; render.current indexes versions
  render: { versions: [], current: -1 }, // versions: {svg, caption, source}
  // Process 3
  region: null, // {x, y, width, height} in SVG viewBox units
  editPrompt: '',
};

const $ = (id) => document.getElementById(id);
const svgUrl = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ---------- tabs ----------
document.querySelectorAll('.tab').forEach((t) =>
  t.addEventListener('click', () => showTab(t.dataset.tab)),
);
function showTab(name) {
  document.querySelectorAll('.tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.tab === name);
    t.setAttribute('aria-selected', t.dataset.tab === name);
  });
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === name));
}

// =========================================================
// Process 1
// =========================================================
$('gs-style').innerHTML = STYLES.map((s) => `<option>${s}</option>`).join('');
$('gs-aspect').innerHTML = ASPECTS.map((s) => `<option>${s}</option>`).join('');
$('gs-detail').innerHTML = DETAILS.map(
  (d) => `<button type="button" data-v="${d}" class="${d === state.generationSettings.detail ? 'on' : ''}">${d}</button>`,
).join('');
$('gs-detail').addEventListener('click', (e) => {
  const v = e.target.dataset?.v;
  if (!v) return;
  state.generationSettings.detail = v;
  $('gs-detail').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
});

// [human specify] → generation_settings_1
function readSettings() {
  state.keywords = $('keywords').value.trim();
  Object.assign(state.generationSettings, {
    count: Math.max(1, Math.min(6, parseInt($('gs-count').value, 10) || 4)),
    style: $('gs-style').value,
    aspectRatio: $('gs-aspect').value,
    palette: $('gs-palette').value.trim(),
  });
}

// [model generate]~ → design_images_1*
$('btn-generate').addEventListener('click', async () => {
  readSettings();
  $('explore-error').textContent = '';
  if (!state.keywords) {
    $('explore-error').textContent = 'Enter some keywords first.';
    return;
  }
  const btn = $('btn-generate');
  btn.disabled = true;
  btn.textContent = 'Generating…';
  renderGalleryLoading(state.generationSettings.count, state.generationSettings.aspectRatio);
  try {
    const { designImages } = await api('/api/designs', {
      keywords: state.keywords,
      generationSettings: state.generationSettings,
    });
    state.designImages = designImages;
    state.design = null;
    renderGallery();
    renderSelected();
  } catch (e) {
    $('explore-error').textContent = e.message;
    renderGallery();
  } finally {
    btn.disabled = false;
    btn.textContent = 'Generate designs';
  }
});

function renderGalleryLoading(n, aspect) {
  const [w, h] = aspect.split(':').map(Number);
  $('gallery').innerHTML = Array.from(
    { length: n },
    () => `<div class="tile loading" style="aspect-ratio:${w}/${h}"><div class="spinner"></div></div>`,
  ).join('');
  $('gallery-hint').textContent = `Generating ${n} designs… this can take a minute.`;
}

function renderGallery() {
  const g = $('gallery');
  g.innerHTML = '';
  state.designImages.forEach((d) => {
    const tile = document.createElement('button');
    tile.className = 'tile' + (state.design?.id === d.id ? ' selected' : '') + (d.error ? ' failed' : '');
    if (d.error) {
      tile.disabled = true;
      tile.innerHTML = `<span class="error">Generation failed: ${escapeHtml(d.error)}</span>`;
    } else {
      tile.innerHTML = `<img alt="" src="${svgUrl(d.svg)}"/><span class="cap">${escapeHtml(d.caption)}</span>`;
      tile.title = d.caption;
      // [human select] → design_1
      tile.addEventListener('click', () => {
        state.design = d;
        renderGallery();
        renderSelected();
      });
    }
    g.appendChild(tile);
  });
  $('gallery-hint').textContent = state.designImages.length
    ? 'Click a design to select it. Generate again for new candidates.'
    : 'Generated designs appear here. Click one to select it.';
}

function renderSelected() {
  const d = state.design;
  $('selected-wrap').classList.toggle('hidden', !d);
  if (!d) return;
  $('selected-img').src = svgUrl(d.svg);
  $('selected-caption').textContent = d.caption;
  $('btn-download-design').href = svgUrl(d.svg);
}

// Convenience (not a design step): carry the selected design over as a reference image.
$('btn-use-reference').addEventListener('click', () => {
  if (!state.design) return;
  const b64 = btoa(unescape(encodeURIComponent(state.design.svg)));
  setReferenceImage('data:image/svg+xml;base64,' + b64);
  if (!$('image-prompt').value) $('image-prompt').value = state.keywords;
  showTab('render');
});

// =========================================================
// Process 2
// =========================================================
function setReferenceImage(dataUrl) {
  state.referenceImage = dataUrl;
  $('ref-preview').src = dataUrl;
  $('ref-preview').classList.remove('hidden');
  $('ref-placeholder').classList.add('hidden');
}
function loadFile(file) {
  if (!file) return;
  if (!/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(file.type)) {
    $('render-error').textContent = 'Please choose a PNG, JPEG, WebP, GIF or SVG image.';
    return;
  }
  if (file.size > 8 * 1024 * 1024) {
    $('render-error').textContent = 'Image is larger than 8 MB.';
    return;
  }
  $('render-error').textContent = '';
  const r = new FileReader();
  r.onload = () => setReferenceImage(r.result);
  r.readAsDataURL(file);
}
$('ref-file').addEventListener('change', (e) => loadFile(e.target.files[0]));
const drop = $('drop');
drop.addEventListener('dragover', (e) => {
  e.preventDefault();
  drop.classList.add('over');
});
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  loadFile(e.dataTransfer.files[0]);
});

// [human specify] → image_weight_1
$('image-weight').addEventListener('input', (e) => {
  state.imageWeight = Number(e.target.value);
  $('weight-out').textContent = state.imageWeight.toFixed(2);
});

// [model generate]~ → render_1
$('btn-render').addEventListener('click', async () => {
  state.imagePrompt = $('image-prompt').value.trim();
  $('render-error').textContent = '';
  if (!state.referenceImage) return ($('render-error').textContent = 'Add a reference image first.');
  if (!state.imagePrompt) return ($('render-error').textContent = 'Write an image prompt first.');
  const btn = $('btn-render');
  btn.disabled = true;
  setBusy('Generating render…');
  try {
    const { render } = await api('/api/render', {
      referenceImage: state.referenceImage,
      imagePrompt: state.imagePrompt,
      imageWeight: state.imageWeight,
    });
    pushVersion({ svg: render.svg, caption: render.caption, source: `Render: “${state.imagePrompt}” (weight ${state.imageWeight.toFixed(2)})` });
  } catch (e) {
    $('render-error').textContent = e.message;
  } finally {
    btn.disabled = false;
    setBusy(null);
  }
});

function currentRender() {
  return state.render.versions[state.render.current] || null;
}
function pushVersion(v) {
  // Branching from an older version keeps all versions (append-only history).
  state.render.versions.push(v);
  state.render.current = state.render.versions.length - 1;
  clearRegion();
  renderCanvas();
}

// =========================================================
// Process 3 (continues from render_1)
// =========================================================
const img = $('render-img');
const box = $('region-box');
let drag = null;

function viewBoxOf(svg) {
  const m = /<svg\b[^>]*\bviewBox\s*=\s*["']([^"']+)["']/i.exec(svg);
  if (m) {
    const n = m[1].trim().split(/[\s,]+/).map(Number);
    if (n.length === 4) return n;
  }
  return [0, 0, img.naturalWidth || 800, img.naturalHeight || 600];
}

function renderCanvas() {
  const v = currentRender();
  const has = !!v;
  $('canvas-wrap').classList.toggle('empty', !has);
  $('edit-panel').classList.toggle('hidden', !has);
  $('history-wrap').classList.toggle('hidden', !has);
  $('btn-download-render').classList.toggle('disabled', !has);
  $('btn-compare').disabled = !has || state.render.current === 0;
  if (!has) return;
  img.src = svgUrl(v.svg);
  $('btn-download-render').href = svgUrl(v.svg);
  $('version-label').textContent = `v${state.render.current + 1} of ${state.render.versions.length}`;
  // history
  $('history').innerHTML = '';
  state.render.versions.forEach((ver, i) => {
    const b = document.createElement('button');
    b.className = 'hist' + (i === state.render.current ? ' selected' : '');
    b.title = ver.source;
    b.innerHTML = `<img alt="" src="${svgUrl(ver.svg)}"/><span>v${i + 1}</span><small>${escapeHtml(ver.source)}</small>`;
    b.addEventListener('click', () => {
      state.render.current = i; // revert / switch version
      clearRegion();
      renderCanvas();
    });
    $('history').appendChild(b);
  });
}

// Hold to compare with the previous version.
const cmp = $('btn-compare');
const showPrev = () => {
  const prev = state.render.versions[state.render.current - 1];
  if (prev) img.src = svgUrl(prev.svg);
};
const showCur = () => currentRender() && (img.src = svgUrl(currentRender().svg));
cmp.addEventListener('pointerdown', showPrev);
cmp.addEventListener('pointerup', showCur);
cmp.addEventListener('pointerleave', showCur);

// [human select] → region_1 (drag a rectangle on the render)
function toViewBox(clientX, clientY) {
  const r = img.getBoundingClientRect();
  const [vx, vy, vw, vh] = viewBoxOf(currentRender().svg);
  // object-fit: contain — compute the drawn image rect
  const scale = Math.min(r.width / vw, r.height / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  const ox = r.left + (r.width - dw) / 2;
  const oy = r.top + (r.height - dh) / 2;
  const x = Math.max(0, Math.min(dw, clientX - ox));
  const y = Math.max(0, Math.min(dh, clientY - oy));
  return { x: vx + x / scale, y: vy + y / scale, scale, ox: ox - r.left, oy: oy - r.top, vx, vy };
}
img.addEventListener('pointerdown', (e) => {
  if (!currentRender() || $('canvas-busy').classList.contains('shown')) return;
  img.setPointerCapture(e.pointerId);
  drag = toViewBox(e.clientX, e.clientY);
});
img.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const p = toViewBox(e.clientX, e.clientY);
  setRegion({
    x: Math.min(drag.x, p.x),
    y: Math.min(drag.y, p.y),
    width: Math.abs(p.x - drag.x),
    height: Math.abs(p.y - drag.y),
  });
});
img.addEventListener('pointerup', () => {
  drag = null;
  if (state.region && (state.region.width < 4 || state.region.height < 4)) clearRegion();
});
window.addEventListener('resize', () => drawRegion());

function setRegion(r) {
  state.region = r;
  drawRegion();
  updateEditControls();
}
function clearRegion() {
  state.region = null;
  drawRegion();
  updateEditControls();
}
function drawRegion() {
  const r = state.region;
  box.classList.toggle('hidden', !r);
  if (!r || !currentRender()) return;
  const m = toViewBox(0, 0);
  box.style.left = `${m.ox + (r.x - m.vx) * m.scale}px`;
  box.style.top = `${m.oy + (r.y - m.vy) * m.scale}px`;
  box.style.width = `${r.width * m.scale}px`;
  box.style.height = `${r.height * m.scale}px`;
}
function updateEditControls() {
  const r = state.region;
  $('region-hint').textContent = r
    ? `Region: x ${r.x.toFixed(0)}, y ${r.y.toFixed(0)}, ${r.width.toFixed(0)} × ${r.height.toFixed(0)}`
    : 'Drag on the render to select a region.';
  $('btn-edit').disabled = !r;
  $('btn-clear-region').disabled = !r;
}
$('btn-clear-region').addEventListener('click', clearRegion);

// [human specify] → edit_prompt_1 ; [model modify]~ → render_1 (new version; loop)
async function applyEdit() {
  state.editPrompt = $('edit-prompt').value.trim();
  $('edit-error').textContent = '';
  if (!state.region) return ($('edit-error').textContent = 'Select a region first.');
  if (!state.editPrompt) return ($('edit-error').textContent = 'Describe the edit first.');
  $('btn-edit').disabled = true;
  setBusy('Editing region…');
  try {
    const { render } = await api('/api/edit', {
      render: currentRender().svg,
      region: state.region,
      editPrompt: state.editPrompt,
    });
    pushVersion({ svg: render.svg, caption: render.caption, source: `Edit: “${state.editPrompt}”` });
    $('edit-prompt').value = '';
  } catch (e) {
    $('edit-error').textContent = e.message;
  } finally {
    setBusy(null);
    updateEditControls();
  }
}
$('btn-edit').addEventListener('click', applyEdit);
$('edit-prompt').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !$('btn-edit').disabled) applyEdit();
});

function setBusy(text) {
  const b = $('canvas-busy');
  b.classList.toggle('hidden', !text);
  b.classList.toggle('shown', !!text);
  if (text) $('busy-text').textContent = text + ' (this can take a minute)';
  $('canvas-wrap').classList.toggle('empty', !currentRender() && !text);
  if (text) $('canvas-empty').classList.add('hidden');
  else $('canvas-empty').classList.remove('hidden');
}

function escapeHtml(s = '') {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
