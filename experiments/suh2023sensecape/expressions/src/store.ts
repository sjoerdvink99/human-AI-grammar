// Application state: canvases (artifact graph), hierarchy (parentId links), clipboard, semantic level mode.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { addEdge as rfAddEdge, applyEdgeChanges, applyNodeChanges, type Connection, type Edge, type EdgeChange, type NodeChange, type Viewport, type XYPosition } from '@xyflow/react';
import type { Canvas, CanvasNode, Clipboard, LevelMode, NodeData } from './types';
import { branchIds, newId, pasteSubgraph } from './tools';

type State = {
  canvases: Record<string, Canvas>;
  activeId: string;
  clipboard: Clipboard | null;
  levelMode: LevelMode;
};

type Actions = {
  setActive: (id: string) => void;
  setLevelMode: (m: LevelMode) => void;
  onNodesChange: (canvasId: string, changes: NodeChange<CanvasNode>[]) => void;
  onEdgesChange: (canvasId: string, changes: EdgeChange[]) => void;
  onConnect: (canvasId: string, c: Connection) => void;
  saveViewport: (canvasId: string, v: Viewport) => void;
  addNode: (canvasId: string, position: XYPosition, data: Partial<NodeData>, select?: boolean) => string;
  updateNodeData: (canvasId: string, nodeId: string, patch: Partial<NodeData> | ((d: NodeData) => Partial<NodeData>)) => void;
  deleteNode: (canvasId: string, nodeId: string) => void;
  addEdge: (canvasId: string, source: string, target: string, label?: string) => void;
  patchCanvas: (canvasId: string, patch: Partial<Canvas>) => void;
  createCanvas: (opts: { topic: string; topicSource: Canvas['topicSource']; parentId: string | null; seedText?: string }) => string;
  setParent: (canvasId: string, parentId: string | null) => void;
  deleteBranch: (canvasId: string) => void;
  setClipboard: (c: Clipboard | null) => void;
  paste: (canvasId: string, at: XYPosition) => void;
  reset: () => void;
};

const makeNode = (position: XYPosition, data: Partial<NodeData>, selected = false): CanvasNode => ({
  id: newId('n'),
  type: 'text',
  position,
  selected,
  data: { text: '', origin: 'user', thread: [], ...data },
});

const makeCanvas = (topic: string, topicSource: Canvas['topicSource'], parentId: string | null, seedText?: string): Canvas => ({
  id: newId('c'),
  topic,
  topicSource,
  parentId,
  nodes: [makeNode({ x: 0, y: 0 }, { text: seedText ?? '' })],
  edges: [],
  createdAt: Date.now(),
});

const initial = (): State => {
  const c = makeCanvas('Untitled canvas', 'none', null);
  return { canvases: { [c.id]: c }, activeId: c.id, clipboard: null, levelMode: 'auto' };
};

export const useStore = create<State & Actions>()(
  persist(
    (set, get) => {
      const mapCanvas = (id: string, f: (c: Canvas) => Canvas) =>
        set((s) => (s.canvases[id] ? { canvases: { ...s.canvases, [id]: f(s.canvases[id]) } } : s));

      return {
        ...initial(),
        setActive: (id) => set({ activeId: id }),
        setLevelMode: (levelMode) => set({ levelMode }),
        onNodesChange: (cid, changes) => mapCanvas(cid, (c) => ({ ...c, nodes: applyNodeChanges(changes, c.nodes) })),
        onEdgesChange: (cid, changes) => mapCanvas(cid, (c) => ({ ...c, edges: applyEdgeChanges(changes, c.edges) })),
        onConnect: (cid, conn) => mapCanvas(cid, (c) => ({ ...c, edges: rfAddEdge({ ...conn, id: newId('e') }, c.edges) })),
        saveViewport: (cid, viewport) => mapCanvas(cid, (c) => ({ ...c, viewport })),
        addNode: (cid, position, data, select = false) => {
          const n = makeNode(position, data, select);
          mapCanvas(cid, (c) => ({
            ...c,
            nodes: [...(select ? c.nodes.map((x) => ({ ...x, selected: false })) : c.nodes), n],
          }));
          return n.id;
        },
        updateNodeData: (cid, nid, patch) =>
          mapCanvas(cid, (c) => ({
            ...c,
            nodes: c.nodes.map((n) => (n.id === nid ? { ...n, data: { ...n.data, ...(typeof patch === 'function' ? patch(n.data) : patch) } } : n)),
          })),
        deleteNode: (cid, nid) =>
          mapCanvas(cid, (c) => ({ ...c, nodes: c.nodes.filter((n) => n.id !== nid), edges: c.edges.filter((e) => e.source !== nid && e.target !== nid) })),
        addEdge: (cid, source, target, label) =>
          mapCanvas(cid, (c) => ({ ...c, edges: [...c.edges, { id: newId('e'), source, target, label } as Edge] })),
        patchCanvas: (cid, patch) => mapCanvas(cid, (c) => ({ ...c, ...patch })),
        createCanvas: ({ topic, topicSource, parentId, seedText }) => {
          const c = makeCanvas(topic, topicSource, parentId, seedText);
          set((s) => ({ canvases: { ...s.canvases, [c.id]: c } }));
          return c.id;
        },
        setParent: (cid, parentId) => mapCanvas(cid, (c) => ({ ...c, parentId })),
        deleteBranch: (cid) =>
          set((s) => {
            const gone = new Set(branchIds(s.canvases, cid));
            const canvases = Object.fromEntries(
              Object.entries(s.canvases)
                .filter(([id]) => !gone.has(id))
                .map(([id, c]) => [id, { ...c, nodes: c.nodes.map((n) => (n.data.childCanvasId && gone.has(n.data.childCanvasId) ? { ...n, data: { ...n.data, childCanvasId: undefined } } : n)) }]),
            );
            if (!Object.keys(canvases).length) return initial();
            const activeId = gone.has(s.activeId) ? (s.canvases[cid].parentId && canvases[s.canvases[cid].parentId!] ? s.canvases[cid].parentId! : Object.keys(canvases)[0]) : s.activeId;
            return { canvases, activeId };
          }),
        setClipboard: (clipboard) => set({ clipboard }),
        paste: (cid, at) => {
          const clip = get().clipboard;
          if (!clip) return;
          const add = pasteSubgraph(clip, at);
          mapCanvas(cid, (c) => ({ ...c, nodes: [...c.nodes.map((n) => ({ ...n, selected: false })), ...add.nodes], edges: [...c.edges, ...add.edges] }));
        },
        reset: () => set(initial()),
      };
    },
    {
      name: 'system-x-workspace',
      partialize: (s) => ({ canvases: s.canvases, activeId: s.activeId, levelMode: s.levelMode, clipboard: s.clipboard }),
      // Model calls do not survive a reload: mark anything left "in progress" as interrupted.
      merge: (persisted, current) => {
        const p = persisted as State | undefined;
        if (!p?.canvases || !p.canvases[p.activeId]) return current;
        for (const c of Object.values(p.canvases)) {
          c.topicBusy = false;
          for (const n of c.nodes) {
            if (n.data.busy) { n.data.busy = null; n.data.error = 'Interrupted by reload — try again.'; }
            for (const ex of n.data.thread) {
              if (ex.status === 'loading') { ex.status = 'error'; ex.error = 'Interrupted by reload.'; }
              if (ex.abstractions?.status === 'loading') ex.abstractions = { status: 'error', error: 'Interrupted by reload.' };
            }
          }
        }
        return { ...current, ...p };
      },
    },
  ),
);

export const canvasOf = (id: string) => useStore.getState().canvases[id];
export const nodeOf = (cid: string, nid: string) => canvasOf(cid)?.nodes.find((n) => n.id === nid);
