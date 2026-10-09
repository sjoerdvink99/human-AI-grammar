import {
  SPACE, APP_CATALOG, ZONE_TEMPLATES, DEFAULT_CONSTRAINTS, appById, templateById, cellRect, clone, intersects, cellKey,
} from './catalog.js';
import { state, save, resetAll, emptyPipeline, makeWindow, logUse, SAMPLE_LOGS, uid } from './state.js';
import * as T1 from './tool1_spatial.js';
import { startDictation, speechSupported } from './tool2_speech.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const space = $('#space');
const stage = $('#stage');
let scale = 1;
let drag = null; // the active spatial_edit
let flashTimer = null;

// ---------------------------------------------------------------- scenes
function proposalVisible() {
  const p = state.pipeline;
  return state.mode === 'ai' && p.status === 'review' && p.suggested.length > 0;
}
/** The editable proposal. Editing always works on suggested_workspace_2 (created from v1 on first edit). */
function proposalScene(forEdit = false) {
  const p = state.pipeline;
  if (forEdit && p.suggested.length === 1) p.suggested.push(clone(p.suggested[0]));
  if (forEdit) p.version = 1;
  const s = p.suggested[p.version];
  return { zones: s.zones, windows: s.windows, occlusion: state.occlusion };
}
const sceneFor = (name, forEdit) => (name === 'proposal' ? proposalScene(forEdit) : state);

// ---------------------------------------------------------------- api
async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function flash(msg, warn = false) {
  const b = $('#banner');
  b.textContent = msg;
  b.className = `banner ${warn ? '' : 'info'}`;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => b.classList.add('hidden'), 2600);
}

// ---------------------------------------------------------------- left panel
function templateSvg(t) {
  const W = 60, H = 36;
  const s = Math.min(W / t.w, H / t.h);
  const w = t.w * s, h = t.h * s;
  return `<svg width="${W}" height="${H}"><g transform="translate(${(W - w) / 2},${(H - h) / 2})">${t.cells
    .map((c) => `<rect x="${c.rx * w + 1}" y="${c.ry * h + 1}" width="${c.rw * w - 2}" height="${c.rh * h - 2}" rx="2" fill="#6c8cff44" stroke="#9fb3ff"/>`)
    .join('')}</g></svg>`;
}

function renderTemplatePicker(el, key) {
  el.innerHTML = ZONE_TEMPLATES.map((t) =>
    `<button class="chip ${state[key].includes(t.id) ? 'on' : ''}" data-tpl="${t.id}">${templateSvg(t)}${esc(t.name)}</button>`).join('');
  el.onclick = (e) => {
    const b = e.target.closest('[data-tpl]');
    if (!b) return;
    const id = b.dataset.tpl;
    state[key] = state[key].includes(id) ? state[key].filter((x) => x !== id) : [...state[key], id]; // [human select]
    save(); renderLeft();
  };
}

function renderPlaceButtons(el, key, zoneKind) {
  const sel = state[key];
  el.innerHTML = sel.length
    ? sel.map((id) => {
      const on = state.tool?.kind === 'placeZone' && state.tool.templateId === id && state.tool.zoneKind === zoneKind;
      return `<button class="secondary ${on ? 'on' : ''}" data-place="${id}">＋ ${esc(templateById(id).name)}</button>`;
    }).join('')
    : '<span class="hint">Select at least one template above.</span>';
  el.onclick = (e) => {
    const b = e.target.closest('[data-place]');
    if (!b) return;
    const on = state.tool?.templateId === b.dataset.place && state.tool?.zoneKind === zoneKind;
    setTool(on ? null : { kind: 'placeZone', zoneKind, templateId: b.dataset.place });
  };
}

function renderZoneList(el, kind) {
  const zones = state.zones.filter((z) => z.kind === kind);
  el.innerHTML = zones.map((z, i) => {
    const n = state.windows.filter((w) => w.zoneId === z.id).length;
    return `<div class="item"><span>${kind === 'arrangement' ? 'Arrangement' : 'Recommendation'} zone ${i + 1} · ${esc(templateById(z.templateId)?.name)} · ${n} window${n === 1 ? '' : 's'}</span><button data-del="${z.id}" title="Remove zone">✕</button></div>`;
  }).join('');
  el.onclick = (e) => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    T1.removeZone(state, state.zones.find((z) => z.id === b.dataset.del));
    save(); render();
  };
}

function renderLeft() {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.mode === state.mode));
  $('#manualPanel').classList.toggle('hidden', state.mode !== 'manual');
  $('#aiPanel').classList.toggle('hidden', state.mode !== 'ai');
  renderTemplatePicker($('#arrTemplates'), 'selectedArrTemplates');
  renderTemplatePicker($('#recTemplates'), 'selectedRecTemplates');
  renderPlaceButtons($('#arrPlace'), 'selectedArrTemplates', 'arrangement');
  renderPlaceButtons($('#recPlace'), 'selectedRecTemplates', 'recommendation');
  renderZoneList($('#arrZoneList'), 'arrangement');
  renderZoneList($('#recZoneList'), 'recommendation');
  $('#launcher').innerHTML = APP_CATALOG.map((a) => {
    const open = state.windows.some((w) => w.app === a.id);
    return `<button data-app="${a.id}" style="${open ? 'border-color:#3fb6ff' : ''}" title="${open ? 'Close' : 'Open'} ${esc(a.name)}">${a.icon} ${esc(a.name)}</button>`;
  }).join('');
  $('#drawOcclusion').classList.toggle('on', state.tool?.kind === 'drawOcclusion');
  $('#occList').innerHTML = state.occlusion.map((o, i) =>
    `<div class="item"><span>Clear area ${i + 1} · ${Math.round(o.w)}×${Math.round(o.h)} cm</span><button data-del-occ="${o.id}">✕</button></div>`).join('');
  $('#logCount').textContent = state.logs.length;
  $('#logs').innerHTML = `<table><tr><th>App</th><th>Launches</th><th>Min</th><th>Where</th></tr>${state.logs
    .map((l) => `<tr title="${esc(l.context)}"><td>${appById(l.app)?.icon} ${esc(appById(l.app)?.name)}</td><td>${l.launches}</td><td>${l.minutes}</td><td>${l.lastCell}</td></tr>`).join('')}</table>`;
  const running = state.pipeline.status === 'running';
  $('#recommend').disabled = running;
  $('#recommend').textContent = running ? 'Working…' : '✨ Recommend workspace';
}

function renderConstraints() {
  const labels = { minCellW: 'Min cell width (cm)', minCellH: 'Min cell height (cm)', maxZoneW: 'Max zone width (cm)', maxZoneH: 'Max zone height (cm)', reachRadius: 'Reach radius (cm)', gap: 'Cell gap (cm)' };
  $('#constraints').innerHTML = Object.keys(DEFAULT_CONSTRAINTS).map((k) =>
    `<label for="c_${k}">${labels[k]}</label><input id="c_${k}" type="number" min="0" step="1" name="${k}" value="${state.constraints[k]}" />`).join('');
}

function setTool(tool) {
  state.tool = tool;
  space.classList.toggle('placing', !!tool);
  const hint = !tool ? '' : tool.kind === 'drawOcclusion'
    ? 'Drag in the space to draw a clear area (Esc to cancel)'
    : `Click in the space to place a ${templateById(tool.templateId).name} ${tool.zoneKind} zone (Esc to cancel)`;
  $('#toolHint').textContent = hint;
  renderLeft();
}

// ---------------------------------------------------------------- XR space
const px = (v) => `${(v * scale).toFixed(1)}px`;
const rectStyle = (r) => `left:${px(r.x)};top:${px(r.y)};width:${px(r.w)};height:${px(r.h)}`;

function windowHtml(w, sceneName, { rel, inZone, zoneKind } = {}) {
  const a = appById(w.app);
  const ghost = sceneName === 'proposal';
  const editing = ghost && state.pipeline.editing;
  const r = rel ? { x: w.x - rel.x, y: w.y - rel.y, w: w.w, h: w.h } : w;
  const cls = ['win', ghost ? 'ghost' : '', inZone ? (zoneKind === 'recommendation' ? 'in-rec' : 'snapped') : '',
    drag?.obj === w && drag.kind === 'win-move' ? 'dragging' : '',
    !ghost && proposalVisible() ? 'dim' : '',
    drag?.warnItems?.has(w.id) ? 'warn-item' : ''].join(' ');
  const title = editing
    ? `<select data-app-select="${w.id}">${APP_CATALOG.map((x) => `<option value="${x.id}" ${x.id === w.app ? 'selected' : ''}>${x.icon} ${esc(x.name)}</option>`).join('')}</select>`
    : `${a?.icon} ${esc(a?.name)}`;
  const big = Math.min(r.w, r.h) * scale > 60;
  return `<div class="${cls}" data-win="${w.id}" data-scene="${sceneName}" style="${rectStyle(r)};transform:rotateY(${inZone ? 0 : w.yaw}deg)">
    <div class="title" data-drag="win-move">${title}${ghost ? '' : `<span class="x" data-close="${w.id}" title="Close">✕</span>`}</div>
    <div class="body">${big ? `<div>${a?.icon}</div><div class="ln"></div><div class="ln" style="width:60%"></div>` : ''}</div>
    ${!inZone && !ghost ? '<div class="handle" data-drag="win-resize"></div>' : ''}
  </div>`;
}

function zoneHtml(z, sceneName, windows) {
  const ghost = sceneName === 'proposal';
  const cls = ['zone', z.kind === 'recommendation' ? 'rec' : 'arr', z.confirmed ? 'confirmed' : '', ghost ? 'ghost' : '',
    drag?.warnItems?.has(z.id) ? 'warn-item' : ''].join(' ');
  const label = ghost ? 'Proposed zone' : z.kind === 'recommendation' ? (z.confirmed ? 'AI workspace zone' : 'Recommendation Zone') : 'Arrangement Zone';
  const cells = z.cells.map((c) => {
    const r = cellRect(z, c);
    const hot = drag?.hot && drag.hot.zone.id === z.id && drag.hot.cell.id === c.id;
    const assigned = !ghost && z.kind === 'recommendation' && !z.confirmed && state.pipeline.assignments
      ? state.pipeline.assignments[cellKey(z.id, c.id)] : null;
    return `<div class="cell ${hot ? 'hot' : ''}" style="${rectStyle({ x: r.x - z.x, y: r.y - z.y, w: r.w, h: r.h })}">${assigned ? `<small style="opacity:.6;padding:3px;display:block">${appById(assigned)?.icon}</small>` : ''}</div>`;
  }).join('');
  const editable = !ghost || state.pipeline.editing;
  const inner = windows.filter((w) => w.zoneId === z.id && !(drag?.obj === w && drag.kind === 'win-move'))
    .map((w) => windowHtml(w, sceneName, { rel: z, inZone: true, zoneKind: z.kind })).join('');
  return `<div class="${cls}" data-zone="${z.id}" data-scene="${sceneName}" style="${rectStyle(z)};transform:rotateY(${z.yaw || 0}deg)">
    <div class="bar" ${editable ? 'data-drag="zone-move"' : ''}>${label} · ${esc(templateById(z.templateId)?.name)}</div>
    ${cells}${inner}
    ${editable ? '<div class="handle" data-drag="zone-resize"></div>' : ''}
  </div>`;
}

function renderSpace() {
  scale = space.clientWidth / SPACE.w;
  const showP = proposalVisible();
  const rr = state.constraints.reachRadius;
  let html = `<div class="reach" style="left:${px(SPACE.eye.x - rr)};top:${px(SPACE.eye.y - rr)};width:${px(2 * rr)};height:${px(2 * rr)}"></div>
    <div class="gaze" style="left:${px(SPACE.eye.x)};top:${px(SPACE.eye.y)}"></div>`;
  html += state.occlusion.map((o) =>
    `<div class="occ ${drag?.warnOcc?.has(o.id) ? 'warn' : ''}" data-occ="${o.id}" data-scene="live" data-drag="occ-move" style="${rectStyle(o)}"><span>clear area</span><div class="handle" data-drag="occ-resize"></div></div>`).join('');
  for (const z of state.zones) {
    if (showP && z.kind === 'recommendation') continue; // replaced by the proposal while it is reviewed
    html += zoneHtml(z, 'live', state.windows);
  }
  for (const w of state.windows) {
    const inZone = w.zoneId && state.zones.some((z) => z.id === w.zoneId) && !(drag?.obj === w && drag.kind === 'win-move');
    if (inZone && !(showP && state.zones.find((z) => z.id === w.zoneId)?.kind === 'recommendation')) continue;
    html += windowHtml(w, 'live');
  }
  if (showP) {
    const s = state.pipeline.suggested[state.pipeline.version];
    for (const z of s.zones) html += zoneHtml(z, 'proposal', s.windows);
    for (const w of s.windows) if (drag?.obj === w && drag.kind === 'win-move') html += windowHtml(w, 'proposal');
  }
  stage.innerHTML = html;
}

function toSpace(e) {
  const r = space.getBoundingClientRect();
  return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
}

space.addEventListener('pointerdown', (e) => {
  if (e.target.closest('select, .x')) return;
  const pt = toSpace(e);
  // [human specify] place an Arrangement / Recommendation Zone
  if (state.tool?.kind === 'placeZone') {
    const z = T1.zoneFromTemplate(state.tool.templateId, state.tool.zoneKind, pt.x, pt.y);
    state.zones.push(z);
    const moved = T1.pushAside(state, z);
    setTool(null);
    save(); render();
    if (!moved) flash('Zone overlaps a clear area and could not be moved aside', true);
    return;
  }
  // [human specify] draw an occlusion-free area
  if (state.tool?.kind === 'drawOcclusion') {
    const o = { id: uid('o'), x: pt.x, y: pt.y, w: 0, h: 0 };
    state.occlusion.push(o);
    drag = { kind: 'occ-draw', obj: o, scene: state, start: pt, orig: { ...o } };
    space.setPointerCapture(e.pointerId);
    return;
  }
  const handle = e.target.closest('[data-drag]');
  if (!handle) return;
  const host = handle.closest('[data-scene]');
  const sceneName = host.dataset.scene;
  if (sceneName === 'proposal' && !state.pipeline.editing) {
    flash('Click “Edit layout” to change the proposal');
    return;
  }
  const scene = sceneFor(sceneName, true);
  const kind = handle.dataset.drag;
  let obj;
  if (kind.startsWith('win')) obj = scene.windows.find((w) => w.id === handle.closest('[data-win]').dataset.win);
  else if (kind.startsWith('zone')) obj = scene.zones.find((z) => z.id === handle.closest('[data-zone]').dataset.zone);
  else obj = state.occlusion.find((o) => o.id === handle.closest('[data-occ]').dataset.occ);
  if (!obj) return;
  drag = { kind, obj, scene, sceneName, start: pt, orig: { x: obj.x, y: obj.y, w: obj.w, h: obj.h }, prev: { ...obj } };
  space.setPointerCapture(e.pointerId);
  e.preventDefault();
});

space.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const pt = toSpace(e);
  const dx = pt.x - drag.start.x;
  const dy = pt.y - drag.start.y;
  const { obj, orig, scene } = drag;
  // spatial_edit → [tool_1 modify] live preview
  switch (drag.kind) {
    case 'win-move': T1.moveWindow(obj, orig.x + dx, orig.y + dy); drag.hot = T1.cellAt(scene, pt); break;
    case 'win-resize': T1.resizeWindow(obj, orig.w + dx, orig.h + dy); break;
    case 'zone-move': T1.moveZone(scene, obj, orig.x + dx, orig.y + dy); break;
    case 'zone-resize': T1.resizeZone(scene, obj, orig.w + dx, orig.h + dy, state.constraints); break;
    case 'occ-move': Object.assign(obj, { x: Math.max(0, orig.x + dx), y: Math.max(0, orig.y + dy) }); break;
    case 'occ-resize': Object.assign(obj, { w: Math.max(8, orig.w + dx), h: Math.max(8, orig.h + dy) }); break;
    case 'occ-draw': Object.assign(obj, { x: Math.min(pt.x, drag.start.x), y: Math.min(pt.y, drag.start.y), w: Math.abs(dx), h: Math.abs(dy) }); break;
  }
  // [tool_1 evaluate] → overlap_warning
  drag.warnOcc = new Set();
  drag.warnItems = new Set();
  if (drag.kind.startsWith('occ')) {
    for (const z of state.zones) if (intersects(z, obj)) { drag.warnItems.add(z.id); drag.warnOcc.add(obj.id); }
    for (const w of state.windows) if (!w.zoneId && intersects(w, obj)) { drag.warnItems.add(w.id); drag.warnOcc.add(obj.id); }
  } else {
    const target = drag.kind === 'win-move' ? obj : T1.intruderOf(scene, obj);
    for (const o of T1.findOcclusionOverlaps(scene, target)) { drag.warnOcc.add(o.id); drag.warnItems.add(target.id); }
  }
  const b = $('#banner');
  if (drag.warnOcc.size) {
    b.textContent = drag.kind.startsWith('occ') ? '⚠ The clear area overlaps windows or zones — they will be moved aside' : '⚠ Overlaps an occlusion-free area — it will be moved aside when dropped';
    b.className = 'banner';
  } else if (!flashTimer) b.classList.add('hidden');
  renderSpace();
});

function endDrag(e) {
  if (!drag) return;
  const { obj, scene, kind } = drag;
  const pt = toSpace(e);
  const hadWarning = drag.warnOcc?.size > 0;
  let note = '';
  if (kind === 'win-move') {
    const hit = T1.snapWindow(scene, obj, pt, drag.prev);
    if (!T1.pushAside(scene, obj)) note = 'Could not find room outside the clear area';
    if (drag.sceneName === 'live') logUse(obj.app, { lastCell: T1.isCentral(obj) });
    if (hit && !hadWarning) note = `Snapped ${appById(obj.app)?.name} into the zone`;
  } else if (kind === 'zone-move' || kind === 'zone-resize' || kind === 'win-resize') {
    T1.pushAside(scene, obj);
  } else if (kind.startsWith('occ')) {
    if (obj.w < 8 || obj.h < 8) state.occlusion = state.occlusion.filter((o) => o !== obj);
    else T1.clearOcclusions(state);
    if (kind === 'occ-draw') setTool(null);
  }
  if (hadWarning) note = 'Moved aside to keep the clear area free';
  drag = null;
  $('#banner').classList.add('hidden');
  if (note) flash(note);
  save(); render();
}
space.addEventListener('pointerup', endDrag);
space.addEventListener('pointercancel', endDrag);

stage.addEventListener('click', (e) => {
  const x = e.target.closest('[data-close]');
  if (x) {
    state.windows = state.windows.filter((w) => w.id !== x.dataset.close);
    save(); render();
  }
});
stage.addEventListener('change', (e) => {
  const sel = e.target.closest('[data-app-select]');
  if (!sel) return;
  // process 3 [human modify]: change the app choice in suggested_workspace_2
  const s = proposalScene(true);
  const w = s.windows.find((x) => x.id === sel.dataset.appSelect);
  if (w) w.app = sel.value;
  save(); render();
});

// ---------------------------------------------------------------- AI pipeline (process 2)
const STEPS = [
  ['select', 'Recommend apps and relevance', 'model'],
  ['evaluate', 'Estimate interaction costs', 'tool_3'],
  ['compose', 'Compose assignment request', 'tool_3'],
  ['assign', 'Assign apps to zone cells', 'model'],
  ['execute', 'Optimize zone layout and size', 'tool_3'],
  ['translate', 'Show proposal in space', 'tool_1'],
];

async function runPipeline() {
  state.goal = $('#goal').value;
  const goal = state.goal.trim();
  const zones = clone(state.zones.filter((z) => z.kind === 'recommendation'));
  if (!goal) return flash('Type or speak a work goal first', true);
  if (!zones.length) return flash('Place at least one Recommendation Zone first', true);
  const p = (state.pipeline = emptyPipeline());
  p.status = 'running';
  const step = (s) => { p.step = s; render(); };
  const { logs, constraints } = state;
  try {
    step('select'); // [model select]~
    const rec = await post('/api/recommend-apps', { goal, zones, logs, constraints });
    Object.assign(p, rec);
    const apps = p.recommendedApps;
    const relevance = p.relevanceScores;
    step('evaluate'); // [tool_3 evaluate]
    p.costMatrix = await post('/api/cost-matrix', { zones, apps, relevance, logs, constraints });
    step('compose'); // [tool_3 compose]
    p.assignmentPrompt = (await post('/api/compose-prompt', { zones, apps, relevance, costMatrix: p.costMatrix })).assignmentPrompt;
    step('assign'); // [model assign]~
    const a = await post('/api/assign', { assignmentPrompt: p.assignmentPrompt, zones, apps, costMatrix: p.costMatrix });
    p.assignments = a.assignments; p.rationale = a.rationale; p.issues = a.issues;
    step('execute'); // [tool_3 execute]
    const obstacles = [...state.zones.filter((z) => z.kind === 'arrangement'), ...state.occlusion];
    p.optimizedZones = (await post('/api/optimize', { zones, assignments: p.assignments, apps, relevance, constraints, obstacles })).optimizedZones;
    step('translate'); // [tool_1 translate]
    p.suggested = [T1.translateToWorkspace(p.optimizedZones, p.assignments)];
    p.version = 0;
    p.decisions = Object.fromEntries(p.suggested[0].windows.map((w) => [w.id, 'keep']));
    p.status = 'review';
    p.step = null;
  } catch (err) {
    p.status = 'error';
    p.error = err.message;
  }
  if (state.pipeline === p) { save(); render(); }
}

function renderSteps(p) {
  const idx = STEPS.findIndex(([k]) => k === p.step);
  return `<ol class="steps">${STEPS.map(([k, label, actor], i) => {
    let cls = '';
    if (p.status === 'review' || p.status === 'confirmed') cls = 'done';
    else if (p.status === 'running') cls = i < idx ? 'done' : i === idx ? 'active' : '';
    else if (p.status === 'error') cls = i < idx ? 'done' : '';
    return `<li class="${cls}"><span class="dot">${cls === 'done' ? '✓' : ''}</span>${label}<span class="actor ${actor.startsWith('model') ? 'model' : 'tool'}">${actor}</span></li>`;
  }).join('')}</ol>`;
}

function renderRight() {
  const el = $('#right');
  if (state.mode === 'manual') {
    const arr = state.zones.filter((z) => z.kind === 'arrangement');
    const snapped = state.windows.filter((w) => w.zoneId).length;
    el.innerHTML = `<h3>Manual arrangement</h3>
      <div class="card"><h4>Workspace</h4>
        <div>${arr.length} Arrangement Zone${arr.length === 1 ? '' : 's'} · ${state.windows.length} windows (${snapped} snapped) · ${state.occlusion.length} clear area${state.occlusion.length === 1 ? '' : 's'}</div></div>
      <div class="card"><h4>How it works</h4><ul class="hint" style="padding-left:16px;margin:0">
        <li>Pick templates, place zones by clicking in the space.</li>
        <li>Drag a window by its title bar onto a cell: it snaps, resizes and turns toward you. Dropping on an occupied cell swaps the two windows.</li>
        <li>Drag a zone's bar to move it with its windows; drag its corner to resize all of them together.</li>
        <li>Clear areas warn in red while something overlaps them; on drop the intruder is moved aside.</li></ul></div>`;
    return;
  }
  const p = state.pipeline;
  let html = '<h3>AI recommendation pipeline</h3>';
  if (p.status === 'idle') {
    el.innerHTML = html + renderSteps(p) + '<div class="empty">State a goal, place Recommendation Zones,<br>then press “Recommend workspace”.</div>';
    return;
  }
  html += renderSteps(p);
  if (p.status === 'error') html += `<div class="card"><div class="err">⚠ ${esc(p.error)}</div><button class="secondary" data-act="regen" style="margin-top:6px">Retry</button></div>`;
  if (p.recommendedApps.length) {
    html += `<div class="card"><h4>Recommended apps <small>relevance</small></h4>${p.recommendedApps.map((a, i) => `
      <div class="bar-row"><span>${appById(a)?.icon} ${esc(appById(a)?.name)}</span><div class="track"><div class="fill" style="width:${p.relevanceScores[i] * 100}%"></div></div><span>${p.relevanceScores[i].toFixed(2)}</span>
      ${p.reasons[i] ? `<div class="reason">${esc(p.reasons[i])}</div>` : ''}</div>`).join('')}</div>`;
  }
  if (p.costMatrix) {
    const cm = p.costMatrix;
    const all = cm.rows.flat();
    const lo = Math.min(...all), hi = Math.max(...all);
    const shortCell = (k) => {
      const [zid, cid] = k.split('/');
      return `Z${state.zones.findIndex((z) => z.id === zid) + 1}.${cid.slice(1)}`;
    };
    html += `<details class="card"><summary>Interaction cost matrix (${cm.apps.length} apps × ${cm.cells.length} cells)</summary>
      <table class="cost"><tr><th></th>${cm.cells.map((c) => `<th title="${c}">${shortCell(c)}</th>`).join('')}</tr>
      ${cm.rows.map((row, i) => `<tr><td>${appById(cm.apps[i])?.icon}</td>${row.map((v, j) => {
        const t = (v - lo) / (hi - lo || 1);
        const isA = p.assignments && p.assignments[cm.cells[j]] === cm.apps[i];
        return `<td class="${isA ? 'assigned' : ''}" style="background:rgba(${Math.round(60 + 195 * t)},${Math.round(200 - 120 * t)},120,.35)">${v.toFixed(2)}</td>`;
      }).join('')}</tr>`).join('')}</table><div class="hint">Lower = less effort. Outlined = chosen assignment.</div></details>`;
  }
  if (p.assignmentPrompt) html += `<details class="card"><summary>Assignment request sent to the model</summary><pre>${esc(p.assignmentPrompt)}</pre></details>`;
  if (p.assignments) {
    html += `<details class="card"><summary>Model assignment ${p.issues.length ? `<span class="err">(${p.issues.length} repaired)</span>` : ''}</summary>
      ${p.rationale ? `<div class="hint">“${esc(p.rationale)}”</div>` : ''}
      ${Object.entries(p.assignments).map(([c, a]) => `<div style="font-size:12px">${esc(c.split('/')[1])} in zone ${state.zones.findIndex((z) => z.id === c.split('/')[0]) + 1} → ${appById(a)?.icon} ${esc(appById(a)?.name)}</div>`).join('')}
      ${p.issues.length ? `<div class="hint">Validation: ${p.issues.map(esc).join('; ')}</div>` : ''}</details>`;
  }
  if (p.status === 'review') html += renderReview(p);
  if (p.status === 'confirmed') {
    html += `<div class="card"><h4 class="ok">✓ Workspace confirmed${p.confirmedVersion ? ' (edited version)' : ''}</h4>
      <div class="hint">The windows are now live in the Recommendation Zones. You can keep arranging them by hand.</div>
      <button class="secondary" data-act="new" style="margin-top:6px">New recommendation</button></div>`;
  }
  el.innerHTML = html;
}

/** Process 2/3 review: app_decisions (human select) + version compare + edit + confirm. */
function renderReview(p) {
  const s = p.suggested[p.version];
  const inProposal = new Set(s.windows.map((w) => w.app));
  let html = `<div class="card"><h4>Proposed workspace <small>${s.windows.length} windows</small></h4>`;
  if (p.suggested.length > 1) {
    html += `<div class="vtabs"><button data-ver="0" class="${p.version === 0 ? 'on' : ''}">v1 · AI proposal</button><button data-ver="1" class="${p.version === 1 ? 'on' : ''}">v2 · your edit</button></div>`;
  }
  html += s.windows.map((w) => {
    const d = p.decisions[w.id] || 'keep';
    const mode = typeof d === 'object' ? 'swap' : d;
    const i = p.recommendedApps.indexOf(w.app);
    const zIdx = s.zones.findIndex((z) => z.id === w.zoneId) + 1;
    const options = [...APP_CATALOG].sort((a, b) => {
      const ia = p.recommendedApps.indexOf(a.id), ib = p.recommendedApps.indexOf(b.id);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    }).filter((a) => a.id === (d.swap || '') || !inProposal.has(a.id));
    return `<div class="decision ${mode === 'remove' ? 'removed' : ''}">
      <span class="nm">${appById(w.app)?.icon} ${esc(appById(w.app)?.name)} <small class="hint">zone ${zIdx} ${i >= 0 ? `· ${p.relevanceScores[i].toFixed(2)}` : '· your choice'}</small></span>
      <div class="seg">${['keep', 'swap', 'remove'].map((m) => `<button class="${m} ${mode === m ? 'on' : ''}" data-dec="${w.id}" data-m="${m}">${m[0].toUpperCase() + m.slice(1)}</button>`).join('')}</div>
      ${mode === 'swap' ? `<select data-swap="${w.id}">${options.map((a) => {
        const ri = p.recommendedApps.indexOf(a.id);
        return `<option value="${a.id}" ${d.swap === a.id ? 'selected' : ''}>${a.icon} ${esc(a.name)}${ri >= 0 ? ` (${p.relevanceScores[ri].toFixed(2)})` : ''}</option>`;
      }).join('')}</select>` : ''}
    </div>`;
  }).join('');
  html += `<div class="row-btns">
      <button class="primary" data-act="confirm">✓ Confirm ${p.version ? 'edited ' : ''}workspace</button>
      <button class="secondary ${p.editing ? 'on' : ''}" data-act="edit">${p.editing ? 'Done editing' : '✎ Edit layout'}</button>
      <button class="secondary" data-act="regen">↻ Regenerate</button>
      ${p.suggested.length > 1 ? '<button class="secondary" data-act="revert">Revert to AI proposal</button>' : ''}
      <button class="secondary" data-act="reject">✕ Reject</button>
    </div>
    ${p.editing ? '<div class="hint" style="margin-top:6px">Editing v2: drag windows between cells, move or resize zones, or pick a different app in a window title.</div>' : ''}
  </div>`;
  return html;
}

$('#right').addEventListener('click', (e) => {
  const p = state.pipeline;
  const dec = e.target.closest('[data-dec]');
  if (dec) {
    const m = dec.dataset.m;
    if (m === 'swap') {
      const s = p.suggested[p.version];
      const used = new Set(s.windows.map((w) => w.app));
      const alt = p.recommendedApps.find((a) => !used.has(a)) || APP_CATALOG.find((a) => !used.has(a.id))?.id;
      p.decisions[dec.dataset.dec] = { swap: alt };
    } else p.decisions[dec.dataset.dec] = m; // [human select] app_decisions
    save(); render(); return;
  }
  const ver = e.target.closest('[data-ver]');
  if (ver) { p.version = Number(ver.dataset.ver); if (p.version === 0) p.editing = false; save(); render(); return; }
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  if (act === 'confirm') {
    // [tool_1 modify] → confirmed_workspace
    const confirmed = T1.commitWorkspace(state, p.suggested[p.version], p.decisions);
    for (const w of confirmed.windows) logUse(w.app, { launch: true, lastCell: T1.isCentral(w) });
    p.status = 'confirmed'; p.confirmedVersion = p.version; p.editing = false;
    flash(`Workspace confirmed — ${confirmed.windows.length} windows placed`);
  } else if (act === 'edit') {
    p.editing = !p.editing;
    if (p.editing) proposalScene(true); // suggested_workspace_2
  } else if (act === 'revert') {
    p.suggested = p.suggested.slice(0, 1); p.version = 0; p.editing = false;
  } else if (act === 'reject') {
    state.pipeline = emptyPipeline();
  } else if (act === 'new') {
    state.pipeline = emptyPipeline();
  } else if (act === 'regen') {
    runPipeline(); return;
  }
  save(); render();
});
$('#right').addEventListener('change', (e) => {
  const sel = e.target.closest('[data-swap]');
  if (!sel) return;
  state.pipeline.decisions[sel.dataset.swap] = { swap: sel.value };
  save(); render();
});

// ---------------------------------------------------------------- left panel events
document.querySelector('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-mode]');
  if (!b) return;
  state.mode = b.dataset.mode;
  setTool(null);
  save(); render();
});
$('#launcher').addEventListener('click', (e) => {
  const b = e.target.closest('[data-app]');
  if (!b) return;
  const open = state.windows.find((w) => w.app === b.dataset.app);
  if (open) state.windows = state.windows.filter((w) => w !== open);
  else {
    const n = state.windows.length;
    const w = makeWindow(b.dataset.app);
    T1.moveWindow(w, 20 + (n * 23) % 240, 15 + (n * 17) % 100);
    state.windows.push(w);
    T1.pushAside(state, w);
    logUse(w.app, { launch: true });
  }
  save(); render();
});
$('#drawOcclusion').addEventListener('click', () => setTool(state.tool?.kind === 'drawOcclusion' ? null : { kind: 'drawOcclusion' }));
$('#occList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-del-occ]');
  if (!b) return;
  state.occlusion = state.occlusion.filter((o) => o.id !== b.dataset.delOcc);
  save(); render();
});
$('#goal').addEventListener('input', (e) => { state.goal = e.target.value; save(); });
$('#constraints').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  if (Number.isFinite(v) && v >= 0) { state.constraints[e.target.name] = v; save(); renderSpace(); }
});
$('#resetLogs').addEventListener('click', () => { state.logs = clone(SAMPLE_LOGS); save(); renderLeft(); });
$('#recommend').addEventListener('click', runPipeline);
$('#resetAll').addEventListener('click', () => {
  if (!confirm('Clear the workspace, zones, logs and proposal?')) return;
  resetAll(); $('#goal').value = ''; renderConstraints(); render();
});

// Process 1: [tool_2 translate] spoken_goal → goal
let stopDictation = null;
$('#mic').addEventListener('click', () => {
  const mic = $('#mic');
  if (stopDictation) { stopDictation(); return; }
  if (!speechSupported()) { $('#micStatus').textContent = 'Speech recognition is not available in this browser — type the goal instead.'; return; }
  const before = $('#goal').value;
  mic.classList.add('live');
  $('#micStatus').textContent = 'Listening… say your work goal.';
  stopDictation = startDictation({
    onText: (text, final) => {
      $('#goal').value = before ? `${before} ${text}` : text;
      if (final) { state.goal = $('#goal').value; save(); $('#micStatus').textContent = 'Transcribed. Edit the text if needed.'; }
    },
    onError: (err) => { $('#micStatus').textContent = err.message; },
    onEnd: () => { mic.classList.remove('live'); stopDictation = null; },
  });
});

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setTool(null); });
window.addEventListener('resize', renderSpace);

function render() { renderLeft(); renderSpace(); renderRight(); }

$('#goal').value = state.goal;
renderConstraints();
render();
new ResizeObserver(renderSpace).observe(space);
