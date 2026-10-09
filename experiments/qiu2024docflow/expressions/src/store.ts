import { addEdge, type Connection, type Edge, type EdgeChangeset, type Node, type NodeChangeset } from '@xyflow/react';
import { create } from 'zustand';
import { KIND_INFO } from './defaults';
import type { Corpus, NodeKind, NodeStatus, PipelineNodeData } from './types';

export interface AppState {
  corpus: Corpus | null; // corpus_1
  nodes: Node<PipelineNodeData>[]; // pipeline_1 (nodes)
  edges: Edge[]; // pipeline_1 (links)
  outputs: Record<string, unknown>;
  status: Record<string, NodeStatus>;
  selectedId: string | null;

  setCorpus(c: Corpus | null): void;
  onNodesChange(c: NodeChangeset<Node<PipelineNodeData>>): void;
  onEdgesChange(c: EdgeChangeset<Edge>): void;
  connect(c: Connection): void;
  addNode(n: Node<PipelineNodeData>): void;
  setPipeline(nodes: Node<PipelineNodeData>[], edges: Edge[]): void;
  updateSettings(id: string, patch: Record<string, unknown>): void;
  setOutput(id: string, out: unknown): void;
  setStatus(id: string, s: NodeStatus): void;
  select(id: string | null): void;
}

export const useApp = create<AppState>((set, get) => ({
  corpus: null,
  nodes: [],
  edges: [],
  outputs: {},
  status: {},
  selectedId: null,

  setCorpus: (corpus) => set({ corpus, outputs: {}, status: {} }),
  onNodesChange: (changes) => set({ nodes: changes.applyTo(get().nodes) }),
  onEdgesChange: (changes) => set({ edges: changes.applyTo(get().edges) }),
  connect: (c) => {
    if (!isValidConnection(get().nodes, c)) return;
    set({ edges: addEdge({ ...c, id: `${c.source}->${c.target}` }, get().edges) });
  },
  addNode: (n) => set({ nodes: [...get().nodes, n], selectedId: n.id }),
  setPipeline: (nodes, edges) => set({ nodes, edges, outputs: {}, status: {}, selectedId: null }),
  updateSettings: (id, patch) =>
    set({
      nodes: get().nodes.map((n) =>
        n.id === id ? { ...n, data: { ...n.data, settings: { ...n.data.settings, ...patch } as never } } : n,
      ),
    }),
  setOutput: (id, out) => set({ outputs: { ...get().outputs, [id]: out } }),
  setStatus: (id, s) => set({ status: { ...get().status, [id]: s } }),
  select: (selectedId) => set({ selectedId }),
}));

export function isValidConnection(nodes: Node<PipelineNodeData>[], c: { source: string | null; target: string | null }) {
  const s = nodes.find((n) => n.id === c.source);
  const t = nodes.find((n) => n.id === c.target);
  if (!s || !t) return false;
  return KIND_INFO[t.data.kind].inputs.includes(s.data.kind);
}

/** Find the nearest upstream node (following edges backwards) of one of the given kinds. */
export function upstream(nodeId: string, kinds: NodeKind[]): Node<PipelineNodeData> | null {
  const { nodes, edges } = useApp.getState();
  const seen = new Set<string>();
  let frontier = [nodeId];
  while (frontier.length) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const e of edges.filter((e) => e.target === id)) {
        if (seen.has(e.source)) continue;
        seen.add(e.source);
        const n = nodes.find((n) => n.id === e.source);
        if (n && kinds.includes(n.data.kind)) return n;
        next.push(e.source);
      }
    }
    frontier = next;
  }
  return null;
}

export function outputOf<T>(id: string | undefined | null): T | undefined {
  return id ? (useApp.getState().outputs[id] as T | undefined) : undefined;
}
