import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Dataflow, FlowNode, History, SchemaCheck, Table, TaskSchema } from '../shared/types';
import { appendHistory, restoreRevision, snapshot } from '../shared/tool1';
import type { NodeResult } from './api';

export interface TaskVersion {
  text: string;
  /** which step produced it: task_1 expand, task_2 human edit, task_3 compose */
  source: 'expand' | 'edit' | 'compose';
  time: number;
}

export type Mode = 'assisted' | 'manual';

interface State {
  mode: Mode;
  datasets: Table[]; // uploaded_data
  // process 1
  goal: string;
  goalDatasets: string[];
  taskVersions: TaskVersion[];
  taskSchema: TaskSchema | null;
  schemaCheck: SchemaCheck | null;
  candidateFlow: Dataflow | null;
  acceptedNodes: string[];
  // shared artifact
  dataflow: Dataflow | null;
  history: History;
  selectedNodeId: string | null;
  // process 5
  candidateSubtasks: string[];
  // process 10 (not persisted)
  results: Record<string, NodeResult>;
  // process 2
  manualDataflow: Dataflow;
  manualResults: Record<string, NodeResult>;
  manualTask: string;
  manualSelectedId: string | null;
  // UI
  busy: Record<string, string | undefined>;
  errors: Record<string, string | undefined>;

  set: (p: Partial<State>) => void;
  setBusy: (key: string, label?: string) => void;
  setError: (key: string, msg?: string) => void;
  addTaskVersion: (text: string, source: TaskVersion['source']) => void;
  /** Commits a new dataflow version and records it in history (process 12: extract + compose). */
  commitDataflow: (flow: Dataflow, label: string) => void;
  updateNode: (id: string, patch: Partial<FlowNode>, label: string) => void;
  restore: (revisionId: string) => void;
  reset: () => void;
}

const empty = {
  goal: '',
  goalDatasets: [] as string[],
  taskVersions: [] as TaskVersion[],
  taskSchema: null,
  schemaCheck: null,
  candidateFlow: null,
  acceptedNodes: [] as string[],
  dataflow: null,
  history: { snapshots: [], headId: null } as History,
  selectedNodeId: null,
  candidateSubtasks: [] as string[],
  results: {},
};

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      mode: 'assisted',
      datasets: [],
      ...empty,
      manualDataflow: { nodes: [], edges: [] },
      manualResults: {},
      manualTask: '',
      manualSelectedId: null,
      busy: {},
      errors: {},

      set: (p) => set(p),
      setBusy: (key, label) => set((s) => ({ busy: { ...s.busy, [key]: label } })),
      setError: (key, msg) => set((s) => ({ errors: { ...s.errors, [key]: msg } })),
      addTaskVersion: (text, source) => set((s) => ({ taskVersions: [...s.taskVersions, { text, source, time: Date.now() }] })),
      commitDataflow: (flow, label) => {
        const { history } = get();
        const snap = snapshot(flow, history.headId, label);
        set({ dataflow: flow, history: appendHistory(history, snap) });
      },
      updateNode: (id, patch, label) => {
        const flow = get().dataflow;
        if (!flow) return;
        get().commitDataflow({ ...flow, nodes: flow.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }, label);
      },
      restore: (revisionId) => {
        const r = restoreRevision(get().history, revisionId);
        if (r) set({ history: r.history, dataflow: r.dataflow, results: {} });
      },
      reset: () => set({ ...empty, busy: {}, errors: {} }),
    }),
    {
      name: 'system-x',
      partialize: (s) => {
        const { busy: _b, errors: _e, results: _r, manualResults: _m, ...rest } = s;
        return rest;
      },
    },
  ),
);

export const currentTask = (s: State) => s.taskVersions[s.taskVersions.length - 1]?.text ?? '';

/** Runs an async step with busy/error bookkeeping. */
export async function step<T>(key: string, label: string, fn: () => Promise<T>): Promise<T | undefined> {
  const st = useStore.getState();
  st.setBusy(key, label);
  st.setError(key, undefined);
  try {
    return await fn();
  } catch (e) {
    useStore.getState().setError(key, (e as Error).message);
    return undefined;
  } finally {
    useStore.getState().setBusy(key, undefined);
  }
}
