import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { AssetLabel, SceneState } from '../shared/types';
import { Editor, renderInspector } from './editor';
import { initFlows, submitRequest, toggleRecording } from './flows';
import { renderLibrary } from './library';
import { DEFAULT_SCENE, SceneManager } from './scene';
import { api, emit, store, subscribe } from './store';
import { renderWidgets } from './widgets';
import { setupVR } from './vr';
import './style.css';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const viewport = $('#viewport');

// ---- renderer + camera
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.shadowMap.enabled = true;
renderer.outputColorSpace = THREE.SRGBColorSpace;
viewport.append(renderer.domElement);
const three = new THREE.Scene();
three.background = new THREE.Color('#20242c');
const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 100);
camera.position.set(4.5, 5.5, 6.5);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.target.set(0, 0.6, 0);
orbit.update();

function resize() {
  const r = viewport.getBoundingClientRect();
  renderer.setSize(r.width, r.height);
  camera.aspect = r.width / r.height;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(viewport);

// ---- scene state (loaded from the server if a saved scene exists)
const saved = await api<SceneState | null>('/api/scene').catch(() => null);
const scene = new SceneManager(three, saved?.objects ? saved : DEFAULT_SCENE);
initFlows(scene);
const editor = new Editor(scene, camera, renderer.domElement, orbit);
let saveTimer: number | undefined;
scene.onChange(() => {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => fetch('/api/scene', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(scene.state) }), 500);
  emit();
});

const vrFrame = setupVR(renderer, scene, camera, $('#vr-slot'));
renderer.setAnimationLoop(() => {
  vrFrame();
  renderer.render(three, camera);
});

// ---- voice / text request (process 2 entry)
const micBtn = $<HTMLButtonElement>('#mic');
const reqInput = $<HTMLTextAreaElement>('#request');
micBtn.onclick = () => toggleRecording();
$<HTMLFormElement>('#request-form').onsubmit = (e) => {
  e.preventDefault();
  store.request = reqInput.value;
  submitRequest(reqInput.value);
};
reqInput.onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    $<HTMLFormElement>('#request-form').requestSubmit();
  }
};
// hold V to talk (push-to-talk), when not typing
window.addEventListener('keydown', (e) => {
  if (e.key === 'v' && !e.repeat && !(e.target as HTMLElement).closest('input,textarea,select') && store.voice.state === 'idle') toggleRecording();
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'v' && store.voice.state === 'recording') toggleRecording();
});

$<HTMLButtonElement>('#reset-scene').onclick = () => {
  if (!confirm('Replace the scene with the starter room? Suggestions already applied cannot be undone afterwards.')) return;
  store.rounds = [];
  store.selectedObjectId = null;
  scene.load(DEFAULT_SCENE);
};

// ---- render loop for 2D UI
let libKey = '';
let lastRequest = '';
subscribe(() => {
  const v = store.voice;
  micBtn.textContent = v.state === 'recording' ? '■ Stop' : v.state === 'transcribing' ? 'Transcribing…' : '🎤 Speak';
  micBtn.classList.toggle('recording', v.state === 'recording');
  micBtn.disabled = v.state === 'transcribing';
  $('#voice-status').textContent = v.error ? `⚠ ${v.error}` : v.state === 'recording' ? 'Listening… click Stop (or release V) when done' : '';
  if (store.request !== lastRequest) {
    reqInput.value = store.request;
    lastRequest = store.request;
  }
  renderWidgets($('#widgets'));
  renderInspector($('#inspector'), scene, editor);
  editor.refresh();
  const key = `${store.category}|${store.labels.map((l) => l.assetId + l.category).join()}`;
  if (key !== libKey) {
    libKey = key;
    renderLibrary($('#library'));
  }
  $('#toast').textContent = store.toast;
  $('#toast').classList.toggle('show', !!store.toast);
});

store.labels = await api<AssetLabel[]>('/api/asset-labels').catch(() => []);
if (!store.labels.length) $('#label-warning').hidden = false;
emit();
