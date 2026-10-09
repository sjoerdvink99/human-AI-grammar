// Minimal global store with versioned scene history (scene_1, scene_2, …) and an image library.
import { useSyncExternalStore } from 'react';
import type { CameraView, ImageAsset, Scene, ScenePoint, Stroke2D, TraceEvent } from './types';

export interface SceneVersion { scene: Scene; label: string; process: string }

export interface AppState {
  /** scene versions; `sceneIndex` points at the current one (undo/redo keeps earlier versions) */
  sceneHistory: SceneVersion[];
  sceneIndex: number;
  /** sketch on the 2D pad */
  sketch: Stroke2D[];
  /** (stroke: selection spatial) */
  strokeSelection: string[];
  /** (target_canvas | canvas_selection: selection spatial) */
  selectedCanvasId: string | null;
  images: ImageAsset[];
  selectedImageId: string | null;
  /** (camera_bookmarks: artifact record)* */
  bookmarks: CameraView[];
  /** (image_target | segment_target: selection spatial) */
  scenePoint: ScenePoint | null;
  trace: TraceEvent[];
  /** number of running transformations */
  busy: number;
  /** the 3D view is waiting for the user to click a target point */
  pickMode: boolean;
}

const EMPTY_SCENE: Scene = { canvases: [], strokes: [], billboards: [] };
const KEY = 'system-x-state-v1';

function initial(): AppState {
  const base: AppState = {
    sceneHistory: [{ scene: EMPTY_SCENE, label: 'scene_1 (empty)', process: 'start' }],
    sceneIndex: 0,
    sketch: [],
    strokeSelection: [],
    selectedCanvasId: null,
    images: [],
    selectedImageId: null,
    bookmarks: [],
    scenePoint: null,
    trace: [],
    busy: 0,
    pickMode: false,
  };
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (raw) return { ...base, ...JSON.parse(raw), trace: [], busy: 0, pickMode: false };
  } catch { /* ignore corrupt storage */ }
  return base;
}

let state: AppState = initial();
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

export function getState() { return state; }

export function setState(fn: (s: AppState) => Partial<AppState>) {
  state = { ...state, ...fn(state) };
  listeners.forEach((l) => l());
  if (typeof localStorage !== 'undefined') {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        const { trace: _t, busy: _b, pickMode: _p, ...persist } = state;
        // keep at most 30 scene versions in storage
        const start = Math.max(0, persist.sceneHistory.length - 30);
        localStorage.setItem(KEY, JSON.stringify({
          ...persist,
          sceneHistory: persist.sceneHistory.slice(start),
          sceneIndex: Math.max(0, persist.sceneIndex - start),
        }));
      } catch (e) { console.warn('could not persist state', e); }
    }, 400);
  }
}

export function useStore<T>(sel: (s: AppState) => T): T {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => sel(state),
  );
}

export const currentScene = (s: AppState = state) => s.sceneHistory[s.sceneIndex].scene;

/** Commit a new scene version (scene_n → scene_n+1). Earlier versions remain for undo. */
export function commitScene(next: Scene, label: string, process: string) {
  setState((s) => {
    const hist = s.sceneHistory.slice(0, s.sceneIndex + 1);
    hist.push({ scene: next, label: `scene_${hist.length + 1}: ${label}`, process });
    return { sceneHistory: hist, sceneIndex: hist.length - 1 };
  });
}

export function undoScene() { setState((s) => ({ sceneIndex: Math.max(0, s.sceneIndex - 1) })); }
export function redoScene() { setState((s) => ({ sceneIndex: Math.min(s.sceneHistory.length - 1, s.sceneIndex + 1) })); }

export function addImage(img: ImageAsset, select = true) {
  setState((s) => ({ images: [img, ...s.images], selectedImageId: select ? img.id : s.selectedImageId }));
}

export function trace(process: string, step: string, status: TraceEvent['status'] = 'ok', detail?: string): string {
  const ev: TraceEvent = { id: uid('t'), time: Date.now(), process, step, status, detail };
  setState((s) => ({ trace: [ev, ...s.trace].slice(0, 200) }));
  return ev.id;
}

export function updateTrace(id: string, status: TraceEvent['status'], detail?: string) {
  setState((s) => ({ trace: s.trace.map((t) => (t.id === id ? { ...t, status, detail: detail ?? t.detail } : t)) }));
}

export function resetAll() {
  localStorage.removeItem(KEY);
  state = { ...initial(), sceneHistory: [{ scene: EMPTY_SCENE, label: 'scene_1 (empty)', process: 'start' }] };
  listeners.forEach((l) => l());
}

let counter = 0;
export function uid(prefix = 'id') {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}
