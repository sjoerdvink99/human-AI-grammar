// System X frontend. Names follow design.json identifiers (r1 … r15) and operations.
import { rasterizePolygons, enforcePoints, toolTranslate, crop, maskToRgba, composite } from './tools.js';

const MAX_SIDE = 1024;
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ state
const state = {
  mode: 'edit',              // 'edit' = processes 1 + 2, 'remove' = process 3
  r1: null,                  // { w, h, rgba, url } — current artifact (r1_1)
  history: [],               // committed versions of r1 (loop rounds), for revert
  points: [],                // r2* (edit) or r10* (remove): { x, y, positive }
  action: 'replace',         // part of r3
  run: null,                 // one pipeline round, see newRun()
  busy: false,
};

function newRun(kind, request) {
  return {
    kind,                    // 'edit' | 'remove'
    request,                 // r3 or r11
    points: state.points.slice(),
    r4: [],                  // versions of the edit prompt: r4_1, r4_2, …
    target: '',
    r5: null, label: '',     // mask from model_2
    r6: null, r7: null, r8: null, // translate outputs (r12/r13/r14 in process 3)
    candidates: [],          // { id, url, rgba, note, prompt }
    steps: [],
  };
}

// ------------------------------------------------------------------ canvas helpers
const imageCanvas = $('imageCanvas');
const overlay = $('overlay');
const ictx = imageCanvas.getContext('2d');
const octx = overlay.getContext('2d');

function rgbaToUrl(rgba, w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
  return c.toDataURL('image/png');
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('could not load image'));
    img.src = src;
  });
}

function imageToR1(img) {
  const s = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const w = Math.round((img.naturalWidth || img.width) * s), h = Math.round((img.naturalHeight || img.height) * s);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  return { w, h, rgba, url: c.toDataURL('image/png') };
}

function setR1(r1, label) {
  state.r1 = r1;
  state.history.push({ ...r1, label });
  state.points = [];
  state.run = null;
  renderAll();
}

function drawSample() {
  const w = 768, h = 512, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, h * 0.6);
  sky.addColorStop(0, '#7db7e8'); sky.addColorStop(1, '#dcecf7');
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff3b0'; g.beginPath(); g.arc(640, 90, 42, 0, 7); g.fill();
  const grass = g.createLinearGradient(0, h * 0.6, 0, h);
  grass.addColorStop(0, '#79b05a'); grass.addColorStop(1, '#3f7a2e');
  g.fillStyle = grass; g.fillRect(0, h * 0.6, w, h);
  // house
  g.fillStyle = '#e8d5b0'; g.fillRect(90, 200, 220, 170);
  g.fillStyle = '#9c3d2e'; g.beginPath(); g.moveTo(70, 205); g.lineTo(200, 110); g.lineTo(330, 205); g.fill();
  g.fillStyle = '#6b4a2e'; g.fillRect(180, 290, 50, 80);
  g.fillStyle = '#a9d3f0'; g.fillRect(115, 235, 45, 40); g.fillRect(250, 235, 45, 40);
  // tree
  g.fillStyle = '#6d4c2f'; g.fillRect(468, 250, 22, 120);
  g.fillStyle = '#2f6b2a'; g.beginPath(); g.arc(479, 225, 60, 0, 7); g.fill();
  // red ball with shading
  const ball = g.createRadialGradient(585, 400, 6, 600, 415, 42);
  ball.addColorStop(0, '#ff8a80'); ball.addColorStop(1, '#b71c1c');
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(605, 455, 40, 8, 0, 0, 7); g.fill();
  g.fillStyle = ball; g.beginPath(); g.arc(600, 415, 40, 0, 7); g.fill();
  return { w, h, rgba: g.getImageData(0, 0, w, h).data, url: c.toDataURL('image/png') };
}

// Image shown to models with r2/r10 drawn as numbered dots.
function annotatedUrl(points) {
  const { w, h } = state.r1;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.drawImage(imageCanvas, 0, 0);
  const r = Math.max(6, Math.round(Math.min(w, h) * 0.012));
  points.forEach((p, i) => {
    g.fillStyle = p.positive ? '#00e05a' : '#ff2d2d';
    g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.arc(p.x, p.y, r, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#000'; g.font = `bold ${Math.round(r * 1.4)}px sans-serif`;
    g.fillText(String(i + 1), p.x + r + 2, p.y - r);
  });
  return c.toDataURL('image/png');
}

async function rasterizeSvg(svg, w, h) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = await loadImageElement(url);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, w, h);
    return g.getImageData(0, 0, w, h).data;
  } catch {
    throw new Error('model_3 returned an SVG the browser cannot render — try "Repaint again"');
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ------------------------------------------------------------------ API
async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// ------------------------------------------------------------------ steps (pipeline panel)
const STEP_DEFS = {
  edit: [
    ['specify', '[human specify] → r2*, r3'],
    ['model1', '[model_1 generate]~ → r4 prompt'],
    ['model2', '[model_2 extract] → r5 mask'],
    ['translate', '[tool translate] → r6, r7, r8'],
    ['model3', '[model_3 modify]~ → r1_2'],
    ['select', '[human select] → r1'],
  ],
  remove: [
    ['specify', '[human specify] → r10*, r11'],
    ['model2', '[model_2 extract] → r5 mask'],
    ['translate', '[tool translate] → r12, r13, r14'],
    ['model3', '[model_3 modify]~ → r15'],
    ['select', '[human select] → r1'],
  ],
};
function setStep(key, status, detail = '') {
  const run = state.run;
  if (!run) return;
  const s = run.steps.find((x) => x.key === key);
  s.status = status; s.detail = detail;
  if (status === 'running') s.t0 = Date.now();
  if (status === 'done' || status === 'error') s.ms = Date.now() - (s.t0 || Date.now());
  renderSteps();
}

// ------------------------------------------------------------------ process 1 / process 3
async function runPipeline(kind) {
  hideError();
  if (!state.r1) return showError('Load an image first.');
  if (!state.points.some((p) => p.positive)) return showError('Click on the object first (at least one include point).');
  let request;
  if (kind === 'edit') {
    const change = $('change').value.trim();
    if (!change) return showError('Describe the change.');
    request = { action: state.action, change, dilation: +$('dilation').value };   // r3
  } else {
    request = { action: 'remove', background_hint: $('bgHint').value.trim(), dilation: +$('dilation2').value }; // r11
  }
  state.run = newRun(kind, request);
  state.run.steps = STEP_DEFS[kind].map(([key, label]) => ({ key, label, status: 'pending' }));
  setBusy(true);
  setStep('specify', 'done', `${state.run.points.length} points`);
  renderAll();
  const { w, h, url } = state.r1;
  const annotated = annotatedUrl(state.run.points);
  const run = state.run;
  try {
    if (kind === 'edit') {
      // [model_1 generate]~ : r1 + r2* + r3 -> r4
      setStep('model1', 'running');
      const g = await api('/api/model1/generate', { image: url, annotated, points: run.points, request, width: w, height: h });
      if (state.run !== run) return;
      run.r4.push(g.prompt);
      run.target = g.target;
      setStep('model1', 'done', g.target);
      renderPrompt();
    }
    // [model_2 extract] : r1 + r2* -> r5
    setStep('model2', 'running');
    const ex = await api('/api/model2/extract', { image: url, annotated, points: run.points, width: w, height: h });
    if (state.run !== run) return;
    const raw = rasterizePolygons(ex.polygons, w, h);
    const { mask, repaired } = enforcePoints(raw, run.points, w, h);
    run.r5 = mask; run.label = ex.label;
    setStep('model2', 'done', `${ex.label || 'object'}${repaired ? ` · ${repaired} point(s) repaired` : ''}`);
    drawOverlay();

    // [tool translate] : r5 (+ r1, dilation) -> r6 + r7 + r8
    setStep('translate', 'running');
    Object.assign(run, toolTranslate(state.r1.rgba, run.r5, w, h, request.dilation));
    setStep('translate', 'done', `region ${run.r8.w}×${run.r8.h}`);
    drawOverlay();

    // [model_3 modify]~
    await repaint(kind === 'edit' ? 'r1_2' : 'r15_1', run.r4[run.r4.length - 1] || null);
    setStep('select', 'running', 'choose a version to keep');
  } catch (e) {
    const s = run.steps.find((x) => x.status === 'running');
    if (s) setStep(s.key, 'error', e.message);
    showError(e.message);
  } finally {
    setBusy(false);
    renderAll();
  }
}

// [model_3 modify]~ : r1 + r3/r11 + r4? + r6 + r7 + r8 -> candidate image
async function repaint(id, prompt) {
  const run = state.run;
  const { w, h, rgba } = state.r1;
  const box = run.r8;
  setStep('model3', 'running');
  const res = await api('/api/model3/modify', {
    width: w, height: h, box, request: run.request, prompt,
    original: rgbaToUrl(crop(rgba, w, box), box.w, box.h),
    masked: rgbaToUrl(crop(run.r6, w, box), box.w, box.h),
    mask: rgbaToUrl(crop(maskToRgba(run.r7), w, box), box.w, box.h),
    context: rgbaToUrl(run.r6, w, h),
  });
  if (state.run !== run) return;
  const patch = await rasterizeSvg(res.svg, box.w, box.h);
  const out = composite(rgba, w, h, run.r7, box, res.base, patch);
  run.candidates.push({ id, url: rgbaToUrl(out, w, h), rgba: out, note: res.note, base: res.base, prompt });
  setStep('model3', 'done', `${run.candidates.length} candidate(s)`);
  renderCompare();
}

// ------------------------------------------------------------------ process 2
// [human modify] r4_1 -> r4_2, then [model_3 modify]~ reusing r1, r3, r6, r7, r8 -> r9
async function repaintWithEditedPrompt() {
  const run = state.run;
  if (!run || !run.r8 || run.kind !== 'edit') return;
  const text = $('prompt').value.trim();
  if (!text) return showError('The prompt is empty.');
  hideError();
  if (text !== run.r4[run.r4.length - 1]) run.r4.push(text);
  renderPrompt();
  setBusy(true);
  try {
    const n = run.candidates.filter((c) => c.id.startsWith('r9')).length + 1;
    await repaint(`r9_${n}`, text);
    setStep('select', 'running', 'choose a version to keep');
  } catch (e) { setStep('model3', 'error', e.message); showError(e.message); }
  finally { setBusy(false); renderAll(); }
}

async function repaintAgain() {
  const run = state.run;
  if (!run || !run.r8) return;
  hideError(); setBusy(true);
  try {
    const prompt = run.kind === 'edit' ? run.r4[run.r4.length - 1] : null;
    const base = run.kind === 'edit' ? 'r1_2' : 'r15_1';
    await repaint(`${base}·${run.candidates.length + 1}`, prompt);
  } catch (e) { setStep('model3', 'error', e.message); showError(e.message); }
  finally { setBusy(false); renderAll(); }
}

// [human select]: keep the original or a candidate -> r1 (loop back to the start state)
function keep(candidate) {
  if (!candidate) { state.points = []; state.run = null; renderAll(); return; }
  const r1 = { w: state.r1.w, h: state.r1.h, rgba: candidate.rgba, url: candidate.url };
  setR1(r1, `${state.run.kind === 'edit' ? state.run.request.action : 'remove'}: ${state.run.kind === 'edit' ? state.run.request.change : state.run.label || 'object'}`);
}

// ------------------------------------------------------------------ rendering
function renderAll() {
  renderCanvas(); drawOverlay(); renderSteps(); renderPrompt(); renderCompare(); renderHistory();
  $('pointCount').textContent = `${state.points.length} point${state.points.length === 1 ? '' : 's'}`;
}

function renderCanvas() {
  $('empty').hidden = !!state.r1;
  if (!state.r1) return;
  const { w, h, rgba } = state.r1;
  for (const c of [imageCanvas, overlay]) { c.width = w; c.height = h; }
  ictx.putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
  $('dims').textContent = `${w}×${h}px`;
}

function drawOverlay() {
  if (!state.r1) return;
  const { w, h } = state.r1;
  octx.clearRect(0, 0, w, h);
  const run = state.run;
  const mask = run?.r7 || run?.r5;
  if (mask && $('showMask').checked) {
    const img = octx.createImageData(w, h);
    for (let i = 0; i < mask.length; i++) if (mask[i]) {
      const core = run.r5 && run.r5[i];
      img.data.set(core ? [40, 120, 255, 110] : [40, 120, 255, 55], i * 4);
    }
    octx.putImageData(img, 0, 0);
  }
  if (run?.r8 && $('showBox').checked) {
    octx.setLineDash([6, 4]); octx.strokeStyle = '#ffb300'; octx.lineWidth = 2;
    octx.strokeRect(run.r8.x + 1, run.r8.y + 1, run.r8.w - 2, run.r8.h - 2); octx.setLineDash([]);
  }
  const pts = run ? run.points : state.points;
  const r = Math.max(5, Math.round(Math.min(w, h) * 0.01));
  for (const p of pts) {
    octx.fillStyle = p.positive ? '#00c853' : '#ff1744';
    octx.strokeStyle = '#fff'; octx.lineWidth = 2;
    octx.beginPath(); octx.arc(p.x, p.y, r, 0, 7); octx.fill(); octx.stroke();
  }
}

function renderSteps() {
  const ol = $('steps');
  const steps = state.run?.steps || STEP_DEFS[state.mode].map(([key, label]) => ({ key, label, status: 'pending' }));
  ol.innerHTML = '';
  for (const s of steps) {
    const li = document.createElement('li');
    li.className = s.status;
    li.innerHTML = `<span class="dot"></span><span class="lbl"></span><small></small>`;
    li.querySelector('.lbl').textContent = s.label;
    li.querySelector('small').textContent = [s.detail, s.ms ? `${(s.ms / 1000).toFixed(1)}s` : ''].filter(Boolean).join(' · ');
    ol.appendChild(li);
  }
}

function renderPrompt() {
  const run = state.run;
  const show = run?.kind === 'edit' && run.r4.length > 0;
  $('promptBox').hidden = !show;
  if (!show) return;
  const latest = run.r4[run.r4.length - 1];
  if (document.activeElement !== $('prompt')) $('prompt').value = latest;
  $('promptVer').textContent = `r4_${run.r4.length}`;
  $('repaintEdited').disabled = state.busy || !run.r8;
}

function card(title, url, sub, onKeep) {
  const d = document.createElement('div');
  d.className = 'cand';
  d.innerHTML = `<div class="ct"><b></b><button class="btn small">Keep</button></div><img alt="" /><p></p>`;
  d.querySelector('b').textContent = title;
  d.querySelector('img').src = url;
  d.querySelector('p').textContent = sub || '';
  d.querySelector('img').addEventListener('click', () => window.open(url, '_blank'));
  d.querySelector('button').addEventListener('click', onKeep);
  d.querySelector('button').disabled = state.busy;
  return d;
}

function renderCompare() {
  const run = state.run;
  const show = !!run && (run.candidates.length > 0);
  $('compareBox').hidden = !show;
  if (!show) return;
  const box = $('candidates');
  box.innerHTML = '';
  box.appendChild(card('Original · r1_1', state.r1.url, 'keep the image unchanged', () => keep(null)));
  for (const c of run.candidates.slice().reverse()) {
    const sub = [c.note, c.prompt && c.id.startsWith('r9') ? `prompt: “${c.prompt.slice(0, 90)}…”` : '', `base: ${c.base}`].filter(Boolean).join(' — ');
    box.appendChild(card(`Edit · ${c.id}`, c.url, sub, () => keep(c)));
  }
  $('repaintAgain').disabled = state.busy;
}

function renderHistory() {
  const box = $('history');
  box.innerHTML = '';
  state.history.forEach((v, i) => {
    const d = document.createElement('button');
    d.className = 'ver' + (v.url === state.r1?.url ? ' current' : '');
    d.title = 'Revert to this version';
    d.innerHTML = `<img alt="" /><span></span>`;
    d.querySelector('img').src = v.url;
    d.querySelector('span').textContent = `${i + 1}. ${v.label}`;
    d.addEventListener('click', () => {
      if (state.busy) return;
      state.r1 = { w: v.w, h: v.h, rgba: v.rgba, url: v.url };
      state.points = []; state.run = null; renderAll();
    });
    box.appendChild(d);
  });
}

function setBusy(b) {
  state.busy = b;
  for (const id of ['runEdit', 'runRemove', 'sample', 'clearPoints']) $(id).disabled = b;
  document.body.classList.toggle('busy', b);
  renderPrompt(); renderCompare();
}
function showError(m) { $('error').textContent = m; $('error').hidden = false; }
function hideError() { $('error').hidden = true; }

// ------------------------------------------------------------------ events
function canvasPoint(ev) {
  const rect = overlay.getBoundingClientRect();
  return {
    x: Math.round(((ev.clientX - rect.left) / rect.width) * overlay.width),
    y: Math.round(((ev.clientY - rect.top) / rect.height) * overlay.height),
  };
}
function addPoint(ev, positive) {
  if (!state.r1 || state.busy) return;
  ev.preventDefault();
  if (state.run) state.run = null;      // a new [human specify] starts a new round
  const p = canvasPoint(ev);
  state.points.push({ ...p, positive });
  renderAll();
}
overlay.addEventListener('click', (ev) => addPoint(ev, !ev.shiftKey));
overlay.addEventListener('contextmenu', (ev) => addPoint(ev, false));
$('clearPoints').addEventListener('click', () => { state.points = []; state.run = null; renderAll(); });

document.querySelectorAll('.modes button').forEach((b) => b.addEventListener('click', () => {
  if (state.busy) return;
  state.mode = b.dataset.mode;
  document.querySelectorAll('.modes button').forEach((x) => x.classList.toggle('active', x === b));
  $('editForm').hidden = state.mode !== 'edit';
  $('removeForm').hidden = state.mode !== 'remove';
  state.run = null; hideError(); renderAll();
}));
$('actionSeg').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
  state.action = b.dataset.action;
  $('actionSeg').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
}));
$('dilation').addEventListener('input', () => { $('dilOut').textContent = `${$('dilation').value} px`; });
$('dilation2').addEventListener('input', () => { $('dilOut2').textContent = `${$('dilation2').value} px`; });
$('editForm').addEventListener('submit', (e) => { e.preventDefault(); runPipeline('edit'); });
$('removeForm').addEventListener('submit', (e) => { e.preventDefault(); runPipeline('remove'); });
$('repaintEdited').addEventListener('click', repaintWithEditedPrompt);
$('resetPrompt').addEventListener('click', () => { if (state.run?.r4.length) $('prompt').value = state.run.r4[0]; });
$('repaintAgain').addEventListener('click', repaintAgain);
$('showMask').addEventListener('change', drawOverlay);
$('showBox').addEventListener('change', drawOverlay);
$('sample').addEventListener('click', () => { state.history = []; setR1(drawSample(), 'sample'); });
$('file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const url = URL.createObjectURL(f);
  try { state.history = []; setR1(imageToR1(await loadImageElement(url)), f.name); }
  catch (err) { showError(err.message); }
  finally { URL.revokeObjectURL(url); e.target.value = ''; }
});

renderAll();
