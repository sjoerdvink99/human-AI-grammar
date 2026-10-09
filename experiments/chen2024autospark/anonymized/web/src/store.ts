import { create } from 'zustand';
import type { Workspace } from '../../shared/types';
import { get, post } from './api';

export type Tab = 'library' | 'map' | 'space';

interface Busy {
  step: string; // e.g. "model_3 expand"
  label: string;
}

interface State {
  ws: Workspace | null;
  tab: Tab;
  selected: string[]; // selected mind-map node ids (r7 / r11 / r13 / r15 / r22 / r24 depending on kinds)
  busy: Busy | null;
  error: string | null;
  attributionFor: { roundId: string; image: string } | null; // r29
  load: () => Promise<void>;
  reset: () => Promise<void>;
  update: (fn: (ws: Workspace) => Workspace) => void;
  setTab: (t: Tab) => void;
  select: (ids: string[]) => void;
  /** Runs one transformation with a visible status, reporting errors. */
  run: <T>(step: string, label: string, fn: () => Promise<T>) => Promise<T | undefined>;
  setAttribution: (a: State['attributionFor']) => void;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
const save = (ws: Workspace) => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => fetch('/api/workspace', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ws) }), 400);
};

export const useStore = create<State>((set, getState) => ({
  ws: null,
  tab: 'library',
  selected: [],
  busy: null,
  error: null,
  attributionFor: null,
  load: async () => {
    const ws = await get<Workspace>('/api/workspace');
    set({ ws, tab: ws.library.conceptGraph ? 'map' : 'library' });
  },
  reset: async () => {
    const ws = await post<Workspace>('/api/workspace/reset', {});
    set({ ws, tab: 'library', selected: [], attributionFor: null });
  },
  update: (fn) => {
    const cur = getState().ws;
    if (!cur) return;
    const ws = fn(cur);
    set({ ws });
    save(ws);
  },
  setTab: (tab) => set({ tab }),
  select: (selected) => set({ selected }),
  run: async (step, label, fn) => {
    set({ busy: { step, label }, error: null });
    try {
      return await fn();
    } catch (e) {
      set({ error: `${step}: ${(e as Error).message}` });
      return undefined;
    } finally {
      set({ busy: null });
    }
  },
  setAttribution: (attributionFor) => set({ attributionFor }),
}));
