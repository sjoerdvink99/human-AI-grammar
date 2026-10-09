import './style.css';
import { ASSETS, CATALOG_CATEGORIES, getAsset } from '../shared/assets';
import { addAssetToScene, executeActions, undoActions } from '../shared/tools';
import type { AssetLabel, Scene, SceneObject, Suggestion } from '../shared/types';
import { api } from './api';
import { renderManualPanel } from './manualPanel';
import { captureSceneView, renderThumbnails } from './offscreen';
import { Viewer } from './viewer';
import { createTranscriber } from './voice';
import { renderSuggestionWidgets, type SuggestionEntry } from './widgets';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

// ---------------- application state (named after design identifiers) ----------------
const DEFAULT_SCENE: Scene = {
  objects: [
    { id: 'obj_sofa', assetId: 'a03', name: 'blue sofa', position: [0, 0, -2], rotationY: 0, scale: 1 },
    { id: 'obj_table', assetId: 'a07', name: 'coffee table', position: [0, 0, 0], rotationY: 0, scale: 1 },
    { id: 'obj_plant', assetId: 'a11', name: 'potted plant', position: [-1.8, 0, -2.2], rotationY: 0, scale: 1 },
  ],
};
let scene: Scene = loadScene(); // (scene: artifact spatial)
let assetLabels: AssetLabel[] = []; // (asset_labels: label record)*
let thumbnails: Record<string, string> = {}; // (thumbnails: artifact visual)*
interface Round { request: string; viewId?: string; entries: SuggestionEntry[] }
let rounds: Round[] = []; // each round holds suggestions + widgets + actions
let assetCategory = CATALOG_CATEGORIES[0]; // asset_category_1

function loadScene(): Scene {
  try { const s = JSON.parse(localStorage.getItem('scene') || ''); if (Array.isArray(s.objects)) return s; } catch { /* ignore */ }
  return structuredClone(DEFAULT_SCENE);
}
function setScene(next: Scene) {
  scene = next;
  localStorage.setItem('scene', JSON.stringify(scene));
  viewer.render(scene);
  renderInspector();
  renderRounds();
}

// ---------------- layout ----------------
document.querySelector('#app')!.innerHTML = `
<header><h1>Scene Assistant</h1><span id="libstatus"></span><button id="relabel" class="ghost">Relabel library</button><button id="reset" class="ghost">Reset scene</button></header>
<main>
  <aside id="left"><h2>Add asset</h2><div id="manual"></div></aside>
  <section id="center">
    <div id="viewport"></div>
    <div id="toolbar">
      <button data-m="translate" class="on" title="W">Move</button><button data-m="rotate" title="E">Rotate</button><button data-m="scale" title="R">Scale</button>
      <span id="inspector"></span>
    </div>
  </section>
  <aside id="right">
    <h2>Ask for changes</h2>
    <div class="req">
      <button id="mic" title="Speak your request">🎤 Speak</button>
      <textarea id="request" rows="3" placeholder="Speak or type, e.g. “make this a cozy reading corner”"></textarea>
      <button id="ask" class="primary">Get suggestions</button>
      <div id="reqstatus" class="small"></div>
    </div>
    <div id="rounds"></div>
  </aside>
</main>`;

const viewer = new Viewer($('#viewport'), {
  onSelect: (id) => { viewer.select(id); renderInspector(); }, // process 7: object_selection_1
  onModify: (id, patch) => modifyObject(id, patch), // process 7: [human modify] → scene_3
});
localStorage.setItem('scene', JSON.stringify(scene));
viewer.render(scene);

// ---------------- process 7: direct manipulation ----------------
function modifyObject(id: string, patch: Partial<SceneObject>) {
  setScene({ objects: scene.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
}
function renderInspector() {
  const el = $('#inspector');
  const o = scene.objects.find((x) => x.id === viewer.selectedId);
  if (!o) { el.innerHTML = '<span class="small muted">Click an object to select it</span>'; return; }
  const color = o.color ?? getAsset(o.assetId)?.parts[0].color ?? '#888888';
  el.innerHTML = `<input id="oname" value="${o.name.replace(/"/g, '&quot;')}"> <input id="ocolor" type="color" value="${color}" title="Tint"> <button id="oclear" class="ghost" title="Remove tint">↺</button> <button id="odelete" class="danger">Delete</button>`;
  $<HTMLInputElement>('#oname').onchange = (e) => modifyObject(o.id, { name: (e.target as HTMLInputElement).value });
  $<HTMLInputElement>('#ocolor').onchange = (e) => modifyObject(o.id, { color: (e.target as HTMLInputElement).value });
  $('#oclear').onclick = () => modifyObject(o.id, { color: undefined });
  $('#odelete').onclick = () => { viewer.select(null); setScene({ objects: scene.objects.filter((x) => x.id !== o.id) }); };
}
document.querySelectorAll<HTMLButtonElement>('#toolbar [data-m]').forEach((b) => (b.onclick = () => setMode(b.dataset.m as any)));
function setMode(m: 'translate' | 'rotate' | 'scale') {
  viewer.setMode(m);
  document.querySelectorAll('#toolbar [data-m]').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.m === m));
}
window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).matches('input, textarea')) return;
  if (e.key === 'w') setMode('translate');
  if (e.key === 'e') setMode('rotate');
  if (e.key === 'r') setMode('scale');
  if ((e.key === 'Delete' || e.key === 'Backspace') && viewer.selectedId) $('#odelete').click();
  if (e.key === 'Escape') { viewer.select(null); renderInspector(); }
});
renderInspector();

// ---------------- process 8: manual asset adding ----------------
function renderManual() {
  renderManualPanel($('#manual'), { category: assetCategory, thumbnails, labels: assetLabels },
    (c) => { assetCategory = c; renderManual(); },
    (assetId) => { // manual_asset_choice_1 → [tool execute] → scene_4
      const label = assetLabels.find((l) => l.assetId === assetId);
      const n = scene.objects.length;
      const pos: [number, number, number] = [((n % 5) - 2) * 1.5, 0, 2 + Math.floor(n / 5) % 3];
      setScene(addAssetToScene(scene, assetId, label?.name ?? `${getAsset(assetId)?.catalogCategory} item`, pos));
    });
}

// ---------------- process 1: thumbnails → asset labels ----------------
async function prepareLibrary(force = false) {
  const status = $('#libstatus');
  const lib = await api.library();
  // [tool translate] assets → thumbnails (always rendered locally for previews; uploaded if missing)
  thumbnails = renderThumbnails();
  const missing = ASSETS.filter((a) => !lib.thumbnails.includes(a.id)).map((a) => a.id);
  if (missing.length || force) await api.uploadThumbnails(force ? thumbnails : Object.fromEntries(missing.map((id) => [id, thumbnails[id]])));
  assetLabels = lib.labels;
  renderManual();
  if (assetLabels.length < ASSETS.length || force) {
    status.innerHTML = `<span class="spinner"></span> Labelling asset library from thumbnails…`;
    try {
      assetLabels = (await api.labelAssets(force)).labels; // [model_1 extract]~
    } catch (e) { status.textContent = `Labelling failed: ${(e as Error).message}`; return; }
  }
  status.textContent = `${assetLabels.length}/${ASSETS.length} assets labelled`;
  renderManual();
  renderRounds();
}
$('#relabel').onclick = () => prepareLibrary(true);
$('#reset').onclick = () => { if (confirm('Reset the scene to the starting layout?')) { rounds = []; viewer.select(null); setScene(structuredClone(DEFAULT_SCENE)); } };

// ---------------- process 2: voice request → suggestions → widgets → actions ----------------
const transcriber = createTranscriber();
let listening = false;
const mic = $<HTMLButtonElement>('#mic');
if (!transcriber.supported) { mic.disabled = true; mic.title = 'Speech recognition is not available in this browser — type instead'; }
mic.onclick = async () => {
  if (listening) { transcriber.stop(); return; }
  listening = true;
  mic.classList.add('rec'); mic.textContent = '■ Stop';
  const ta = $<HTMLTextAreaElement>('#request');
  try {
    const text = await transcriber.start((t) => (ta.value = t)); // [model_2 translate] voice_request → request
    ta.value = text || ta.value;
    if (ta.value.trim()) askForSuggestions();
  } catch (e) { $('#reqstatus').textContent = (e as Error).message; }
  listening = false;
  mic.classList.remove('rec'); mic.textContent = '🎤 Speak';
};
$('#ask').onclick = () => askForSuggestions();
$<HTMLTextAreaElement>('#request').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); askForSuggestions(); } });

let asking = false;
async function askForSuggestions() {
  const request = $<HTMLTextAreaElement>('#request').value.trim(); // request_1
  if (!request || asking) return;
  asking = true;
  $<HTMLButtonElement>('#ask').disabled = true;
  $('#reqstatus').innerHTML = '<span class="spinner"></span> Looking at your scene…';
  try {
    const sceneView = captureSceneView(scene); // [tool translate] scene → scene_view_1
    const sceneAtRequest = structuredClone(scene);
    const { suggestions, viewId } = await api.suggestions(request, sceneView, sceneAtRequest); // [tool extract] + [model_1 generate]~ (server)
    const round: Round = { request, viewId, entries: suggestions.map((s) => ({ suggestion: s, status: 'translating', history: [] })) };
    rounds.unshift(round);
    renderRounds(); // [tool translate] suggestions → suggestion_widgets
    $('#reqstatus').textContent = '';
    $<HTMLTextAreaElement>('#request').value = '';
    await Promise.all(round.entries.map((e) => translateSuggestion(e, sceneAtRequest, { viewId }))); // [model_1 translate]~
  } catch (e) {
    $('#reqstatus').textContent = `Failed: ${(e as Error).message}`;
  } finally {
    asking = false;
    $<HTMLButtonElement>('#ask').disabled = false;
  }
}

/** [model_1 translate]~ suggestion → actions (process 3 resolves add ops on the server). */
async function translateSuggestion(entry: SuggestionEntry, sceneNow: Scene, view: { viewId?: string; sceneView?: string }) {
  entry.status = 'translating';
  renderRounds();
  try {
    const { actions } = await api.actions({ suggestion: entry.suggestion, scene: sceneNow, ...view, previous: entry.actions });
    if (entry.actions) entry.history.push(entry.actions);
    entry.actions = actions;
    entry.status = 'ready';
  } catch (e) {
    entry.status = 'error';
    entry.error = (e as Error).message;
  }
  renderRounds();
}

function findEntry(id: string) {
  for (const r of rounds) for (const e of r.entries) if (e.suggestion.id === id) return e;
  return undefined;
}

// ---------------- processes 4, 5, 6: widget interactions ----------------
function renderRounds() {
  const el = $('#rounds');
  el.innerHTML = '';
  rounds.forEach((r, i) => {
    const sec = document.createElement('section');
    sec.className = 'round';
    sec.innerHTML = `<div class="round-head">${i === 0 ? '' : '<span class="muted">earlier · </span>'}“${r.request.replace(/</g, '&lt;')}”</div><div class="cards"></div>`;
    renderSuggestionWidgets(sec.querySelector('.cards')!, r.entries, scene, {
      onApply: (id) => { // process 4: selected_suggestion_1 → [tool execute]
        const e = findEntry(id);
        if (!e?.actions) return;
        const out = executeActions(scene, e.actions.ops, assetLabels);
        e.undo = out.undo;
        e.skipped = out.skipped;
        setScene(out.scene);
      },
      onRegenerate: (id) => { // process 5: regenerate_target_1 → scene_view_2 + object_parameters_2 → actions_2
        const e = findEntry(id);
        if (!e) return;
        translateSuggestion(e, structuredClone(scene), { sceneView: captureSceneView(scene) });
      },
      onUndo: (id) => { // process 6: undo_target_1 → [tool execute] → scene_2
        const e = findEntry(id);
        if (!e?.undo) return;
        const next = undoActions(scene, e.undo);
        e.undo = undefined;
        e.skipped = undefined;
        setScene(next);
      },
      onHover: (targets) => viewer.setHighlight(targets),
    });
    el.appendChild(sec);
  });
  if (!rounds.length) el.innerHTML = '<p class="muted small">Suggestions for your request will appear here. Apply one to execute it in the scene; undo or regenerate it at any time.</p>';
}

renderRounds();
renderManual();
prepareLibrary().catch((e) => ($('#libstatus').textContent = `Library error: ${e.message}`));

export type { Suggestion };
