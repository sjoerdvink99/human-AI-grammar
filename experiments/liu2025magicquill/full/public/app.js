// System X client. Identifiers follow design.json: image, brush_strokes, edit_settings, prompt,
// edges, edge_condition, color_condition, mask, image_2 / refined_image / subtracted_image.
const $ = (id) => document.getElementById(id);
const MAX_SIDE = 768;

const state = {
  image: null,            // image_1: PNG data URL of the image being edited
  history: [],            // earlier versions of image (accepted edits), for undo/compare
  historyIndex: -1,
  brushStrokes: [],       // brush_strokes_1*: {type, color, width, points}
  tool: 'add',
  prompt: '',             // prompt_1 / prompt_2
  conditions: null,       // {conditionsId, mode, edges, edgeCondition, colorCondition, mask}
  candidate: null,        // {image, kind}
  busy: false,
};

const imageCanvas = $('imageCanvas'), strokeCanvas = $('strokeCanvas');
const ictx = imageCanvas.getContext('2d'), sctx = strokeCanvas.getContext('2d');
let imgEl = null, candEl = null;

// ------------------------------------------------------------------ edit_settings
const SETTINGS = ['strength', 'maskPadding', 'feather', 'edgeThreshold'];
function readSettings() {
  return Object.fromEntries(SETTINGS.map((k) => [k, Number($(k).value)]));
}
for (const k of SETTINGS) $(k).addEventListener('input', (e) => (e.target.nextElementSibling.value = e.target.value));
$('size').addEventListener('input', (e) => ($('sizeOut').value = e.target.value));
$('color').addEventListener('input', (e) => ($('colorDot').style.background = e.target.value));
$('colorDot').style.background = $('color').value;

// ------------------------------------------------------------------ loading image_1
function loadImageEl(url) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
}
async function normalizeUpload(url) {
  const im = await loadImageEl(url);
  const s = Math.min(1, MAX_SIDE / Math.max(im.naturalWidth, im.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s);
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}
async function startWith(url) {
  state.history = []; state.historyIndex = -1;
  await setImage(url, true);
}
async function setImage(url, pushHistory) {
  state.image = url;
  imgEl = await loadImageEl(url);
  if (pushHistory) {
    state.history = state.history.slice(0, state.historyIndex + 1);
    state.history.push(url);
    state.historyIndex = state.history.length - 1;
  }
  imageCanvas.width = strokeCanvas.width = imgEl.naturalWidth;
  imageCanvas.height = strokeCanvas.height = imgEl.naturalHeight;
  $('canvasWrap').classList.remove('empty');
  state.brushStrokes = []; state.conditions = null; state.candidate = null; candEl = null;
  renderAll();
}

$('upload').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  await startWith(await normalizeUpload(URL.createObjectURL(f)));
  e.target.value = '';
});
$('canvasWrap').addEventListener('dragover', (e) => e.preventDefault());
$('canvasWrap').addEventListener('drop', async (e) => {
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f && f.type.startsWith('image/')) await startWith(await normalizeUpload(URL.createObjectURL(f)));
});
$('sample').addEventListener('click', () => startWith(sampleImage()));
$('download').addEventListener('click', () => {
  const a = document.createElement('a'); a.href = state.image; a.download = 'system-x-edit.png'; a.click();
});

function sampleImage() {
  const c = document.createElement('canvas'); c.width = 640; c.height = 448;
  const g = c.getContext('2d');
  let gr = g.createLinearGradient(0, 0, 0, 280); gr.addColorStop(0, '#7fb4e8'); gr.addColorStop(1, '#d9ecf7');
  g.fillStyle = gr; g.fillRect(0, 0, 640, 280);
  gr = g.createLinearGradient(0, 280, 0, 448); gr.addColorStop(0, '#79a85a'); gr.addColorStop(1, '#4e7a3a');
  g.fillStyle = gr; g.fillRect(0, 280, 640, 168);
  g.fillStyle = '#9bb7cf'; g.beginPath(); g.moveTo(0, 280); g.lineTo(140, 170); g.lineTo(260, 280); g.fill();
  g.beginPath(); g.moveTo(180, 280); g.lineTo(330, 150); g.lineTo(470, 280); g.fill();
  g.fillStyle = '#c8a27a'; g.fillRect(400, 230, 140, 100);
  g.fillStyle = '#8c3b2f'; g.beginPath(); g.moveTo(388, 232); g.lineTo(470, 175); g.lineTo(552, 232); g.fill();
  g.fillStyle = '#5a3a22'; g.fillRect(455, 280, 30, 50);
  g.fillStyle = '#e8f2f8'; g.fillRect(415, 250, 28, 24); g.fillRect(500, 250, 28, 24);
  g.fillStyle = '#5c3d26'; g.fillRect(118, 300, 14, 60);
  g.fillStyle = '#2f6b2f'; g.beginPath(); g.arc(125, 290, 38, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fff6'; g.beginPath(); g.ellipse(200, 70, 60, 18, 0, 0, Math.PI * 2); g.fill();
  return c.toDataURL('image/png');
}

// ------------------------------------------------------------------ [human specify] brush_strokes
document.querySelectorAll('.tool').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
function setTool(t) {
  state.tool = t;
  document.querySelectorAll('.tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
}
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if (k === 'a') setTool('add'); else if (k === 's') setTool('subtract'); else if (k === 'c') setTool('color');
  else if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); undoStroke(); }
});

let drawing = null;
function toImageXY(e) {
  const r = strokeCanvas.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * strokeCanvas.width, ((e.clientY - r.top) / r.height) * strokeCanvas.height];
}
strokeCanvas.addEventListener('pointerdown', (e) => {
  if (!state.image || state.busy || state.candidate) return;
  strokeCanvas.setPointerCapture(e.pointerId);
  const scale = strokeCanvas.width / strokeCanvas.getBoundingClientRect().width;
  drawing = { type: state.tool, color: $('color').value, width: Math.round(Number($('size').value) * scale), points: [toImageXY(e)] };
  state.brushStrokes.push(drawing);
  renderStrokes();
});
strokeCanvas.addEventListener('pointermove', (e) => {
  if (!drawing) return;
  const p = toImageXY(e), last = drawing.points[drawing.points.length - 1];
  if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 2) { drawing.points.push(p.map((v) => Math.round(v * 10) / 10)); renderStrokes(); }
});
const endStroke = () => { if (drawing) { drawing = null; invalidateConditions(); renderAll(); } };
strokeCanvas.addEventListener('pointerup', endStroke);
strokeCanvas.addEventListener('pointercancel', endStroke);

function undoStroke() { if (state.candidate || state.busy) return; state.brushStrokes.pop(); invalidateConditions(); renderAll(); }
$('undoStroke').addEventListener('click', undoStroke);
$('clearStrokes').addEventListener('click', () => { if (state.candidate || state.busy) return; state.brushStrokes = []; invalidateConditions(); renderAll(); });
// Strokes changed: the old conditions no longer describe them, so process 2 cannot reuse them.
function invalidateConditions() { state.conditions = null; }

// ------------------------------------------------------------------ rendering
function strokeStyle(s) {
  if (s.type === 'add') return { color: '#1db954', alpha: 0.95, width: Math.max(3, Math.min(s.width, 6)) };
  if (s.type === 'subtract') return { color: '#e5484d', alpha: 0.45, width: s.width };
  return { color: s.color, alpha: 0.75, width: s.width };
}
function renderStrokes() {
  sctx.clearRect(0, 0, strokeCanvas.width, strokeCanvas.height);
  for (const s of state.brushStrokes) {
    const st = strokeStyle(s);
    sctx.save();
    sctx.globalAlpha = st.alpha; sctx.strokeStyle = st.color; sctx.lineWidth = st.width;
    sctx.lineCap = 'round'; sctx.lineJoin = 'round';
    sctx.beginPath();
    s.points.forEach(([x, y], i) => (i ? sctx.lineTo(x, y) : sctx.moveTo(x, y)));
    if (s.points.length === 1) sctx.lineTo(s.points[0][0] + 0.01, s.points[0][1]);
    sctx.stroke();
    sctx.restore();
  }
}
function renderImage(showOriginal = false) {
  if (!imgEl) return;
  ictx.clearRect(0, 0, imageCanvas.width, imageCanvas.height);
  ictx.drawImage(candEl && !showOriginal ? candEl : imgEl, 0, 0);
}
function mode() {
  const s = state.brushStrokes;
  if (s.some((x) => x.type !== 'subtract')) return 'edit';     // process 1
  if (s.length) return 'subtract';                            // process 3
  return null;
}
function renderAll() {
  renderImage(); renderStrokes();
  const m = mode();
  const counts = ['add', 'subtract', 'color'].map((t) => [t, state.brushStrokes.filter((s) => s.type === t).length]).filter((x) => x[1]);
  $('strokeCount').textContent = counts.length ? counts.map(([t, n]) => `${n} ${t}`).join(' · ') : 'No strokes';
  $('generate').disabled = !state.image || !m || state.busy || !!state.candidate;
  $('modeHint').textContent = !state.image ? 'Upload an image to start.'
    : state.candidate ? 'Accept or reject the candidate to continue.'
    : m === 'edit' ? 'Brush-guided edit: the prompt will be inferred from your strokes.'
    : m === 'subtract' ? 'Subtract-only edit: the marked content is removed; no prompt needed.'
    : 'Draw strokes on the image.';
  $('download').disabled = !state.image;
  $('canvasWrap').classList.toggle('previewing', !!state.candidate);
  $('previewBar').hidden = !state.candidate;
  if (state.candidate) $('previewLabel').textContent = { image_2: 'Edited image', refined_image: 'Refined image', subtracted_image: 'Image with content removed' }[state.candidate.kind];
  const canRefine = !!state.conditions && state.conditions.mode === 'edit' && !state.busy;
  $('prompt').disabled = !canRefine;
  $('refine').disabled = !canRefine || !$('prompt').value.trim();
  $('prompt').value = state.prompt;
  renderConditions(); renderHistory();
}
function renderConditions() {
  const c = state.conditions, box = $('conds');
  box.innerHTML = '';
  if (!c) { box.innerHTML = '<p class="hint">Shown after model_2 and the preprocessing pipeline run.</p>'; return; }
  const pre = c.mode === 'subtract' ? 'subtract_' : '';
  for (const [k, label] of [['edges', 'edges'], ['edgeCondition', pre + 'edge_condition'], ['colorCondition', pre + 'color_condition'], ['mask', pre + 'mask']])
    box.append(figure(c[k], label, () => zoom(c[k])));
}
function renderHistory() {
  const box = $('history'); box.innerHTML = '';
  state.history.forEach((url, i) => {
    const f = figure(url, i === 0 ? 'original' : `v${i + 1}`, () => revertTo(i));
    if (i === state.historyIndex) f.classList.add('current');
    f.title = 'Return to this version';
    box.append(f);
  });
}
function figure(src, caption, onclick) {
  const f = document.createElement('figure');
  const im = document.createElement('img'); im.src = src; im.onclick = onclick;
  const cap = document.createElement('figcaption'); cap.textContent = caption;
  f.append(im, cap); return f;
}
function zoom(src) {
  const d = document.createElement('dialog'); const im = document.createElement('img'); im.src = src;
  d.append(im); d.onclick = () => d.remove(); document.body.append(d); d.showModal();
}
async function revertTo(i) {
  if (state.busy || state.candidate) return;
  state.historyIndex = i;
  await setImage(state.history[i], false);
}

// ------------------------------------------------------------------ pipeline steps view
const STEP_DEFS = {
  edit: [['model_1', 'generate', 'prompt'], ['model_2', 'extract', 'edges'], ['tool', 'translate', 'edge, color, mask'], ['model_3', 'modify', 'image_2'], ['human', 'select', 'accept / reject']],
  subtract: [['model_2', 'extract', 'edges'], ['tool', 'translate', 'subtract conditions'], ['model_3', 'modify', 'subtracted_image'], ['human', 'select', 'accept / reject']],
  refine: [['human', 'modify', 'prompt_2'], ['model_3', 'modify', 'refined_image'], ['human', 'select', 'accept / reject']],
};
let steps = [];
function showSteps(kind) {
  steps = STEP_DEFS[kind].map(([actor, op, out]) => ({ actor, op, out, status: 'pending' }));
  drawSteps();
}
function setStep(i, status, note) { if (steps[i]) { steps[i].status = status; steps[i].note = note; drawSteps(); } }
function drawSteps() {
  const ol = $('steps'); ol.innerHTML = '';
  for (const s of steps) {
    const li = document.createElement('li'); li.className = s.status;
    const icon = { pending: '○', running: '◌', done: '✓', error: '✕' }[s.status];
    li.innerHTML = `<span class="st">${icon}</span><span><code>[${s.actor} ${s.op}]</code> → ${s.out}${s.note ? ` <small>${escapeHtml(s.note)}</small>` : ''}</span>`;
    ol.append(li);
  }
}
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function api(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
function setBusy(on, text = '') {
  state.busy = on; $('busy').hidden = !on; $('busyText').textContent = text;
  renderAll();
}
async function step(i, text, fn) {
  setStep(i, 'running'); $('busyText').textContent = text;
  try { const t0 = performance.now(); const r = await fn(); setStep(i, 'done', `${((performance.now() - t0) / 1000).toFixed(1)}s`); return r; }
  catch (e) { setStep(i, 'error', e.message); throw e; }
}

// ------------------------------------------------------------------ process 1 / process 3: Generate
$('generate').addEventListener('click', async () => {
  const m = mode(); if (!m) return;
  const body = { image: state.image, strokes: state.brushStrokes, settings: readSettings() };
  showSteps(m); setBusy(true, 'Starting…');
  try {
    if (m === 'edit') {
      // model_1 (prompt) and model_2 + tool (conditions) read the same state and are independent: run them concurrently.
      const [p, cond] = await Promise.all([
        step(0, 'model_1 is inferring the prompt…', () => api('/api/p1/prompt', body)),
        (async () => { setStep(1, 'running'); setStep(2, 'running');
          try { const r = await api('/api/p1/conditions', body); setStep(1, 'done'); setStep(2, 'done'); return r; }
          catch (e) { setStep(1, 'error', e.message); setStep(2, 'error'); throw e; } })(),
      ]);
      state.prompt = p.prompt; state.conditions = { ...cond, mode: 'edit' }; renderAll();
      const out = await step(3, 'model_3 is generating the edit…', () => api('/api/generate', { conditionsId: cond.conditionsId, prompt: state.prompt }));
      await showCandidate(out.image, 'image_2'); setStep(4, 'running');
    } else {
      const cond = await step(0, 'Extracting edges and preparing controls…', () => api('/api/p3/conditions', body));
      setStep(1, 'done');
      state.conditions = { ...cond, mode: 'subtract' }; renderAll();
      const out = await step(2, 'model_3 is removing the content…', () => api('/api/generate', { conditionsId: cond.conditionsId }));
      await showCandidate(out.image, 'subtracted_image'); setStep(3, 'running');
    }
  } catch (e) {
    alert(`Generation failed: ${e.message}`);
  } finally { setBusy(false); }
});

// ------------------------------------------------------------------ process 2: refine the inferred prompt
$('prompt').addEventListener('input', (e) => { state.prompt = e.target.value; $('refine').disabled = !e.target.value.trim() || !state.conditions; });
$('refine').addEventListener('click', async () => {
  if (!state.conditions || state.conditions.mode !== 'edit') return;
  if (state.candidate) { state.candidate = null; candEl = null; }     // the new preview replaces the open candidate
  showSteps('refine'); setStep(0, 'done');
  setBusy(true, 'model_3 is regenerating with your prompt…');
  try {
    const out = await step(1, 'model_3 is regenerating with your prompt…', () => api('/api/generate', { conditionsId: state.conditions.conditionsId, prompt: state.prompt }));
    await showCandidate(out.image, 'refined_image'); setStep(2, 'running');
  } catch (e) {
    alert(`Generation failed: ${e.message}`);
  } finally { setBusy(false); }
});

// ------------------------------------------------------------------ [human select]: accept / reject
async function showCandidate(url, kind) {
  state.candidate = { image: url, kind };
  candEl = await loadImageEl(url);
  renderAll();
}
$('accept').addEventListener('click', async () => {
  const c = state.candidate; if (!c) return;
  const keepPrompt = state.prompt;
  setStepLast('done', 'accepted');
  await setImage(c.image, true);        // the result becomes the next image_1: the loop continues
  state.prompt = keepPrompt; renderAll();
});
$('reject').addEventListener('click', () => {
  state.candidate = null; candEl = null;  // keep image_1, strokes, and conditions: the user can adjust or refine
  setStepLast('error', 'rejected');
  renderAll();
});
function setStepLast(status, note) { setStep(steps.length - 1, status, note); }
const cmp = $('compare');
const showOrig = (on) => renderImage(on);
cmp.addEventListener('pointerdown', () => showOrig(true));
['pointerup', 'pointerleave'].forEach((ev) => cmp.addEventListener(ev, () => showOrig(false)));

renderAll();
