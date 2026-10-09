// Application state. Field names map to design identifiers (see PLAN.md).
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Graph, LayoutItem, Visual } from '../shared/types.ts';

export interface WorkingVersion {
  visual: Visual;
  source: string; // which step produced this version of r3
  at: number;
}

export interface AppState {
  prompt: string; // r1 (current version)
  promptHistory: string[]; // r1 versions used for generation
  generations: Visual[]; // r2* (latest round)
  working: Visual | null; // r3 (current version)
  workingHistory: WorkingVersion[]; // r3_1, r3_2, … kept for revert
  graph: Graph; // r12
  selectedNodeId: string | null; // r13
  blendSource: Visual | null; // r18
  sketch: { prompt: string; reference: Visual | null; candidates: Visual[]; chosen: Visual | null }; // r4, r5, r6*, r7
  scene: {
    elements: Visual[]; // r24*
    layout: LayoutItem[]; // r25
    description: string; // r26
    results: Visual[]; // r28 versions
  };
}

export const initialState: AppState = {
  prompt: '',
  promptHistory: [],
  generations: [],
  working: null,
  workingHistory: [],
  graph: { nodes: [] },
  selectedNodeId: null,
  blendSource: null,
  sketch: { prompt: '', reference: null, candidates: [], chosen: null },
  scene: { elements: [], layout: [], description: '', results: [] },
};

type Updater = (fn: (s: AppState) => AppState) => void;

const Ctx = createContext<{ state: AppState; update: Updater; loaded: boolean } | null>(null);

export function StateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(initialState);
  const [loaded, setLoaded] = useState(false);
  const saveTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    fetch('/api/state')
      .then((r) => r.json())
      .then((s) => {
        if (s) setState({ ...initialState, ...s, sketch: { ...initialState.sketch, ...s.sketch }, scene: { ...initialState.scene, ...s.scene } });
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!loaded) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      fetch('/api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state) }).catch(() => {});
    }, 600);
  }, [state, loaded]);

  return <Ctx.Provider value={{ state, update: setState, loaded }}>{children}</Ctx.Provider>;
}

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp outside provider');
  return c;
}

/** Commit a new version of r3. */
export function setWorking(s: AppState, visual: Visual, source: string): AppState {
  if (s.working?.id === visual.id) return s;
  return { ...s, working: visual, workingHistory: [...s.workingHistory, { visual, source, at: Date.now() }] };
}
