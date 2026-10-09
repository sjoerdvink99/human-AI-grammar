// Application state: corpus_1 and pipeline_1 (the node-link graph of components with their settings).
import { addEdge, type Connection, type Edge, type EdgeChangeset, type NodeChangeset } from '@xyflow/react';
import { create } from 'zustand';
import type { Corpus, SavedPipeline } from '../shared/types';
import { ACCEPTS, DEFAULT_SETTINGS, LABELS, type ComponentType, type NodeData, type PNode } from './types';

interface State {
  corpus: Corpus | null;
  nodes: PNode[];
  edges: Edge[];
  toast: string | null;
  setCorpus(c: Corpus | null): void;
  addNode(type: ComponentType, position: { x: number; y: number }): string;
  updateData(id: string, patch: Partial<NodeData>): void;
  updateSettings(id: string, patch: Record<string, unknown>): void;
  onNodesChange(c: NodeChangeset<PNode>): void;
  onEdgesChange(c: EdgeChangeset<Edge>): void;
  onConnect(c: Connection): void;
  isValidConnection(c: Connection | Edge): boolean;
  toSaved(name: string): SavedPipeline;
  restore(p: SavedPipeline, corpus: Corpus | null): void;
  clear(): void;
  notify(msg: string | null): void;
}

let counter = 1;
const newId = (type: string) => `${type}-${Date.now().toString(36)}-${counter++}`;

export const useStore = create<State>((set, get) => ({
  corpus: null,
  nodes: [],
  edges: [],
  toast: null,
  setCorpus: (corpus) => set({ corpus }),
  addNode(type, position) {
    const id = newId(type);
    const sameType = get().nodes.filter((n) => n.type === type).length;
    const node: PNode = {
      id, type, position,
      data: { label: `${LABELS[type]}${sameType ? ' ' + (sameType + 1) : ''}`, settings: structuredClone(DEFAULT_SETTINGS[type]), run: { status: 'idle' } },
    };
    set({ nodes: [...get().nodes, node] });
    return id;
  },
  updateData: (id, patch) => set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)) }),
  updateSettings: (id, patch) =>
    set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, settings: { ...n.data.settings, ...patch } } } : n)) }),
  onNodesChange: (c) => set({ nodes: c.applyTo(get().nodes) }),
  onEdgesChange: (c) => set({ edges: c.applyTo(get().edges) }),
  onConnect(c) {
    if (!get().isValidConnection(c)) return;
    // one input per component: a new link replaces the old one
    const edges = get().edges.filter((e) => e.target !== c.target);
    set({ edges: addEdge({ ...c, id: `e-${c.source}-${c.target}`, animated: false }, edges) });
  },
  isValidConnection(c) {
    const src = get().nodes.find((n) => n.id === c.source);
    const tgt = get().nodes.find((n) => n.id === c.target);
    return !!src && !!tgt && src.id !== tgt.id && ACCEPTS[tgt.type as ComponentType].includes(src.type as ComponentType);
  },
  toSaved(name) {
    const { nodes, edges, corpus } = get();
    return {
      version: 1, name, savedAt: new Date().toISOString(), corpusId: corpus?.id ?? null,
      nodes: nodes.map((n) => ({ id: n.id, type: n.type!, position: n.position, settings: { ...n.data.settings, label: n.data.label } })),
      edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target })),
    };
  },
  restore(p, corpus) {
    const nodes: PNode[] = p.nodes.map((n) => {
      const { label, ...settings } = n.settings as Record<string, unknown>;
      const type = n.type as ComponentType;
      return {
        id: n.id, type, position: n.position,
        data: { label: String(label ?? LABELS[type]), settings: { ...DEFAULT_SETTINGS[type], ...settings }, run: { status: 'idle' } },
      };
    });
    set({ nodes, edges: p.edges.map((e) => ({ ...e })), corpus });
  },
  clear: () => set({ nodes: [], edges: [] }),
  notify: (toast) => set({ toast }),
}));
