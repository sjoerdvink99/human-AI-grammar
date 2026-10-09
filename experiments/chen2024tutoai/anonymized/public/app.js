// Figure Narrator front end. Names follow the design: r1 figure, r2 narration, r3 entities, r4 suggestedEffects,
// r5 segments, r6 regionCrops, r7 regions, r8 links, r9 sceneGraph, r10 entityEffects, r11 sceneFramings, r12 presentation.
import { EFFECTS, FRAMINGS, drawScene } from '/shared/effects.mjs';
import { ENTITY_KINDS } from '/shared/validate.mjs';
import { match, compose, orderedScenes, reorderScenes, translate } from '/shared/tools.mjs';

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const STORE = 'figure-narrator-v1';

const blank = () => ({
  figure: null,            // r1 {dataUrl,name,width,height,figureId}
  narration: '',           // r2
  entities: null,          // r3 (current version)
  entitiesOriginal: null,  // r3_1 kept for reset
  suggestedEffects: null,  // r4
  segments: null,          // r5
  regionCrops: null,       // r6
  regions: null,           // r7
  links: null,             // r8
  sceneGraph: null,        // r9
  entityEffects: null,     // r10 (exists once the human selects)
  sceneFramings: null,     // r11 (exists once the human selects)
  presentation: null,      // r12 (HTML)
  versions: { r3: 1, r5: 1, r7: 1, r8: 1, r9: 1 },
  status: {},              // step -> {state:'loading'|'done'|'error', error}
  activeSegment: null,
  open: 'input',
});
let state = load();
let img = null; // HTMLImageElement for r1

function load() {
  try { const s = JSON.parse(localStorage.getItem(STORE)); if (s) { s.status = Object.fromEntries(Object.entries(s.status || {}).map(([k, v]) => [k, v.state === 'loading' ? { state: 'error', error: 'interrupted' } : v])); return { ...blank(), ...s }; } } catch {}
  return blank();
}
function save() { try { localStorage.setItem(STORE, JSON.stringify({ ...state, presentation: null })); } catch { /* quota: best effort */ } }
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2500); }

async function api(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: r.statusText }));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
function loadImage(src) { return new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; }); }

// ---------------------------------------------------------------- pipeline (processes 1–3)
async function step(name, fn) {
  state.status[name] = { state: 'loading' }; render();
  try { const r = await fn(); state.status[name] = { state: 'done' }; return r; }
  catch (e) { state.status[name] = { state: 'error', error: e.message }; throw e; }
  finally { save(); render(); }
}

async function ensureUploaded() {
  if (!state.figure) throw new Error('upload a figure first');
  if (!state.figure.figureId) state.figure.figureId = (await api('/api/figure', { dataUrl: state.figure.dataUrl })).figureId;
  return state.figure.figureId;
}

/** Process 1: [model_1 extract]~ → r3, then [model_2 select] → r4 */
async function process1() {
  const figureId = await ensureUploaded();
  const { entities } = await step('p1_extract', () => api('/api/extract-entities', { figureId, narration: state.narration }));
  state.entities = entities; state.entitiesOriginal = structuredClone(entities); state.versions.r3 = 1;
  state.entityEffects = null;
  const { choices } = await step('p1_select', () => api('/api/select-effects', { figureId, narration: state.narration, entities }));
  state.suggestedEffects = choices;
}

/** Process 2: [model_1 extract]~ → r5, then [model_3 extract] → r6 + r7 */
async function process2() {
  const figureId = await ensureUploaded();
  const { segments } = await step('p2_extract', () => api('/api/extract-segments', { figureId, narration: state.narration }));
  state.segments = segments; state.versions.r5 = 1; state.sceneFramings = null;
  const { regions } = await step('p2_ground', () => api('/api/ground-segments', { figureId, narration: state.narration, segments, width: state.figure.width, height: state.figure.height }));
  state.regions = regions; state.versions.r7 = 1;
  state.regionCrops = regions.map((r) => ({ segmentId: r.segmentId, dataUrl: r.box ? cropRegion(r.box) : null }));
}

/** Process 3: [tool_1 match] → r8, then [tool_2 compose] → r9_1 */
async function process3() {
  await step('p3_match', async () => { state.links = match(state.entities, state.segments); state.versions.r8 = 1; });
  await step('p3_compose', async () => { state.sceneGraph = compose(state.entities, state.segments, state.links); state.versions.r9 = 1; });
}

async function analyze() {
  if (!state.figure || !state.narration.trim()) return toast('Add a figure and a narration first');
  state.presentation = null;
  try {
    await Promise.all([process1(), process2()]); // both start from r1 + r2
    await process3();                            // continues from r3 and r5
    state.open = 'entities'; save(); render();
  } catch (e) { toast('Analysis stopped: ' + e.message); }
}
async function regenerate(which) {
  try {
    if (which === 'p1') await process1(); else await process2();
    if (state.entities && state.segments) await process3();
  } catch (e) { toast(e.message); }
}

function cropRegion(box) { // r6: visual selection cut from r1
  const c = document.createElement('canvas');
  const sw = box.w * img.naturalWidth, sh = box.h * img.naturalHeight;
  const k = Math.min(1, 220 / Math.max(sw, sh));
  c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
  c.getContext('2d').drawImage(img, box.x * img.naturalWidth, box.y * img.naturalHeight, sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

// ---------------------------------------------------------------- derived helpers
const effectFor = (entityId) => state.entityEffects?.[entityId] ?? state.suggestedEffects?.find((c) => c.entityId === entityId)?.effect ?? 'highlight';
const framingFor = (segmentId) => state.sceneFramings?.[segmentId] ?? 'full';
const regionFor = (segmentId) => state.regions?.find((r) => r.segmentId === segmentId)?.box ?? null;
function boxForEntity(entityId) {
  const l = state.links?.find((l) => l.entityId === entityId && regionFor(l.segmentId));
  return l ? regionFor(l.segmentId) : { x: 0.35, y: 0.35, w: 0.3, h: 0.3 };
}
function thumb(scene, w = 120) {
  const c = document.createElement('canvas');
  c.width = w; c.height = Math.round(w * (img.naturalHeight / img.naturalWidth)) || Math.round(w * 0.66);
  drawScene(c.getContext('2d'), img, scene, scene, 0.9, 0.3);
  return c;
}
const fmtVer = (k) => `<span class="ver">${k}_${state.versions[k]}</span>`;
const touched = (k) => { if (state.versions[k] < 2) state.versions[k] = 2; };

// ---------------------------------------------------------------- figure canvas (r1 + r7 view/editing)
const fig = $('#figure');
let drag = null;
function drawFigure() {
  $('#figureEmpty').style.display = img ? 'none' : 'flex';
  const ctx = fig.getContext('2d');
  if (!img) { ctx.clearRect(0, 0, fig.width, fig.height); return; }
  fig.width = 1000; fig.height = Math.round(1000 * img.naturalHeight / img.naturalWidth);
  ctx.drawImage(img, 0, 0, fig.width, fig.height);
  const editing = state.open === 'regions';
  fig.classList.toggle('editing', editing);
  for (const r of state.regions || []) {
    if (!r.box) continue;
    const active = r.segmentId === state.activeSegment;
    if (!active && !editing) continue;
    const { x, y, w, h } = r.box;
    ctx.lineWidth = active ? 4 : 1.5;
    ctx.strokeStyle = active ? '#e8590c' : 'rgba(232,89,12,.45)';
    ctx.strokeRect(x * fig.width, y * fig.height, w * fig.width, h * fig.height);
    if (active && editing) { ctx.fillStyle = '#e8590c'; ctx.fillRect((x + w) * fig.width - 7, (y + h) * fig.height - 7, 14, 14); }
    ctx.fillStyle = active ? '#e8590c' : 'rgba(232,89,12,.6)'; ctx.font = '600 16px system-ui';
    ctx.fillText(r.segmentId, x * fig.width + 4, y * fig.height + 18);
  }
  $('#stageHint').textContent = editing
    ? (state.activeSegment ? `Editing region of ${state.activeSegment}: drag inside to move, drag the corner to resize, drag outside to draw a new box.` : 'Pick a segment on the right to edit its region.')
    : state.activeSegment ? `Showing region of ${state.activeSegment}` : '';
}
function figPoint(e) { const r = fig.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; }
fig.addEventListener('pointerdown', (e) => {
  if (state.open !== 'regions' || !state.activeSegment || !state.regions) return;
  const p = figPoint(e);
  const reg = state.regions.find((r) => r.segmentId === state.activeSegment);
  if (!reg) return;
  const b = reg.box;
  const near = (a, c) => Math.abs(a - c) < 0.02;
  if (b && near(p.x, b.x + b.w) && near(p.y, b.y + b.h)) drag = { mode: 'resize', reg };
  else if (b && p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h) drag = { mode: 'move', reg, dx: p.x - b.x, dy: p.y - b.y };
  else { drag = { mode: 'draw', reg, ox: p.x, oy: p.y }; reg.box = { x: p.x, y: p.y, w: 0.01, h: 0.01 }; }
  fig.setPointerCapture(e.pointerId);
});
fig.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const p = figPoint(e), clamp = (v) => Math.max(0, Math.min(1, v));
  const b = drag.reg.box;
  if (drag.mode === 'move') { b.x = clamp(Math.min(p.x - drag.dx, 1 - b.w)); b.y = clamp(Math.min(p.y - drag.dy, 1 - b.h)); }
  else if (drag.mode === 'resize') { b.w = Math.max(0.01, clamp(p.x) - b.x); b.h = Math.max(0.01, clamp(p.y) - b.y); }
  else { b.x = Math.min(drag.ox, clamp(p.x)); b.y = Math.min(drag.oy, clamp(p.y)); b.w = Math.max(0.01, Math.abs(clamp(p.x) - drag.ox)); b.h = Math.max(0.01, Math.abs(clamp(p.y) - drag.oy)); }
  drawFigure();
});
fig.addEventListener('pointerup', () => { if (!drag) return; drag = null; touched('r7'); save(); render(); }); // [human modify] r7_1 → r7_2

// ---------------------------------------------------------------- panels
function panel(id, step, title, tags, html, enabled = true) {
  return `<details class="panel" data-id="${id}" ${state.open === id ? 'open' : ''} ${enabled ? '' : 'style="opacity:.55"'}>
    <summary><span class="step">${step}</span>${title}<span class="tag">${tags}</span></summary><div class="body">${enabled ? html : '<span class="muted">Available after analysis.</span>'}</div></details>`;
}
function statusRow(key, label) {
  const s = state.status[key] || {};
  return `<span class="dot ${s.state || ''}"></span><span>${label}${s.error ? `<div class="err">${esc(s.error)}</div>` : ''}</span><span class="muted">${s.state === 'loading' ? 'working…' : s.state || ''}</span>`;
}

function renderInput() {
  const busy = Object.values(state.status).some((s) => s.state === 'loading');
  return panel('input', 0, 'Figure & narration', 'r1 · r2', `
    <div class="row"><input type="file" id="file" accept="image/png,image/jpeg,image/webp,image/gif">${state.figure ? `<span class="muted">${esc(state.figure.name)} (${state.figure.width}×${state.figure.height})</span>` : ''}</div>
    <p><textarea id="narration" rows="6" placeholder="Narration explaining the figure, e.g. “Sales rose steadily from 2015 to 2019, peaking at 4.2 million…”">${esc(state.narration)}</textarea></p>
    <div class="row"><button id="analyze" ${busy ? 'disabled' : ''}>Analyze</button><span class="muted">Runs processes 1 and 2 in parallel, then 3.</span></div>
    <div class="status">
      ${statusRow('p1_extract', 'P1 · model_1 extract~ → elements (r3)')}
      ${statusRow('p1_select', 'P1 · model_2 select → suggested effects (r4)')}
      ${statusRow('p2_extract', 'P2 · model_1 extract~ → narration segments (r5)')}
      ${statusRow('p2_ground', 'P2 · model_3 extract → region crops + boxes (r6, r7)')}
      ${statusRow('p3_match', 'P3 · tool_1 match → links (r8)')}
      ${statusRow('p3_compose', 'P3 · tool_2 compose → scene graph (r9)')}
    </div>
    ${state.entities || state.segments ? `<div class="row" style="margin-top:10px"><button class="ghost small" data-regen="p1" ${busy ? 'disabled' : ''}>Regenerate elements</button><button class="ghost small" data-regen="p2" ${busy ? 'disabled' : ''}>Regenerate segments</button></div>` : ''}`);
}

function renderEntities() {
  const rows = (state.entities || []).map((e, i) => `<tr data-i="${i}">
    <td><input data-f="name" value="${esc(e.name)}"></td>
    <td><select data-f="kind">${ENTITY_KINDS.map((k) => `<option ${k === e.kind ? 'selected' : ''}>${k}</option>`).join('')}</select></td>
    <td><input data-f="value" value="${esc(e.value)}"></td>
    <td><input data-f="aliases" value="${esc(e.aliases.join(', '))}" title="comma separated"></td>
    <td><input data-f="description" value="${esc(e.description)}"></td>
    <td><button class="ghost small" data-del-entity="${i}">×</button></td></tr>`).join('');
  return panel('entities', 'A', `Figure elements ${fmtVer('r3')}`, 'human modify', `
    <p class="muted">Elements model_1 found in the figure. Fix names, add aliases the narration uses, delete noise.</p>
    <table><tr><th>name</th><th>kind</th><th>value</th><th>aliases</th><th>description</th><th></th></tr>${rows}</table>
    <div class="row" style="margin-top:8px"><button class="ghost small" id="addEntity">+ element</button><button class="ghost small" id="resetEntities">Reset to model output (r3_1)</button></div>`, !!state.entities);
}

function renderEffects() {
  return panel('effects', 'B', `Emphasis per element ${state.entityEffects ? '<span class="ver">r10_1</span>' : ''}`, 'r4 suggestions · human select', `
    <p class="muted">★ = model_2's suggestion (r4). Click a preview to choose the effect used when the element is mentioned.</p>
    <div id="effectGalleries"></div>`, !!state.entities && !!state.suggestedEffects);
}
function fillEffects() {
  const host = $('#effectGalleries'); if (!host || !img) return;
  for (const e of state.entities) {
    const box = boxForEntity(e.id);
    const sug = state.suggestedEffects?.find((c) => c.entityId === e.id);
    const chosen = state.entityEffects?.[e.id];
    const wrap = document.createElement('div');
    wrap.innerHTML = `<b>${esc(e.name)}</b> <span class="muted">${esc(sug?.reason || '')}</span>`;
    const g = document.createElement('div'); g.className = 'gallery';
    for (const fx of EFFECTS) {
      const t = document.createElement('div');
      t.className = 'thumb' + ((chosen ?? sug?.effect) === fx.id ? ' chosen' : '');
      t.title = fx.hint;
      t.append(thumb({ box, framing: 'focus', effect: fx.id }, 84));
      t.insertAdjacentHTML('beforeend', `${fx.name}${sug?.effect === fx.id ? '<span class="star">★</span>' : ''}`);
      t.onclick = () => { state.entityEffects = { ...(state.entityEffects || {}), [e.id]: fx.id }; save(); render(); }; // [human select] → r10
      g.append(t);
    }
    wrap.append(g); host.append(wrap);
  }
}

function renderSegments() {
  const ents = state.entities || [];
  const segs = (state.segments || []).map((s, i) => {
    const links = (state.links || []).filter((l) => l.segmentId === s.id);
    return `<div class="seg ${state.activeSegment === s.id ? 'active' : ''}" data-seg="${s.id}">
      <div class="row"><b>${s.id}</b><button class="ghost small" data-del-seg="${i}">delete</button></div>
      <textarea data-seg-text="${i}" rows="2">${esc(s.text)}</textarea>
      <div class="chips">${links.map((l) => `<span class="chip" title="phrase: ${esc(l.phrase)} · score ${l.score}">${esc(ents.find((e) => e.id === l.entityId)?.name || l.entityId)} ← “${esc(l.phrase)}”<button data-del-link="${l.id}">×</button></span>`).join('') || '<span class="muted">no links</span>'}
        <select data-add-link="${s.id}"><option value="">+ link element…</option>${ents.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></div>
    </div>`;
  }).join('');
  return panel('segments', 'C', `Narration segments ${fmtVer('r5')} & links ${fmtVer('r8')}`, 'human modify', `
    <p class="muted">Each segment becomes one scene. Links (from tool_1 match) tie a segment to the figure elements it mentions.</p>
    ${segs}<button class="ghost small" id="addSeg">+ segment</button>`, !!state.segments && !!state.links);
}

function renderFramings() {
  return panel('framings', 'D', `Scene framing ${state.sceneFramings ? '<span class="ver">r11_1</span>' : ''}`, 'human select', `
    <p class="muted">Choose how the camera frames each scene's region.</p><div id="framingGalleries"></div>`, !!state.segments && !!state.regions);
}
function fillFramings() {
  const host = $('#framingGalleries'); if (!host || !img) return;
  for (const s of state.segments) {
    const box = regionFor(s.id);
    const wrap = document.createElement('div');
    wrap.innerHTML = `<b>${s.id}</b> <span class="muted">${esc(s.text.slice(0, 90))}${s.text.length > 90 ? '…' : ''}</span>`;
    const g = document.createElement('div'); g.className = 'gallery';
    for (const f of FRAMINGS) {
      const t = document.createElement('div');
      t.className = 'thumb' + (framingFor(s.id) === f.id ? ' chosen' : '');
      t.title = f.hint;
      t.append(thumb({ box, framing: f.id, effect: 'highlight' }, 110));
      t.insertAdjacentHTML('beforeend', f.name);
      t.onclick = () => { state.sceneFramings = { ...(state.sceneFramings || {}), [s.id]: f.id }; save(); render(); }; // [human select] → r11
      g.append(t);
    }
    wrap.append(g); host.append(wrap);
  }
}

function renderRegions() {
  const rows = (state.segments || []).map((s) => {
    const crop = state.regionCrops?.find((c) => c.segmentId === s.id)?.dataUrl;
    const has = !!regionFor(s.id);
    return `<div class="seg ${state.activeSegment === s.id ? 'active' : ''}" data-seg="${s.id}">
      <div class="row"><b>${s.id}</b><span class="muted" style="flex:1">${esc(s.text.slice(0, 70))}${s.text.length > 70 ? '…' : ''}</span>
      ${crop ? `<img class="crop" src="${crop}" title="model_3's original crop (r6)">` : '<span class="muted">no crop</span>'}
      ${has ? `<button class="ghost small" data-clear-region="${s.id}">clear</button>` : '<span class="err">no region</span>'}</div></div>`;
  }).join('');
  return panel('regions', 'E', `Regions ${fmtVer('r7')}`, 'r6 crops · human modify', `
    <p class="muted">Click a segment, then adjust its box directly on the figure. Thumbnails show model_3's original crop (r6).</p>${rows}`, !!state.regions);
}

function renderGraph() {
  const g = state.sceneGraph;
  const composed = state.versions.r9 >= 2;
  let body = `<p class="muted">tool_2 compose rebuilds the scene graph from elements, segments, links, your effect and framing choices, and regions.
    ${composed ? '' : 'The current graph is the draft from process 3 (r9_1).'}</p>
    <div class="row"><button id="compose">${composed ? 'Recompose (discards graph edits)' : 'Compose scenes'}</button></div>`;
  if (g) {
    const scenes = orderedScenes(g);
    body += `<div style="margin-top:10px">${scenes.map((s, i) => {
      const ph = g.edges.filter((e) => e.type === 'mentions' && e.from === s.id).map((e) => `${esc(g.nodes.find((n) => n.id === e.to)?.name)} (“${esc(e.phrase)}”)`).join(', ');
      return `<div class="scene" data-scene="${s.id}">
        <span class="muted">${i + 1}</span>
        <div><div class="txt">${esc(s.text)}</div><div class="ph">${ph || 'no linked elements'}${s.box ? '' : ' · no region'}</div></div>
        <input type="number" step="0.1" min="0.5" data-sf="duration" value="${s.duration}" title="seconds">
        <select data-sf="effect">${EFFECTS.map((e) => `<option value="${e.id}" ${e.id === s.effect ? 'selected' : ''}>${e.name}</option>`).join('')}</select>
        <select data-sf="framing">${FRAMINGS.map((f) => `<option value="${f.id}" ${f.id === s.framing ? 'selected' : ''}>${f.name}</option>`).join('')}</select>
        <span><button class="ghost small" data-mv="-1">↑</button><button class="ghost small" data-mv="1">↓</button><button class="ghost small" data-rm>×</button></span>
      </div>`;
    }).join('')}</div>${graphSvg(g)}`;
  }
  return panel('graph', 'F', `Scene graph ${g ? fmtVer('r9') : ''}`, 'tool_2 compose · human modify', body, !!g);
}
function graphSvg(g) { // node-link view of r9: scenes left→right, entities below
  const scenes = orderedScenes(g), ents = g.nodes.filter((n) => n.type === 'entity' && n.linked);
  const W = 640, sx = (i, n) => 40 + (i * (W - 80)) / Math.max(1, n - 1);
  const pos = new Map();
  scenes.forEach((s, i) => pos.set(s.id, [sx(i, scenes.length), 40]));
  ents.forEach((e, i) => pos.set(e.id, [sx(i, ents.length), 170]));
  const lines = g.edges.map((e) => { const a = pos.get(e.from), b = pos.get(e.to); if (!a || !b) return '';
    return `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${e.type === 'next' ? '#1f2328' : '#ffa94d'}" stroke-width="${e.type === 'next' ? 2 : 1.2}" ${e.type === 'next' ? 'marker-end="url(#ar)"' : ''}/>`; }).join('');
  const nodes = [...scenes.map((s, i) => { const [x, y] = pos.get(s.id); return `<g><title>${esc(s.text)}</title><circle cx="${x}" cy="${y}" r="13" fill="#e8590c"/><text x="${x}" y="${y + 4}" text-anchor="middle" fill="#fff" font-size="11">${i + 1}</text></g>`; }),
    ...ents.map((e) => { const [x, y] = pos.get(e.id); return `<g><rect x="${x - 6}" y="${y - 6}" width="12" height="12" fill="#1f2328"/><text x="${x}" y="${y + 20}" text-anchor="middle" font-size="10">${esc(e.name.slice(0, 16))}</text></g>`; })].join('');
  return `<svg id="graphSvg" viewBox="0 0 ${W} 200"><defs><marker id="ar" viewBox="0 0 10 10" refX="22" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0L10,5L0,10z"/></marker></defs>${lines}${nodes}</svg>`;
}

function renderExport() {
  return panel('export', 'G', 'Narrated presentation', 'tool_3 translate → r12', `
    <div class="row"><input id="title" placeholder="Title" value="${esc(state.title || '')}"><button id="translate">Build presentation</button>
    ${state.presentation ? '<button class="ghost" id="download">Download HTML</button>' : ''}</div>
    ${state.presentation ? '<iframe id="player" sandbox="allow-scripts"></iframe>' : '<p class="muted">Builds a self-contained player: the figure with animated emphasis, captions and spoken narration.</p>'}`,
    !!state.sceneGraph);
}

function render() {
  const p = $('#panels');
  p.innerHTML = renderInput() + renderEntities() + renderEffects() + renderSegments() + renderFramings() + renderRegions() + renderGraph() + renderExport();
  fillEffects(); fillFramings();
  if (state.presentation) $('#player').srcdoc = state.presentation;
  drawFigure();
}

// ---------------------------------------------------------------- events (delegated)
const panels = $('#panels');
// Accordion: one panel open at a time, driven by state (summary clicks only, so re-renders cannot race).
panels.addEventListener('click', (e) => {
  const s = e.target.closest('details.panel > summary'); if (!s) return;
  e.preventDefault();
  const id = s.parentElement.dataset.id;
  state.open = state.open === id ? null : id; save(); render();
  s.scrollIntoView?.({ block: 'nearest' });
});

panels.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'file' && t.files[0]) {
    const f = t.files[0];
    const dataUrl = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f); });
    img = await loadImage(dataUrl);
    const keep = state.narration;
    state = { ...blank(), narration: keep, figure: { dataUrl, name: f.name, width: img.naturalWidth, height: img.naturalHeight } };
    save(); return render();
  }
  if (t.id === 'narration') { state.narration = t.value; return save(); }
  if (t.id === 'title') { state.title = t.value; return save(); }
  const tr = t.closest('tr[data-i]');
  if (tr && t.dataset.f) { // [human modify] r3_1 → r3_2
    const ent = state.entities[+tr.dataset.i];
    ent[t.dataset.f] = t.dataset.f === 'aliases' ? t.value.split(',').map((s) => s.trim()).filter(Boolean) : t.value;
    touched('r3'); save(); return render();
  }
  if (t.dataset.segText != null) { // [human modify] r5_1 → r5_2
    state.segments[+t.dataset.segText].text = t.value; touched('r5'); save(); return render();
  }
  if (t.dataset.addLink && t.value) { // [human modify] r8_1 → r8_2
    const seg = state.segments.find((s) => s.id === t.dataset.addLink);
    const ent = state.entities.find((x) => x.id === t.value);
    const phrase = prompt(`Phrase in “${seg.text}” that refers to ${ent.name}:`, ent.name) ?? ent.name;
    const n = Math.max(0, ...state.links.map((l) => +l.id.slice(1) || 0)) + 1;
    state.links.push({ id: `l${n}`, segmentId: seg.id, entityId: ent.id, phrase, score: 1 });
    touched('r8'); save(); return render();
  }
  const sc = t.closest('[data-scene]');
  if (sc && t.dataset.sf) { // [human modify] r9_2 → r9_3
    const node = state.sceneGraph.nodes.find((n) => n.id === sc.dataset.scene);
    node[t.dataset.sf] = t.dataset.sf === 'duration' ? Math.max(0.5, +t.value || 2) : t.value;
    state.versions.r9 = 3; state.presentation = null; save(); return render();
  }
});

panels.addEventListener('click', (e) => {
  const t = e.target.closest('button, .seg'); if (!t) return;
  if (t.id === 'analyze') return analyze();
  if (t.dataset.regen) return regenerate(t.dataset.regen);
  if (t.id === 'addEntity') { const n = Math.max(0, ...state.entities.map((x) => +x.id.slice(1) || 0)) + 1; state.entities.push({ id: `e${n}`, name: 'new element', kind: 'other', description: '', value: '', aliases: [] }); touched('r3'); save(); return render(); }
  if (t.id === 'resetEntities') { state.entities = structuredClone(state.entitiesOriginal); state.versions.r3 = 1; save(); return render(); }
  if (t.dataset.delEntity) { const [gone] = state.entities.splice(+t.dataset.delEntity, 1); if (state.links?.some((l) => l.entityId === gone.id)) { state.links = state.links.filter((l) => l.entityId !== gone.id); touched('r8'); } touched('r3'); save(); return render(); }
  if (t.dataset.delLink) { state.links = state.links.filter((l) => l.id !== t.dataset.delLink); touched('r8'); save(); return render(); }
  if (t.dataset.delSeg) {
    const [s] = state.segments.splice(+t.dataset.delSeg, 1);
    state.links = state.links.filter((l) => l.segmentId !== s.id);
    touched('r5'); touched('r8'); save(); return render();
  }
  if (t.id === 'addSeg') {
    const n = Math.max(0, ...state.segments.map((x) => +x.id.slice(1) || 0)) + 1;
    state.segments.push({ id: `s${n}`, text: 'New segment' });
    state.regions.push({ segmentId: `s${n}`, box: null });
    touched('r5'); save(); return render();
  }
  if (t.dataset.clearRegion) { state.regions.find((r) => r.segmentId === t.dataset.clearRegion).box = null; touched('r7'); save(); return render(); }
  if (t.id === 'compose') return composeScenes();
  const sc = t.closest('[data-scene]');
  if (sc && (t.dataset.mv || t.hasAttribute('data-rm'))) { // [human modify] r9 → r9_3
    const ids = orderedScenes(state.sceneGraph).map((s) => s.id);
    const i = ids.indexOf(sc.dataset.scene);
    if (t.dataset.mv) { const j = i + +t.dataset.mv; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; }
    else ids.splice(i, 1);
    state.sceneGraph = reorderScenes(state.sceneGraph, ids);
    state.versions.r9 = 3; state.presentation = null; save(); return render();
  }
  if (t.id === 'translate') return buildPresentation();
  if (t.id === 'download') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([state.presentation], { type: 'text/html' }));
    a.download = (state.title || 'narrated-figure').replace(/[^\w-]+/g, '-') + '.html'; a.click(); return;
  }
  if (t.classList.contains('seg') && t.dataset.seg && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'SELECT') {
    state.activeSegment = t.dataset.seg; save(); render();
  }
});

/** Process 4 · [tool_2 compose] → r9_2 */
function composeScenes() {
  if (state.versions.r9 === 3 && !confirm('Recomposing replaces your scene-graph edits. Continue?')) return;
  const effects = Object.fromEntries(state.entities.map((e) => [e.id, effectFor(e.id)]));
  const framings = Object.fromEntries(state.segments.map((s) => [s.id, framingFor(s.id)]));
  state.sceneGraph = compose(state.entities, state.segments, state.links, { effects, framings, regions: state.regions });
  state.versions.r9 = 2; state.presentation = null; state.open = 'graph';
  save(); render(); toast('Scene graph composed (r9_2)');
}
/** Process 4 · [tool_3 translate] → r12 */
function buildPresentation() {
  state.presentation = translate({ graph: state.sceneGraph, figure: state.figure, title: state.title || 'Narrated figure' });
  render();
}

$('#reset').onclick = () => { if (confirm('Start a new project? Current work is discarded.')) { state = blank(); img = null; save(); render(); } };

(async () => { if (state.figure) img = await loadImage(state.figure.dataUrl).catch(() => null); render(); })();
