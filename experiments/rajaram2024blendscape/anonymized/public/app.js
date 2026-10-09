// System X frontend. State names carry the design identifiers in comments (r1 … r27).
import {
  removeBackground, canvasForAspect, defaultLayout, refitLayout, modifyLayout, translatePlacements,
  composeGeneratePrompt, composeEditPrompt, composeRefinePrompt, composeComposite, composeRecord,
  extractRecord, composeLayoutGuide,
} from '/shared/tools.js';

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const MAX_PHOTO = 768;

// ---------------------------------------------------------------- state
/** Products, produced by P1 and shared by every mode. */
const P = {
  photos: [],     // r1_1*  uploaded photos (data URLs)
  cutouts: [],    // r2_1*  {dataUrl, width, height}
  references: [], // r3_1*  {dataUrl, width, height}
  proxies: [],    // r3_2*  SVG strings (null while loading / failed)
  proxyStatus: [],// 'loading' | 'ok' | 'error'
};

/** Compose mode: processes 2, 4, 5, 6. */
const S = {
  view: 'layout',
  layout: null,       // r7  {canvas, boxes}; layoutRaw holds r7_2 during P6
  layoutVersion: 1,
  layoutRaw: null,
  placements: [],     // r8_1*
  spec: null,         // r9
  prompt: '',         // r10_1 / r21_1
  promptId: 'r10_1',
  scene: null,        // r11  SVG string
  sceneVersion: 0,
  layers: [],         // r12*
  composite: null,    // r13
  compositeVersion: 0,
  region: null,       // r22_1 {x,y,w,h}
  brief: null,        // {subject r4_1, style r5_1, settings r6_1}
  busy: false,
};

/** Edit mode: process 3. */
const E = {
  view: 'layout',
  scene: null,        // r15  {kind: 'raster'|'svg', src, canvasFromImage}
  sceneVersion: 0,
  edited: null,       // r15_2 SVG
  layout: null,       // r7_2
  spec: null,         // r9_2
  prompt: '',         // r16_1
  layers: [],         // r17*
  composite: null,    // r18_1
  busy: false,
};

/** Gallery: process 7. */
const G = {
  designs: [],        // r14*
  selected: null,     // r24_1
  extracted: null,    // r25_1 scene + r26_1 layout
  guide: null,        // r27_1
};

let mode = 'compose';

// ---------------------------------------------------------------- helpers
const blobUrls = new Map();
/** Render SVG through a blob URL so ids inside separate SVGs never collide. */
function svgUrl(key, svg) {
  if (blobUrls.has(key)) URL.revokeObjectURL(blobUrls.get(key));
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  blobUrls.set(key, url);
  return url;
}

function toast(msg, isError = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast${isError ? ' error' : ''}`;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), isError ? 7000 : 3500);
}

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

const sizes = () => P.cutouts.map((c) => ({ width: c.width, height: c.height }));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function readFile(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = reject;
    fr.readAsDataURL(file);
  });
}
function readText(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = reject;
    fr.readAsText(file);
  });
}
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('could not load image'));
    img.src = src;
  });
}
function pixelsToDataUrl(data, w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
  return c.toDataURL('image/png');
}

// ---------------------------------------------------------------- pipeline indicator (shows each design step)
let pipeline = [];
function setPipeline(labels) {
  pipeline = labels.map((label) => ({ label, status: 'pending' }));
  renderPipeline();
}
function markStep(i, status) {
  if (pipeline[i]) pipeline[i].status = status;
  renderPipeline();
}
function renderPipeline() {
  $('#pipeline').innerHTML = pipeline
    .map((s) => `<span class="pipe ${s.status}">${s.status === 'running' ? '<span class="spinner"></span>' : ''}${esc(s.label)}</span>`)
    .join('');
}
/** Run a list of [label, fn] steps in order, updating the indicator. */
async function runSteps(steps) {
  setPipeline(steps.map((s) => s[0]));
  for (let i = 0; i < steps.length; i++) {
    markStep(i, 'running');
    try {
      await steps[i][1]();
      markStep(i, 'done');
    } catch (e) {
      markStep(i, 'error');
      throw e;
    }
  }
}

// ================================================================ P1 — products
// tool_1 extract: r1 → r2 + r3_1 ; model_2 modify: r3_1 → r3_2
async function extractProducts(files) {
  for (const file of files) {
    if (!file.type.startsWith('image/')) continue;
    const dataUrl = await readFile(file);
    const img = await loadImage(dataUrl);
    const scale = Math.min(1, MAX_PHOTO / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const { cutout, reference, bbox } = removeBackground(ctx.getImageData(0, 0, w, h).data, w, h);
    const index = P.photos.length;
    P.photos.push(dataUrl);
    P.cutouts.push({ dataUrl: pixelsToDataUrl(cutout, bbox.w, bbox.h), width: bbox.w, height: bbox.h });
    P.references.push({ dataUrl: pixelsToDataUrl(reference, bbox.w, bbox.h), width: bbox.w, height: bbox.h });
    P.proxies.push(null);
    P.proxyStatus.push('loading');
    productsChanged();
    vectorize(index);
  }
}

async function vectorize(i) {
  P.proxyStatus[i] = 'loading';
  P.proxies[i] = null;
  renderProducts();
  const ref = P.references[i];
  try {
    const { svg } = await api('/api/p1/proxy', { reference: ref.dataUrl, width: ref.width, height: ref.height });
    if (P.references[i] !== ref) return; // product removed meanwhile
    P.proxies[i] = svg;
    P.proxyStatus[i] = 'ok';
  } catch (e) {
    if (P.references[i] !== ref) return;
    P.proxyStatus[i] = 'error';
    toast(`Vector stand-in failed for product ${i + 1}: ${e.message}`, true);
  }
  renderProducts();
  if (!S.scene) updatePlacements();
  renderStage();
}

function removeProduct(i) {
  for (const k of Object.keys(P)) P[k].splice(i, 1);
  const reindex = (layout) => layout && {
    canvas: layout.canvas,
    boxes: layout.boxes.filter((b) => b.product !== i).map((b) => ({ ...b, product: b.product > i ? b.product - 1 : b.product })),
  };
  S.layout = reindex(S.layout);
  E.layout = reindex(E.layout);
  productsChanged(true);
}

/** Keep layouts in step with the product list. */
function productsChanged(removed = false) {
  const sz = sizes();
  for (const st of [S, E]) {
    if (!st.layout) {
      if (st === S || E.scene) st.layout = defaultLayout(st === S ? canvasForAspect($('#brief-form').aspect.value) : E.scene.canvas, sz);
      continue;
    }
    if (removed) continue;
    const have = new Set(st.layout.boxes.map((b) => b.product));
    const fresh = defaultLayout(st.layout.canvas, sz).boxes.filter((b) => !have.has(b.product));
    st.layout = { canvas: st.layout.canvas, boxes: [...st.layout.boxes, ...fresh] };
  }
  if (S.scene && S.layers.length) {
    S.composite = composeComposite({ layers: S.layers, cutouts: P.cutouts, layout: S.layout });
    S.compositeVersion++;
  }
  updatePlacements();
  renderProducts();
  renderStage();
}

function renderProducts() {
  const list = $('#product-list');
  if (!P.cutouts.length) {
    list.innerHTML = '<p class="muted small">No products yet.</p>';
    return;
  }
  list.innerHTML = P.cutouts.map((c, i) => {
    const st = P.proxyStatus[i];
    const proxy = st === 'ok'
      ? `<img src="${svgUrl(`proxy-${i}`, P.proxies[i])}" alt="vector stand-in ${i + 1}" />`
      : st === 'loading' ? '<span class="spinner"></span>' : '<span class="muted small">failed</span>';
    return `<div class="product" data-i="${i}">
      <div class="thumb" title="cutout r2_1"><span class="tag">#${i + 1} cutout</span><img src="${c.dataUrl}" alt="cutout ${i + 1}" /></div>
      <div class="thumb" title="vector stand-in r3_2"><span class="tag">stand-in</span>${proxy}</div>
      <div class="actions">
        <button class="icon-btn" data-act="regen" ${st === 'loading' ? 'disabled' : ''} title="Regenerate the vector stand-in">↻</button>
        <button class="icon-btn" data-act="remove" title="Remove product">✕</button>
      </div></div>`;
  }).join('');
}

// ================================================================ stage (shared view for layouts, scenes, composites)
/**
 * @param {object} o
 * @param {{width:number,height:number}} o.canvas
 * @param {string|null} o.bgUrl      background image URL
 * @param {object|null} o.layout     boxes to show
 * @param {'edit'|'static'|'none'} o.boxes
 * @param {boolean} o.ghosts         show cutouts inside boxes
 * @param {(raw:object)=>void} [o.onLayout]  commit of a human layout change
 * @param {boolean} [o.regionSelect]
 */
function drawStage(o) {
  const stage = $('#stage');
  stage.className = `stage${o.composite ? ' composite-mode' : ''}${o.regionSelect ? ' region-mode' : ''}`;
  stage.style.aspectRatio = `${o.canvas.width} / ${o.canvas.height}`;
  const bg = o.bgUrl
    ? `<div class="layer-bg"><img src="${o.bgUrl}" alt="" draggable="false" /></div>`
    : '<div class="layer-bg grid-bg"></div>';
  const pct = (v, total) => `${(v / total) * 100}%`;
  const boxes = o.layout && o.boxes !== 'none'
    ? o.layout.boxes.map((b, k) => `<div class="box ${o.boxes === 'static' ? 'static' : ''}" data-k="${k}" style="left:${pct(b.x, o.canvas.width)};top:${pct(b.y, o.canvas.height)};width:${pct(b.w, o.canvas.width)};height:${pct(b.h, o.canvas.height)}">
        <span class="label">#${b.product + 1}</span>
        ${o.ghosts && P.cutouts[b.product] ? `<img class="ghost" src="${P.cutouts[b.product].dataUrl}" alt="" draggable="false" />` : ''}
        ${o.boxes === 'edit' ? '<span class="handle"></span>' : ''}</div>`).join('')
    : '';
  const region = o.region ? `<div class="region" style="left:${pct(o.region.x, o.canvas.width)};top:${pct(o.region.y, o.canvas.height)};width:${pct(o.region.w, o.canvas.width)};height:${pct(o.region.h, o.canvas.height)}"></div>` : '';
  const busy = o.busy ? `<div class="overlay-busy"><span><span class="spinner"></span> ${esc(o.busy)}</span></div>` : '';
  stage.innerHTML = bg + boxes + region + busy;
  stage._opts = o;
}

/** Pointer interactions on the stage: move/resize boxes (human specify r7 / human modify r7), draw region (human select r22). */
function installStageInteractions() {
  const stage = $('#stage');
  let drag = null;
  stage.addEventListener('pointerdown', (ev) => {
    const o = stage._opts;
    if (!o || o.busy) return;
    const rect = stage.getBoundingClientRect();
    const k2c = o.canvas.width / rect.width; // screen px → canvas px
    const boxEl = ev.target.closest('.box');
    if (boxEl && o.boxes === 'edit') {
      const k = Number(boxEl.dataset.k);
      drag = { kind: ev.target.classList.contains('handle') ? 'resize' : 'move', k, el: boxEl, sx: ev.clientX, sy: ev.clientY, k2c, start: { ...o.layout.boxes[k] }, layout: structuredClone(o.layout) };
      boxEl.classList.add('dragging');
      if (!boxEl.querySelector('img.ghost') && P.cutouts[drag.start.product]) {
        boxEl.insertAdjacentHTML('afterbegin', `<img class="ghost" src="${P.cutouts[drag.start.product].dataUrl}" alt="" draggable="false" style="opacity:.5" />`);
      }
    } else if (o.regionSelect) {
      const x = (ev.clientX - rect.left) * k2c, y = (ev.clientY - rect.top) * k2c;
      drag = { kind: 'region', x0: x, y0: y, k2c, rect };
    } else return;
    stage.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  });
  stage.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const o = stage._opts;
    if (drag.kind === 'region') {
      const x = (ev.clientX - drag.rect.left) * drag.k2c, y = (ev.clientY - drag.rect.top) * drag.k2c;
      const r = { x: Math.min(x, drag.x0), y: Math.min(y, drag.y0), w: Math.abs(x - drag.x0), h: Math.abs(y - drag.y0) };
      drag.region = r;
      let el = stage.querySelector('.region');
      if (!el) { stage.insertAdjacentHTML('beforeend', '<div class="region"></div>'); el = stage.querySelector('.region'); }
      Object.assign(el.style, { left: `${(r.x / o.canvas.width) * 100}%`, top: `${(r.y / o.canvas.height) * 100}%`, width: `${(r.w / o.canvas.width) * 100}%`, height: `${(r.h / o.canvas.height) * 100}%` });
      return;
    }
    const dx = (ev.clientX - drag.sx) * drag.k2c, dy = (ev.clientY - drag.sy) * drag.k2c;
    const b = drag.layout.boxes[drag.k];
    if (drag.kind === 'move') { b.x = drag.start.x + dx; b.y = drag.start.y + dy; }
    else {
      const ratio = drag.start.w / drag.start.h;
      b.w = Math.max(16, drag.start.w + dx);
      b.h = b.w / ratio;
    }
    Object.assign(drag.el.style, { left: `${(b.x / o.canvas.width) * 100}%`, top: `${(b.y / o.canvas.height) * 100}%`, width: `${(b.w / o.canvas.width) * 100}%`, height: `${(b.h / o.canvas.height) * 100}%` });
  });
  const end = () => {
    if (!drag) return;
    const o = stage._opts;
    const d = drag;
    drag = null;
    if (d.kind === 'region') {
      if (d.region && d.region.w > 8 && d.region.h > 8) o.onRegion?.(d.region);
      else o.onRegion?.(null);
    } else {
      o.onLayout?.(d.layout);
    }
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
}

function renderViewSwitch(views, active, onPick) {
  $('#view-switch').innerHTML = views.map(([k, label, disabled]) => `<button data-view="${k}" class="${k === active ? 'active' : ''}" ${disabled ? 'disabled' : ''}>${label}</button>`).join('');
  $('#view-switch').onclick = (ev) => {
    const b = ev.target.closest('button[data-view]');
    if (b && !b.disabled) onPick(b.dataset.view);
  };
}

function renderStage() {
  if (mode === 'compose') renderComposeStage();
  else if (mode === 'edit') renderEditStage();
}

// ================================================================ P2 — generate scene
function updatePlacements() {
  // tool_1 translate: r3_2* + r7_1 → r8_1*
  if (!S.layout) { S.placements = []; return; }
  S.placements = translatePlacements(P.proxies.map((p, i) => (P.proxyStatus[i] === 'ok' ? p : null)), S.layout);
}

function placementsSvg() {
  const { width, height } = S.layout.canvas;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><defs><pattern id="g" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#eeece7"/></pattern></defs><rect width="100%" height="100%" fill="#fbfaf8"/><rect width="100%" height="100%" fill="url(#g)"/><g opacity="0.85">${S.placements.join('')}</g></svg>`;
}

function renderComposeStage() {
  const hasScene = !!S.scene;
  if (!hasScene && S.view !== 'layout') S.view = 'layout';
  renderViewSwitch([
    ['layout', 'Layout', false],
    ['composite', 'Composite', !hasScene],
    ['scene', 'Scene', !hasScene],
  ], S.view, (v) => { S.view = v; renderStage(); });

  const busy = S.busy || null;
  if (!S.layout) {
    $('#stage').className = 'stage';
    $('#stage').style.aspectRatio = '';
    $('#stage').innerHTML = '<div class="empty-stage">Add product photos on the left, write a brief, and generate a scene.</div>';
    $('#stage')._opts = null;
    $('#stage-meta').textContent = '';
    return;
  }
  const canvas = S.layout.canvas;
  if (S.view === 'layout') {
    // P2 human specify r7_1 over the r8 placement guides
    drawStage({
      canvas, layout: S.layout, boxes: 'edit', ghosts: false, busy,
      bgUrl: svgUrl('placements', placementsSvg()),
      onLayout: (raw) => {
        if (S.scene) { arrangeProducts(raw); updatePlacements(); renderStage(); return; } // after generation this is P6
        S.layout = modifyLayout(raw, { grid: 1, sizes: sizes() });
        updatePlacements();
        renderStage();
      },
    });
    $('#stage-meta').textContent = `r7_1 layout · r8_1 placements · ${canvas.width}×${canvas.height}`;
  } else if (S.view === 'composite') {
    // P6 human modify r7 → tool_1 modify → tool_1 compose r13
    drawStage({
      canvas, layout: S.layout, boxes: 'edit', composite: true, busy,
      bgUrl: svgUrl('composite', S.composite),
      onLayout: (raw) => arrangeProducts(raw),
    });
    $('#stage-meta').textContent = `r13_${S.compositeVersion} composite · r7_${S.layoutVersion} layout`;
  } else {
    // P5 human select r22 on r11
    drawStage({
      canvas, layout: S.layout, boxes: 'static', busy, region: S.region, regionSelect: true,
      bgUrl: svgUrl('scene', S.scene),
      onRegion: (r) => { S.region = r; renderRegion(); renderStage(); },
    });
    $('#stage-meta').textContent = `r11_${S.sceneVersion} scene${S.region ? ' · r22_1 region' : ''} — drag to select a region`;
  }
}

function readBrief(form) {
  const f = form.elements;
  return {
    subject: f.subject.value.trim(),          // r4
    style: f.style.value.trim(),              // r5
    settings: {                               // r6
      aspect: f.aspect.value,
      lighting: f.lighting.value,
      mood: f.mood.value.trim(),
      palette: [f.c1.value, f.c2.value, f.c3.value],
      ...(f.strength ? { strength: f.strength.value } : {}),
    },
  };
}

function setBusy(st, label) {
  st.busy = label;
  for (const id of ['generate-btn', 'refine-btn', 'region-btn', 'edit-btn']) $(`#${id}`).disabled = !!(S.busy || E.busy);
  renderStage();
}

function requireProducts() {
  if (!P.cutouts.length) throw new Error('Add at least one product photo first.');
  if (P.proxyStatus.some((s) => s === 'loading')) throw new Error('Wait until the vector stand-ins are ready.');
  if (P.proxyStatus.some((s) => s === 'error')) throw new Error('A vector stand-in failed; regenerate it (↻) or remove the product.');
}

async function generateScene(ev) {
  ev.preventDefault();
  try {
    requireProducts();
    const brief = readBrief($('#brief-form')); // human specify: r4_1 r5_1 r6_1 (+ r7_1 from the stage)
    if (!brief.subject) throw new Error('Write a subject brief.');
    S.brief = brief;
    const canvas = canvasForAspect(brief.settings.aspect);
    if (S.layout.canvas.width !== canvas.width || S.layout.canvas.height !== canvas.height) S.layout = refitLayout(S.layout, canvas, sizes());
    S.view = 'layout';
    S.region = null;
    renderRegion();
    setBusy(S, 'Generating scene…');
    let spec, scene, layers;
    await runSteps([
      ['tool translate → r8', async () => { updatePlacements(); }],
      ['model_1 expand → r9_1', async () => {
        spec = (await api('/api/expand', { mode: 'generate', subject: brief.subject, style: brief.style, settings: brief.settings, layout: S.layout })).spec;
        S.spec = spec; renderSpec();
      }],
      ['tool compose → r10_1', async () => {
        S.prompt = composeGeneratePrompt(brief.subject, brief.style, spec); S.promptId = 'r10_1'; renderSpec();
      }],
      ['model_2 generate → r11_1', async () => {
        scene = (await api('/api/p2/generate', { prompt: S.prompt, placements: S.placements, layout: S.layout })).svg;
      }],
      ['model_5 extract → r12_1', async () => {
        layers = (await api('/api/layers', { scene, layout: S.layout })).layers;
      }],
      ['tool compose → r13_1', async () => {
        S.scene = scene; S.sceneVersion = 1; S.layers = layers; S.layoutVersion = 1;
        S.composite = composeComposite({ layers, cutouts: P.cutouts, layout: S.layout });
        S.compositeVersion = 1;
        S.view = 'composite';
      }],
      ['tool compose → r14_1*', async () => {
        const record = composeRecord({ composite: S.composite, scene, layers, cutouts: P.cutouts, layout: S.layout, prompt: S.prompt, spec, subject: brief.subject, style: brief.style });
        await api('/api/designs', record);
        await loadGallery();
      }],
    ]);
    toast('Scene generated and saved to the gallery.');
  } catch (e) {
    toast(e.message, true);
  } finally {
    setBusy(S, null);
    renderLayers();
  }
}

// ================================================================ P4 — refine
async function refineScene(ev) {
  ev.preventDefault();
  const f = ev.target.elements;
  try {
    if (!S.scene) throw new Error('Generate a scene first.');
    const instruction = f.instruction.value.trim(); // r19_1
    if (!instruction) throw new Error('Describe the change.');
    const editSettings = { strength: f.strength.value, keep: $$('input[name=keep]:checked', ev.target).map((c) => c.value) }; // r20_1
    setBusy(S, 'Refining scene…');
    let spec, scene, layers;
    await runSteps([
      ['model_1 expand → r9_3', async () => {
        spec = (await api('/api/expand', { mode: 'refine', instruction, editSettings, layout: S.layout })).spec;
        S.spec = spec; renderSpec();
      }],
      ['tool compose → r21_1', async () => { S.prompt = composeRefinePrompt(instruction, spec); S.promptId = 'r21_1'; renderSpec(); }],
      ['model_3 modify → r11_2', async () => {
        scene = (await api('/api/modify', { prompt: S.prompt, settings: editSettings, layout: S.layout, scene: S.scene })).svg;
      }],
      ['model_5 extract → r12_2', async () => { layers = (await api('/api/layers', { scene, layout: S.layout })).layers; }],
      ['tool compose → r13_2', async () => { commitScene(scene, layers); }],
    ]);
    toast('Scene refined.');
  } catch (e) {
    toast(e.message, true);
  } finally {
    setBusy(S, null);
    renderLayers();
  }
}

function commitScene(scene, layers) {
  S.scene = scene;
  S.sceneVersion++;
  S.layers = layers;
  S.composite = composeComposite({ layers, cutouts: P.cutouts, layout: S.layout });
  S.compositeVersion++;
  S.region = null;
  renderRegion();
  S.view = 'composite';
}

// ================================================================ P5 — region edit
function renderRegion() {
  const r = S.region;
  $('#region-readout').textContent = r ? `Region r22_1: x ${Math.round(r.x)}, y ${Math.round(r.y)}, ${Math.round(r.w)}×${Math.round(r.h)} px` : 'No region selected.';
}

async function repaintRegion(ev) {
  ev.preventDefault();
  const f = ev.target.elements;
  try {
    if (!S.scene) throw new Error('Generate a scene first.');
    if (!S.region) { S.view = 'scene'; renderStage(); throw new Error('Drag a rectangle on the Scene view first.'); }
    const instruction = f.instruction.value.trim(); // r23_1
    if (!instruction) throw new Error('Describe what to paint in the region.');
    setBusy(S, 'Repainting region…');
    let scene, layers;
    await runSteps([
      ['model_4 modify → r11_3', async () => {
        scene = (await api('/api/inpaint', { scene: S.scene, region: S.region, instruction, layout: S.layout })).svg;
      }],
      ['model_5 extract → r12_3', async () => { layers = (await api('/api/layers', { scene, layout: S.layout })).layers; }],
      ['tool compose → r13_3', async () => { commitScene(scene, layers); }],
    ]);
    toast('Region repainted.');
  } catch (e) {
    toast(e.message, true);
  } finally {
    setBusy(S, null);
    renderLayers();
  }
}

// ================================================================ P6 — arrange products
function arrangeProducts(raw) {
  S.layoutRaw = raw;                                                   // human modify → r7_2
  setPipeline(['human modify → r7_2', 'tool modify → r7_3', 'tool compose → r13_4']);
  markStep(0, 'done');
  S.layout = modifyLayout(raw, { grid: 8, sizes: sizes() });           // tool_1 modify → r7_3
  S.layoutVersion++;
  markStep(1, 'done');
  S.composite = composeComposite({ layers: S.layers, cutouts: P.cutouts, layout: S.layout }); // tool_1 compose → r13_4
  S.compositeVersion++;
  markStep(2, 'done');
  renderStage();
}

// ================================================================ P3 — edit an uploaded scene
async function loadEditScene(file) {
  try {
    let scene;
    if (file.type === 'image/svg+xml' || file.name.endsWith('.svg')) {
      const text = await readText(file);
      const vb = text.match(/viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/);
      const dims = vb ? { width: +vb[1], height: +vb[2] } : { width: 1024, height: 1024 };
      scene = { kind: 'svg', src: text, dims };
    } else {
      const dataUrl = await readFile(file);
      const img = await loadImage(dataUrl);
      // downscale for the model
      const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      scene = { kind: 'raster', src: c.toDataURL('image/jpeg', 0.9), dims: { width: c.width, height: c.height } };
    }
    // the closest canvas preset to the uploaded image becomes the aspect setting
    const ratio = scene.dims.width / scene.dims.height;
    const best = Object.entries({ '1:1': 1, '4:5': 0.8, '16:9': 16 / 9, '9:16': 9 / 16 }).sort((a, b) => Math.abs(a[1] - ratio) - Math.abs(b[1] - ratio))[0][0];
    $('#edit-form').aspect.value = best;
    scene.canvas = canvasForAspect(best);
    E.scene = scene;            // r15_1
    E.sceneVersion = 1;
    E.edited = null;
    E.composite = null;
    E.layers = [];
    E.layout = E.layout ? refitLayout(E.layout, scene.canvas, sizes()) : defaultLayout(scene.canvas, sizes());
    E.view = 'layout';
    renderStage();
    renderLayers();
  } catch (e) {
    toast(e.message, true);
  }
}

function renderEditStage() {
  const done = !!E.composite;
  renderViewSwitch([
    ['layout', 'Layout on r15_1'],
    ['edited', 'Edited scene r15_2', !E.edited],
    ['result', 'Result r18_1', !done],
  ], E.view, (v) => { E.view = v; renderStage(); });
  if (!E.scene) {
    $('#stage').className = 'stage';
    $('#stage').style.aspectRatio = '';
    $('#stage').innerHTML = '<div class="empty-stage">Upload a scene image to edit, then place your products on it.</div>';
    $('#stage')._opts = null;
    $('#stage-meta').textContent = '';
    return;
  }
  const canvas = E.layout.canvas;
  const busy = E.busy || null;
  if (E.view === 'layout') {
    const bgUrl = E.scene.kind === 'svg' ? svgUrl('edit-src', E.scene.src) : E.scene.src;
    drawStage({
      canvas, layout: E.layout, boxes: 'edit', ghosts: true, busy, bgUrl,
      onLayout: (raw) => { E.layout = modifyLayout(raw, { grid: 1, sizes: sizes() }); renderStage(); },
    });
    $('#stage-meta').textContent = `r15_1 scene · r7_2 layout · ${canvas.width}×${canvas.height} (image is stretched to the canvas)`;
  } else if (E.view === 'edited') {
    drawStage({ canvas, layout: E.layout, boxes: 'static', busy, bgUrl: svgUrl('edit-edited', E.edited) });
    $('#stage-meta').textContent = 'r15_2 edited scene';
  } else {
    drawStage({ canvas, layout: null, boxes: 'none', busy, bgUrl: svgUrl('edit-result', E.composite) });
    $('#stage-meta').textContent = 'r18_1 composite';
  }
}

async function editScene(ev) {
  ev.preventDefault();
  try {
    if (!E.scene) throw new Error('Upload a scene to edit first.');
    if (!P.cutouts.length) throw new Error('Add at least one product photo first.');
    const brief = readBrief($('#edit-form')); // r4_2 r5_2 r6_2
    if (!brief.subject) throw new Error('Write a subject brief.');
    const canvas = canvasForAspect(brief.settings.aspect);
    if (E.layout.canvas.width !== canvas.width || E.layout.canvas.height !== canvas.height) E.layout = refitLayout(E.layout, canvas, sizes());
    setBusy(E, 'Editing scene…');
    let spec, edited, layers;
    await runSteps([
      ['model_1 expand → r9_2', async () => {
        spec = (await api('/api/expand', { mode: 'edit', subject: brief.subject, style: brief.style, settings: brief.settings, layout: E.layout })).spec;
        E.spec = spec; renderSpec();
      }],
      ['tool compose → r16_1', async () => { E.prompt = composeEditPrompt(brief.subject, brief.style, spec); renderSpec(); }],
      ['model_3 modify → r15_2', async () => {
        edited = (await api('/api/modify', { prompt: E.prompt, settings: brief.settings, layout: E.layout, scene: E.scene.src })).svg;
        E.edited = edited; E.sceneVersion = 2;
      }],
      ['model_5 extract → r17_1', async () => { layers = (await api('/api/layers', { scene: edited, layout: E.layout })).layers; }],
      ['tool compose → r18_1', async () => {
        E.layers = layers;
        E.composite = composeComposite({ layers, cutouts: P.cutouts, layout: E.layout });
        E.view = 'result';
      }],
    ]);
    toast('Scene edited.');
  } catch (e) {
    toast(e.message, true);
  } finally {
    setBusy(E, null);
    renderLayers();
  }
}

// ================================================================ spec + layers panels
function renderSpec() {
  const st = mode === 'edit' ? E : S;
  $('#spec-view').textContent = st.spec ? `${mode === 'edit' ? 'r9_2' : S.promptId === 'r21_1' ? 'r9_3' : 'r9_1'}\n${JSON.stringify(st.spec, null, 2)}` : '—';
  $('#prompt-view').textContent = st.prompt ? `${mode === 'edit' ? 'r16_1' : S.promptId}\n${st.prompt}` : '—';
}

function renderLayers() {
  const st = mode === 'edit' ? E : S;
  $('#layers-id').textContent = mode === 'edit' ? 'r17_1*' : S.sceneVersion ? `r12_${S.sceneVersion}*` : 'r12*';
  if (!st.layers.length) {
    $('#layer-list').innerHTML = '<p class="muted">Layers appear after a scene is generated.</p>';
    return;
  }
  const canvas = st.layout.canvas;
  const thumb = (l, i) => svgUrl(`layer-${mode}-${i}`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvas.width} ${canvas.height}">${l.defs}${l.body}</svg>`);
  const back = st.layers.filter((l) => l.depth !== 'foreground');
  const front = st.layers.filter((l) => l.depth === 'foreground');
  const item = (l) => {
    const i = st.layers.indexOf(l);
    return `<div class="layer"><div class="lthumb"><img src="${thumb(l, i)}" alt="" style="width:100%;height:100%;object-fit:contain" /></div><div><b>${esc(l.name)}</b><br><span class="depth ${l.depth}">${l.depth}</span> <span class="muted">${l.elements.length} el.</span></div></div>`;
  };
  // top of the list = front-most
  $('#layer-list').innerHTML = [...front].reverse().map(item).join('') +
    `<div class="layer products"><div class="lthumb">▣</div><div><b>products</b><br><span class="muted">${P.cutouts.length} cutouts (r2_1)</span></div></div>` +
    [...back].reverse().map(item).join('');
}

// ================================================================ P7 — gallery
async function loadGallery() {
  try {
    G.designs = (await api('/api/designs')).designs; // r14*
  } catch (e) {
    toast(`Gallery: ${e.message}`, true);
  }
  $('#gallery-count').textContent = G.designs.length;
  renderGallery();
}

function renderGallery() {
  const grid = $('#gallery-grid');
  if (!G.designs.length) {
    grid.innerHTML = '<p class="muted">No saved designs yet. Every scene generated in Compose is saved here.</p>';
  } else {
    grid.innerHTML = G.designs.map((d) => `<div class="card ${G.selected && G.selected.id === d.id ? 'selected' : ''}" data-id="${d.id}">
      <div class="cthumb"><img src="${svgUrl(`card-${d.id}`, d.composite)}" alt="" style="max-width:100%;max-height:100%" /></div>
      <div class="cmeta"><b>${esc(d.title)}</b><span class="muted">${new Date(d.createdAt).toLocaleString()}</span></div></div>`).join('');
  }
  const detail = $('#gallery-detail');
  $('#gallery-view').classList.toggle('has-detail', !!G.selected);
  detail.hidden = !G.selected;
  if (!G.selected) return;
  const { scene, layout } = G.extracted;
  detail.innerHTML = `<h2 style="margin-top:0;font-size:15px">${esc(G.selected.title)} <small class="muted" style="font:11px ui-monospace,monospace">r24_1</small></h2>
    <div class="pair">
      <figure><img src="${svgUrl('g-scene', scene)}" alt="" style="width:100%" /><figcaption>Scene r25_1</figcaption></figure>
      <figure><img src="${svgUrl('g-guide', G.guide)}" alt="" style="width:100%" /><figcaption>Layout guide r27_1</figcaption></figure>
    </div>
    <p class="muted small" style="margin:10px 0 0">Layout r26_1 · canvas ${layout.canvas.width}×${layout.canvas.height}</p>
    <table><tr><th>#</th><th>x</th><th>y</th><th>w</th><th>h</th></tr>${layout.boxes.map((b, i) => `<tr><td>${i + 1}</td><td>${Math.round(b.x)}</td><td>${Math.round(b.y)}</td><td>${Math.round(b.w)}</td><td>${Math.round(b.h)}</td></tr>`).join('')}</table>
    <div class="row"><a href="${svgUrl('g-guide-dl', G.guide)}" download="${G.selected.id}-layout-guide.svg"><button type="button">Download layout guide (SVG)</button></a>
    <a href="${svgUrl('g-comp-dl', G.selected.composite)}" download="${G.selected.id}.svg"><button type="button">Download composite (SVG)</button></a></div>`;
}

function selectDesign(id) {
  G.selected = G.designs.find((d) => d.id === id) || null; // human select → r24_1
  if (G.selected) {
    G.extracted = extractRecord(G.selected);                                    // tool_1 extract → r25_1 + r26_1
    G.guide = composeLayoutGuide(G.extracted.scene, G.extracted.layout);        // tool_1 compose → r27_1
  }
  renderGallery();
}

// ================================================================ mode switching + wiring
function setMode(m) {
  mode = m;
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.mode === m));
  $('main').classList.toggle('gallery-mode', m === 'gallery');
  $('#gallery-view').hidden = m !== 'gallery';
  $$('.mode-compose').forEach((el) => (el.hidden = m !== 'compose'));
  $$('.mode-edit').forEach((el) => (el.hidden = m !== 'edit'));
  setPipeline([]);
  if (m === 'gallery') loadGallery();
  else { renderStage(); renderSpec(); renderLayers(); }
}

function wireDrop(label, input, onFiles) {
  input.addEventListener('change', () => { onFiles([...input.files]); input.value = ''; });
  label.addEventListener('dragover', (e) => { e.preventDefault(); label.classList.add('over'); });
  label.addEventListener('dragleave', () => label.classList.remove('over'));
  label.addEventListener('drop', (e) => { e.preventDefault(); label.classList.remove('over'); onFiles([...e.dataTransfer.files]); });
}

function init() {
  $$('.tab').forEach((t) => t.addEventListener('click', () => setMode(t.dataset.mode)));
  wireDrop($('#photo-drop'), $('#photo-input'), (files) => extractProducts(files).catch((e) => toast(e.message, true)));
  wireDrop($('#scene-drop'), $('#scene-input'), (files) => files[0] && loadEditScene(files[0]));
  $('#product-list').addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-act]');
    if (!btn) return;
    const i = Number(btn.closest('.product').dataset.i);
    if (btn.dataset.act === 'regen') vectorize(i);
    else removeProduct(i);
  });
  $('#brief-form').addEventListener('submit', generateScene);
  $('#brief-form').aspect.addEventListener('change', (e) => {
    if (S.layout && !S.scene) { S.layout = refitLayout(S.layout, canvasForAspect(e.target.value), sizes()); updatePlacements(); renderStage(); }
  });
  $('#edit-form').aspect.addEventListener('change', (e) => {
    if (E.layout) { E.layout = refitLayout(E.layout, canvasForAspect(e.target.value), sizes()); renderStage(); }
  });
  $('#edit-form').addEventListener('submit', editScene);
  $('#refine-form').addEventListener('submit', refineScene);
  $('#region-form').addEventListener('submit', repaintRegion);
  $('#gallery-grid').addEventListener('click', (ev) => {
    const card = ev.target.closest('.card');
    if (card) selectDesign(card.dataset.id);
  });
  installStageInteractions();
  renderProducts();
  setMode('compose');
  loadGallery();
}

init();
