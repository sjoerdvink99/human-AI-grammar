import { useSyncExternalStore } from 'react';
import { emptyProject, type Project } from '../shared/types';

export interface UiState {
  busy: Record<string, string | undefined>; // operation key → status message
  errors: Record<string, string | undefined>;
  pendingImages: Record<string, number>; // set → number still generating
  relabelMode: string | null; // criterionId being relabelled
  relabelImageIds: string[]; // relabel_images: selection visual
  highlightImageIds: string[]; // comparison_images on hover
  noteCompletion: string; // note_completion (pending human select)
}

export interface AppState { project: Project; ui: UiState }

let state: AppState = {
  project: emptyProject(),
  ui: { busy: {}, errors: {}, pendingImages: {}, relabelMode: null, relabelImageIds: [], highlightImageIds: [], noteCompletion: '' },
};
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

export const store = {
  get: () => state,
  set(fn: (s: AppState) => AppState) {
    const prev = state;
    state = fn(state);
    listeners.forEach((l) => l());
    if (prev.project !== state.project) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        fetch('/api/project', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state.project) }).catch(() => {});
      }, 800);
    }
  },
  subscribe(l: () => void) { listeners.add(l); return () => listeners.delete(l); },
};

export const setProject = (fn: (p: Project) => Project) => store.set((s) => ({ ...s, project: fn(s.project) }));
export const setUi = (fn: (u: UiState) => UiState) => store.set((s) => ({ ...s, ui: fn(s.ui) }));

export function useApp<T>(sel: (s: AppState) => T): T {
  return useSyncExternalStore(store.subscribe, () => sel(store.get()));
}

export async function loadProject() {
  try {
    const p = await (await fetch('/api/project')).json();
    if (p) store.set((s) => ({ ...s, project: { ...emptyProject(), ...p } }));
  } catch { /* fresh project */ }
}
