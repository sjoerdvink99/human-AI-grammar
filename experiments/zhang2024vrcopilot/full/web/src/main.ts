// UI wiring: the human steps of every process.
import type { FurnitureSpec, ObjectRequest, RoomRequest, Vec2, WireframeRequest } from '../../shared/types.ts';
import { clampToRoom, normDeg } from '../../shared/geometry.ts';
import { RoomView } from './scene.ts';
import { store } from './state.ts';
import { CATALOG } from './catalog.ts';
import { renderThumbnail } from './furniture.ts';
import { transcribe, speechSupported, setMuted, type ListenSession } from './speech.ts';
import { log, mountLog } from './log.ts';
import {
  interpretObjectCommand, suggestFurniture, placeFurniture, interpretRoomCommand, generateRoom,
  interpretWireframeCommand, generateWireframes, addDrawnWireframe, convertToFurniture, backToWireframes,
  type FurnitureOption,
} from './processes.ts';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
mountLog($('#log'));

// ---------------- toast ----------------
let toastTimer = 0;
function toast(msg: string, error = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = error ? 'error' : '';
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.add('hidden'), 4000);
}
const fail = (e: unknown) => toast((e as Error).message, true);

// ---------------- 3D view ----------------
let location: Vec2 | null = null; // location_1
const view = new RoomView($('#view'), {
  onFloorClick(p) {
    if (currentTab !== 'furnish') return;
    // human specify (pointing part): location
    location = p;
    view.setLocation(p);
    $('#location-status').textContent = `Pointing at (${p.x.toFixed(2)}, ${p.z.toFixed(2)}). Now say what goes here.`;
  },
  onPlace(p, rotation) {
    if (!catalogChoice) return;
    // process 2: human compose — position the catalog choice in the room
    placeFurniture(catalogChoice, p, rotation, 'human');
    setCatalogChoice(null);
  },
  onStrokeStart: () => startTypeSpeech(),
  onStrokeEnd: (points) => finishDrawnArea(points),
  onSelectionChange(ids) {
    $('#selection-bar').classList.toggle('hidden', !ids.length);
    $('#selection-count').textContent = `${ids.length} selected`;
    ($('#selection-bar [data-act="copy"]') as HTMLButtonElement).disabled = store.active.view !== 'furnished';
  },
  onMoveFurniture(id, p) {
    store.update((w) => { const f = w.furniture.find((x) => x.id === id); if (f) f.position = p; });
  },
  onChangeWireframe(id, patch) {
    store.update((w) => { const wf = w.wireframes.find((x) => x.id === id); if (wf) Object.assign(wf, patch); });
  },
});

// ---------------- speech input component (model_1 translate + typed fallback) ----------------
interface SpeechInput { start(): void; stop(): void; listening(): boolean }
function speechInput(el: HTMLElement, what: string, onCommand: (text: string) => void): SpeechInput {
  el.innerHTML = `
    <button class="mic"><span class="dot"></span><span class="mic-label">${speechSupported ? 'Hold to speak' : 'Speech not supported in this browser'}</span></button>
    <div class="transcript"></div>
    <form class="typed"><input placeholder="…or type the request" /><button>Send</button></form>`;
  const mic = el.querySelector('.mic') as HTMLButtonElement;
  const transcript = el.querySelector('.transcript') as HTMLElement;
  const form = el.querySelector('form') as HTMLFormElement;
  const input = form.querySelector('input') as HTMLInputElement;
  mic.disabled = !speechSupported;
  let session: ListenSession | null = null;
  const start = () => {
    if (session || !speechSupported) return;
    mic.classList.add('listening');
    transcript.textContent = '…';
    session = transcribe((t) => (transcript.textContent = t));
  };
  const stop = async () => {
    if (!session) return;
    const s = session; session = null;
    mic.classList.remove('listening');
    const entry = log('model_1', `translate → ${what}`);
    const text = await s.stop();
    transcript.textContent = text || '(nothing recognised)';
    if (!text) { entry.fail('no speech recognised'); return; }
    entry.done(`“${text}”`);
    onCommand(text);
  };
  mic.addEventListener('pointerdown', start);
  mic.addEventListener('pointerup', stop);
  mic.addEventListener('pointerleave', stop);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    transcript.textContent = text;
    log('human', `specify (typed) → ${what}`).done(`“${text}”`);
    onCommand(text);
  });
  return { start, stop, listening: () => !!session };
}

// ---------------- process 1: voice + pointing ----------------
let lastObject: { request: ObjectRequest; location: Vec2 } | null = null;
let busyObject = false;

async function runObject(object_command: string) {
  if (!location) { toast('Point at a spot on the floor first, then speak.', true); return; }
  if (busyObject) return;
  busyObject = true;
  log('human', 'specify → object_speech + location').done(`(${location.x.toFixed(2)}, ${location.z.toFixed(2)})`);
  const loc = location;
  showOptionsLoading();
  try {
    const request = await interpretObjectCommand(object_command);
    lastObject = { request, location: loc };
    showOptions(await suggestFurniture(request, loc));
  } catch (e) { hideOptions(); fail(e); }
  finally { busyObject = false; }
}

async function regenerateOptions() {
  if (!lastObject || busyObject) return;
  busyObject = true;
  showOptionsLoading();
  try { showOptions(await suggestFurniture(lastObject.request, lastObject.location)); }
  catch (e) { hideOptions(); fail(e); }
  finally { busyObject = false; }
}

function showOptionsLoading() {
  $('#options').classList.remove('hidden');
  $('#options-grid').innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
}
function hideOptions() { $('#options').classList.add('hidden'); }
function showOptions(options: FurnitureOption[]) {
  const grid = $('#options-grid');
  grid.innerHTML = '';
  for (const o of options) {
    const b = document.createElement('button');
    b.className = 'option';
    b.innerHTML = `<img src="${o.thumbnail}" alt="" /><div><strong></strong><small></small></div>`;
    b.querySelector('strong')!.textContent = o.spec.name;
    b.querySelector('small')!.textContent = `${o.spec.style} · ${o.spec.size.w}×${o.spec.size.d}×${o.spec.size.h} m`;
    b.onclick = () => {
      if (!lastObject) return;
      // human select: furniture_options -> furniture_choice; tool compose -> manual_layout
      log('human', 'select → furniture_choice').done(o.spec.name);
      placeFurniture(o.spec, lastObject.location);
      hideOptions();
      location = null; view.setLocation(null);
      $('#location-status').textContent = 'Placed. Point at another spot to add more.';
    };
    grid.appendChild(b);
  }
}
$('#options-regen').onclick = regenerateOptions;
$('#options-cancel').onclick = () => { hideOptions(); lastObject = null; };

const objectSpeech = speechInput($('#speech-object'), 'object_command', runObject);

// ---------------- process 2: catalog ----------------
let catalogChoice: FurnitureSpec | null = null;
const catalogThumbs = new Map<FurnitureSpec, string>();
function renderCatalog() {
  const filter = ($('#catalog-filter') as HTMLInputElement).value.toLowerCase();
  const el = $('#catalog');
  el.innerHTML = '';
  for (const spec of CATALOG) {
    if (filter && !`${spec.name} ${spec.category} ${spec.style}`.toLowerCase().includes(filter)) continue;
    if (!catalogThumbs.has(spec)) catalogThumbs.set(spec, renderThumbnail(spec, 160, 120));
    const b = document.createElement('button');
    if (spec === catalogChoice) b.className = 'picked';
    b.innerHTML = `<img src="${catalogThumbs.get(spec)}" alt="" /><span></span>`;
    b.querySelector('span')!.textContent = spec.name;
    b.onclick = () => {
      log('human', 'select → catalog_choice').done(spec.name);
      setCatalogChoice(spec === catalogChoice ? null : spec);
    };
    el.appendChild(b);
  }
}
function setCatalogChoice(spec: FurnitureSpec | null) {
  catalogChoice = spec;
  if (spec && store.active.view !== 'furnished') store.update((w) => { w.view = 'furnished'; });
  view.setMode(spec ? 'place' : drawing ? 'draw' : 'select', spec ?? undefined);
  setBadge(spec ? `Placing ${spec.name} — click in the room · R rotate · Esc cancel` : null);
  renderCatalog();
}
$('#catalog-filter').addEventListener('input', renderCatalog);

// ---------------- process 3: automatic full-room layout ----------------
let lastRoomRequest: RoomRequest | null = null;
let busyRoom = false;
async function runRoom(room_command: string) {
  if (busyRoom) return;
  log('human', 'specify → room_speech').done();
  try {
    busyRoom = true;
    lastRoomRequest = await interpretRoomCommand(room_command);
    $('#room-request').textContent = describeRoomRequest(lastRoomRequest);
    await regenerateRoom(true);
  } catch (e) { fail(e); }
  finally { busyRoom = false; }
}
async function regenerateRoom(alreadyBusy = false) {
  if (!lastRoomRequest || (busyRoom && !alreadyBusy)) return;
  if (store.active.furniture.length && !confirm('Replace the furniture in this workspace with a generated layout? (Duplicate the workspace first to keep it.)')) return;
  busyRoom = true;
  ($('#room-regen') as HTMLButtonElement).disabled = true;
  setBadge('Generating room layout…');
  try { await generateRoom(lastRoomRequest); toast('Room generated. Drag, rotate or delete objects to adjust.'); }
  catch (e) { fail(e); }
  finally { busyRoom = false; setBadge(null); ($('#room-regen') as HTMLButtonElement).disabled = false; }
}
const describeRoomRequest = (r: RoomRequest) =>
  [r.room_type, r.style, r.palette, r.must_include.length ? `with ${r.must_include.join(', ')}` : '', r.object_count ? `~${r.object_count} objects` : ''].filter(Boolean).join(' · ');
$('#room-regen').onclick = () => regenerateRoom();
const roomSpeech = speechInput($('#speech-room'), 'room_command', runRoom);

// ---------------- process 4: wireframe layout ----------------
let lastWireRequest: WireframeRequest | null = null;
let busyWire = false;
async function runWire(wireframe_command: string) {
  if (busyWire) return;
  log('human', 'specify → wireframe_speech').done();
  try {
    busyWire = true;
    lastWireRequest = await interpretWireframeCommand(wireframe_command);
    $('#wire-request').textContent = [lastWireRequest.room_type, lastWireRequest.must_include.join(', ')].filter(Boolean).join(' · ');
    await regenerateWire(true);
  } catch (e) { fail(e); }
  finally { busyWire = false; }
}
async function regenerateWire(alreadyBusy = false) {
  if (!lastWireRequest || (busyWire && !alreadyBusy)) return;
  if (store.active.wireframes.length && !confirm('Replace the wireframes in this workspace?')) return;
  busyWire = true;
  ($('#wire-regen') as HTMLButtonElement).disabled = true;
  setBadge('Generating wireframe layout…');
  try { await generateWireframes(lastWireRequest); view.topView(); toast('Wireframes generated. Draw more areas or adjust them.'); }
  catch (e) { fail(e); }
  finally { busyWire = false; setBadge(null); ($('#wire-regen') as HTMLButtonElement).disabled = false; }
}
$('#wire-regen').onclick = () => regenerateWire();
const wireSpeech = speechInput($('#speech-wire'), 'wireframe_command', runWire);

// ---------------- process 5: draw + say type ----------------
let drawing = false;
let typeSession: ListenSession | null = null;
$('#draw-toggle').onclick = () => setDrawing(!drawing);
function setDrawing(on: boolean) {
  drawing = on;
  $('#draw-toggle').classList.toggle('on', on);
  if (on) { setCatalogChoice(null); if (store.active.view !== 'wireframe') store.update((w) => { w.view = 'wireframe'; }); }
  view.setMode(on ? 'draw' : 'select');
  setBadge(on ? 'Drawing: drag on the floor while saying the furniture type' : null);
}
function startTypeSpeech() {
  $('#draw-status').textContent = speechSupported ? 'Listening… say the type' : '';
  typeSession = transcribe((t) => ($('#draw-status').textContent = `“${t}”`));
}
async function finishDrawnArea(drawn_area: Vec2[]) {
  const s = typeSession; typeSession = null;
  await new Promise((r) => setTimeout(r, 700)); // let trailing speech finish
  let type_text = '';
  if (s && speechSupported) {
    const entry = log('model_1', 'translate → type_text');
    type_text = await s.stop();
    type_text ? entry.done(`“${type_text}”`) : entry.fail('no speech recognised');
  }
  if (!type_text) type_text = prompt('What furniture is this area? (e.g. sofa, bookshelf)')?.trim() ?? '';
  if (!type_text) { view.clearStroke(); $('#draw-status').textContent = 'Cancelled.'; return; }
  log('human', 'specify → drawn_area + type_speech').done(`${drawn_area.length} points, “${type_text}”`);
  $('#draw-status').textContent = `Interpreting “${type_text}”…`;
  try { await addDrawnWireframe(drawn_area, type_text); $('#draw-status').textContent = 'Added. Draw another or adjust the rectangles.'; }
  catch (e) { fail(e); $('#draw-status').textContent = ''; }
  finally { view.clearStroke(); }
}

// ---------------- process 6: conversion ----------------
let busyConvert = false;
$('#to-furniture').onclick = async () => {
  if (busyConvert) return;
  // human specify: conversion_request = to_furniture
  log('human', 'specify → conversion_request').done('to_furniture');
  setDrawing(false);
  busyConvert = true;
  setBadge('Converting wireframes to furniture…');
  try { await convertToFurniture(); view.perspectiveView(); toast('Furnished. Fine-tune the objects, or go back to wireframes.'); }
  catch (e) { fail(e); }
  finally { busyConvert = false; setBadge(null); }
};
$('#to-wireframes').onclick = () => {
  log('human', 'specify → conversion_request').done('to_wireframes');
  backToWireframes();
  view.topView();
};

// ---------------- direct manipulation (human modify) ----------------
function selected() { return [...view.selection]; }
function rotateSelection(delta: number) {
  const ids = new Set(selected());
  if (!ids.size) return;
  store.update((w) => {
    if (w.view === 'furnished') for (const f of w.furniture) if (ids.has(f.id)) { f.rotation = normDeg(f.rotation + delta); f.position = clampToRoom(f.position, f.size.w, f.size.d, f.rotation, w.room); }
    if (w.view === 'wireframe') for (const r of w.wireframes) if (ids.has(r.id)) { r.rotation = normDeg(r.rotation + delta); const p = clampToRoom(r, r.w, r.d, r.rotation, w.room); r.x = p.x; r.z = p.z; }
  });
}
function deleteSelection() {
  const ids = new Set(selected());
  if (!ids.size) return;
  store.update((w) => {
    if (w.view === 'furnished') w.furniture = w.furniture.filter((f) => !ids.has(f.id));
    else w.wireframes = w.wireframes.filter((r) => !ids.has(r.id));
  });
  view.setSelection([]);
}
function copySelection() {
  const ids = new Set(selected());
  const items = store.active.furniture.filter((f) => ids.has(f.id));
  if (store.active.view !== 'furnished' || !items.length) return;
  store.copy(items);
  log('human', 'select → copied_furniture').done(items.map((f) => f.name).join(', '));
  toast(`Copied ${items.length} object(s). Paste with Ctrl/⌘+V or “Paste” on a workspace.`);
}
function paste(targetId?: string) {
  if (!store.clipboard.length) return;
  const target = store.workspaces.find((w) => w.id === (targetId ?? store.activeId))!;
  store.paste(target.id);
  log('human', 'compose → workspaces').done(`pasted ${store.clipboard.length} into ${target.name}`);
}
$('#selection-bar').addEventListener('click', (e) => {
  const act = (e.target as HTMLElement).dataset.act;
  if (act === 'rotate') rotateSelection(90);
  if (act === 'delete') deleteSelection();
  if (act === 'copy') copySelection();
});

// ---------------- tabs ----------------
type Tab = 'furnish' | 'auto' | 'wire';
let currentTab: Tab = 'furnish';
document.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) => {
  b.onclick = () => {
    currentTab = b.dataset.tab as Tab;
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll<HTMLElement>('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== currentTab));
    if (currentTab !== 'wire' && drawing) setDrawing(false);
    if (currentTab !== 'furnish') { setCatalogChoice(null); location = null; view.setLocation(null); }
  };
});
const activeSpeech = () => (currentTab === 'furnish' ? objectSpeech : currentTab === 'auto' ? roomSpeech : wireSpeech);

// ---------------- keyboard ----------------
const typing = (e: KeyboardEvent) => (e.target as HTMLElement).tagName === 'INPUT';
window.addEventListener('keydown', (e) => {
  if (typing(e)) return;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) activeSpeech().start(); return; }
  if (e.key === 'Escape') { setCatalogChoice(null); if (drawing) setDrawing(false); view.setSelection([]); hideOptions(); }
  if (e.key === 'Delete' || e.key === 'Backspace') deleteSelection();
  if (e.key === 'r' || e.key === 'R') catalogChoice ? view.rotateGhost(90) : rotateSelection(90);
  if (e.key === 'q') catalogChoice ? view.rotateGhost(-15) : rotateSelection(-15);
  if (e.key === 'e') catalogChoice ? view.rotateGhost(15) : rotateSelection(15);
  if ((e.metaKey || e.ctrlKey) && e.key === 'c') copySelection();
  if ((e.metaKey || e.ctrlKey) && e.key === 'v') paste();
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && !typing(e)) activeSpeech().stop();
});

// ---------------- workspaces (process 8) ----------------
let wsTimer = 0;
function renderWorkspaces() {
  clearTimeout(wsTimer);
  wsTimer = window.setTimeout(() => {
    const el = $('#workspaces');
    el.innerHTML = '';
    for (const ws of store.workspaces) {
      const d = document.createElement('div');
      d.className = 'ws' + (ws.id === store.activeId ? ' active' : '');
      d.innerHTML = `<img alt="" /><div class="ws-name"><span></span>${store.clipboard.length ? '<button data-paste>Paste</button>' : ''}${store.workspaces.length > 1 ? '<button data-del>×</button>' : ''}</div>`;
      (d.querySelector('img') as HTMLImageElement).src = view.miniature(ws);
      d.querySelector('span')!.textContent = `${ws.name} · ${ws.view === 'furnished' ? `${ws.furniture.length} obj` : `${ws.wireframes.length} wf`}`;
      d.onclick = (e) => {
        const t = e.target as HTMLElement;
        if (t.dataset.paste !== undefined) { paste(ws.id); return; }
        if (t.dataset.del !== undefined) { if (confirm(`Delete ${ws.name}?`)) store.removeWorkspace(ws.id); return; }
        if (ws.id !== store.activeId) {
          log('human', 'select → active_workspace').done(ws.name);
          store.setActive(ws.id);
          view.setSelection([]);
        }
      };
      el.appendChild(d);
    }
  }, 120);
}
$('#ws-new').onclick = () => store.addWorkspace();
$('#ws-dup').onclick = () => store.addWorkspace(store.active);

// ---------------- room settings & view ----------------
const roomW = $('#room-w') as HTMLInputElement, roomD = $('#room-d') as HTMLInputElement;
function onRoomSize() {
  const width = Math.min(12, Math.max(2, Number(roomW.value) || 6)), depth = Math.min(12, Math.max(2, Number(roomD.value) || 5));
  store.update((w) => {
    w.room.width = width; w.room.depth = depth;
    for (const f of w.furniture) f.position = clampToRoom(f.position, f.size.w, f.size.d, f.rotation, w.room);
    for (const r of w.wireframes) Object.assign(r, clampToRoom(r, r.w, r.d, r.rotation, w.room));
  });
}
roomW.onchange = onRoomSize; roomD.onchange = onRoomSize;
let top = false;
$('#view-toggle').onclick = () => { top = !top; top ? view.topView() : view.perspectiveView(); $('#view-toggle').textContent = top ? 'Perspective' : 'Top view'; };
($('#mute') as HTMLInputElement).onchange = (e) => setMuted((e.target as HTMLInputElement).checked);

function setBadge(text: string | null) {
  const b = $('#mode-badge');
  b.classList.toggle('hidden', !text);
  b.textContent = text ?? '';
}

// ---------------- sync view with state ----------------
function sync() {
  const ws = store.active;
  view.render(ws);
  roomW.value = String(ws.room.width); roomD.value = String(ws.room.depth);
  renderWorkspaces();
}
store.subscribe(sync);
sync();
renderCatalog();
if (!speechSupported) toast('Speech recognition is not available in this browser — use the typed fallback fields (Chrome or Edge support voice).');
