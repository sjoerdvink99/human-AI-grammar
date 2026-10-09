// Application state shared by all four processes. Names follow the design's identifiers.
import { DEFAULT_LIBRARY } from './shared/library.js';

const LS_KEY = 'system-x-state-v1';

export const state = {
  /** virtual_scene: placed proxies + the environment (sandbox_scene when a custom theme is active) */
  virtual_scene: { proxies: [], environment: null },
  /** proxy_library: replaced by custom_proxy_library when a Sandbox theme is used */
  proxy_library: DEFAULT_LIBRARY,
  /** manual surfaces the assistant confirmed (input to tool_1 extract) */
  surfaces: [],
  /** device pose / calibration used by tool_1 (tracking) */
  pose: { x: 0, z: 0, yaw: 0, height: 1.4, pitch: -0.5, fovY: 60, aspect: 4 / 3 },
};

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

let saveTimer;
export function commit(reason = '') {
  listeners.forEach((fn) => fn(reason));
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 400);
}

function snapshot() {
  return {
    virtual_scene: state.virtual_scene,
    proxy_library: state.proxy_library === DEFAULT_LIBRARY ? null : state.proxy_library,
    surfaces: state.surfaces,
    pose: state.pose,
  };
}

async function save() {
  const snap = snapshot();
  localStorage.setItem(LS_KEY, JSON.stringify(snap));
  fetch('/api/scene', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snap) }).catch(() => {});
}

export async function load() {
  let snap = null;
  try { snap = await (await fetch('/api/scene')).json(); } catch { /* offline */ }
  if (!snap) { try { snap = JSON.parse(localStorage.getItem(LS_KEY)); } catch { snap = null; } }
  if (!snap) return;
  if (snap.virtual_scene) state.virtual_scene = snap.virtual_scene;
  if (snap.proxy_library) state.proxy_library = snap.proxy_library;
  if (snap.surfaces) state.surfaces = snap.surfaces;
  if (snap.pose) state.pose = { ...state.pose, ...snap.pose };
}

/** Look up a proxy definition by id: active library first, then the default one. */
export function resolveProxy(id) {
  return state.proxy_library.find((p) => p.id === id) || DEFAULT_LIBRARY.find((p) => p.id === id) || null;
}

export function resetToDefaultLibrary() {
  state.proxy_library = DEFAULT_LIBRARY;
  state.virtual_scene.environment = null;
}

let uidCounter = Date.now() % 100000;
export function newUid() { uidCounter += 1; return `p${uidCounter.toString(36)}`; }
