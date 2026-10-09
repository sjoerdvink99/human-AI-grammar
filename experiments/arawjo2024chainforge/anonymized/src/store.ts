/**
 * Application state. The React Flow nodes + edges are the instruction graph (r4, r12, r18, r30, r59);
 * `records` holds response records (r7 ...), `evalRuns` holds evaluated records per evaluator with history
 * (r23/r24 kept next to r55/r56 for P10), `selection` is r70.
 */
import { create } from 'zustand';
import { addEdge, type Connection, type Edge, type EdgeChangeset, type Node, type NodeChangeset } from '@xyflow/react';
import type { EvalRun, InspectSettings, NodeKind, ResponseRecord, SelectionRecord } from './types';
import { defaultData, exampleFlow, newId } from './defaults';
import type { GraphState } from './engine/graph';

export interface RunStatus {
  running: boolean;
  done: number;
  total: number;
  error?: string;
  /** JSON of the node data at the last run, to flag edits since then */
  signature?: string;
}

interface Store {
  nodes: Node[];
  edges: Edge[];
  records: Record<string, ResponseRecord[]>;
  evalRuns: Record<string, EvalRun[]>;
  status: Record<string, RunStatus>;
  selectedNode: string | null;
  drilldown: string | null; // evaluator node id whose r69 view is open
  selection: SelectionRecord | null; // r70
  tableFor: string | null; // node whose r71 table is open
  panelSettings: InspectSettings; // r9 for the side panel

  onNodesChange: (c: NodeChangeset<Node>) => void;
  onEdgesChange: (c: EdgeChangeset<Edge>) => void;
  onConnect: (c: Connection) => void;
  addNode: (kind: NodeKind, position: { x: number; y: number }) => string;
  updateData: (id: string, patch: Record<string, unknown>) => void;
  setRecords: (id: string, r: ResponseRecord[]) => void;
  pushEvalRun: (id: string, run: EvalRun) => void;
  setStatus: (id: string, s: Partial<RunStatus>) => void;
  set: (p: Partial<Store>) => void;
  graph: () => GraphState;
  loadFlow: (f: { nodes: Node[]; edges: Edge[]; records?: any; evalRuns?: any }) => void;
}

const STORAGE_KEY = 'system-x-flow-v1';

function initial() {
  try {
    const s = localStorage.getItem(STORAGE_KEY);
    if (s) return JSON.parse(s);
  } catch {
    /* ignore */
  }
  return { ...exampleFlow(), records: {}, evalRuns: {} };
}

const init = initial();

/** one input per target handle: a new connection replaces the old one */
function connect(edges: Edge[], c: Connection): Edge[] {
  const kept = edges.filter((e) => !(e.target === c.target && (e.targetHandle ?? 'in') === (c.targetHandle ?? 'in')));
  return addEdge({ ...c, id: newId('e') }, kept);
}

export const useStore = create<Store>((set, get) => ({
  nodes: init.nodes,
  edges: init.edges,
  records: init.records ?? {},
  evalRuns: init.evalRuns ?? {},
  status: {},
  selectedNode: null,
  drilldown: null,
  selection: null,
  tableFor: null,
  panelSettings: { layout: 'grouped', groupBy: '', filter: '' },

  onNodesChange: (c) => set({ nodes: c.applyTo(get().nodes) }),
  onEdgesChange: (c) => set({ edges: c.applyTo(get().edges) }),
  onConnect: (c) => set({ edges: connect(get().edges, c) }),
  addNode: (kind, position) => {
    const id = newId(kind);
    set({ nodes: [...get().nodes, { id, type: kind, position, data: defaultData(kind) }] });
    return id;
  },
  updateData: (id, patch) => set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)) }),
  setRecords: (id, r) => set({ records: { ...get().records, [id]: r } }),
  pushEvalRun: (id, run) => set({ evalRuns: { ...get().evalRuns, [id]: [...(get().evalRuns[id] ?? []), run].slice(-10) } }),
  setStatus: (id, s) => set({ status: { ...get().status, [id]: { ...{ running: false, done: 0, total: 0 }, ...get().status[id], ...s } } }),
  set: (p) => set(p),
  graph: () => {
    const { nodes, edges, records, evalRuns } = get();
    return { nodes, edges, records, evalRuns };
  },
  loadFlow: (f) =>
    set({ nodes: f.nodes, edges: f.edges, records: f.records ?? {}, evalRuns: f.evalRuns ?? {}, status: {}, selection: null, selectedNode: null }),
}));

// autosave (debounced)
let t: ReturnType<typeof setTimeout> | undefined;
useStore.subscribe((s) => {
  clearTimeout(t);
  t = setTimeout(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ nodes: s.nodes.map((n) => ({ ...n, selected: false })), edges: s.edges, records: s.records, evalRuns: s.evalRuns }),
      );
    } catch {
      /* quota */
    }
  }, 400);
});

export const resetToExample = () => useStore.getState().loadFlow({ ...exampleFlow(), records: {}, evalRuns: {} });

// exposed for the smoke test (scripts/e2e.mjs) and for debugging from the console
(globalThis as any).sysx = { useStore };
