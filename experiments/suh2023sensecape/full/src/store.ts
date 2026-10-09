/**
 * Application state: canvases (canvas_N), their layout (canvas_layout),
 * the hierarchy (parent links), and the clipboard (copied_subgraph).
 * All [tool modify] steps on canvases and the hierarchy live here.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  addEdge as rfAddEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type NodeChange,
  type XYPosition,
} from '@xyflow/react';
import type { AppNode, Canvas, Clipboard } from './types';
import { descendants, rootOf } from './hierarchy';

export const uid = (p = 'n') => `${p}_${Math.random().toString(36).slice(2, 10)}`;

export const NODE_WIDTH: Record<string, number> = { text: 240, response: 440, questions: 380, group: 300 };

let lastCreated = 0;
const monotonicNow = () => (lastCreated = Math.max(Date.now(), lastCreated + 1));

function newCanvas(topic: string, parentId: string | null, seedTopicNode: boolean): Canvas {
  const nodes: AppNode[] = seedTopicNode
    ? [{ id: uid(), type: 'text', position: { x: 0, y: 0 }, data: { text: topic, origin: 'topic' } }]
    : [];
  return { id: uid('c'), topic, parentId, nodes, edges: [], createdAt: monotonicNow() };
}

interface State {
  canvases: Record<string, Canvas>;
  activeCanvasId: string;
  clipboard: Clipboard | null;

  setActive(id: string): void;
  updateCanvas(id: string, fn: (c: Canvas) => Canvas): void;

  // canvas-level
  onNodesChange(canvasId: string, changes: NodeChange<AppNode>[]): void;
  onEdgesChange(canvasId: string, changes: EdgeChange[]): void;
  onConnect(canvasId: string, c: Connection): void;
  addNodes(canvasId: string, nodes: AppNode[], edges?: Edge[]): void;
  removeNode(canvasId: string, nodeId: string): void;
  updateNodeData<T extends AppNode>(canvasId: string, nodeId: string, fn: (d: T['data']) => T['data']): void;
  setTopic(canvasId: string, topic: string, status?: Canvas['topicStatus']): void;
  groupNodes(canvasId: string, nodeIds: string[]): void;
  ungroup(canvasId: string, groupId: string): void;
  copy(canvasId: string, nodeIds: string[]): number;
  paste(canvasId: string, at: XYPosition): string[];

  // hierarchy-level
  createChildCanvas(parentId: string, topic: string, seed: boolean): string;
  createBroadTopic(canvasId: string, topic: string): string;
  createIndependent(topic: string): string;
  connectHierarchies(rootIds: string[], topic: string): string;
  deleteBranch(canvasId: string): void;
}

const first = newCanvas('Untitled canvas', null, false);

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      canvases: { [first.id]: first },
      activeCanvasId: first.id,
      clipboard: null,

      setActive: (id) => set({ activeCanvasId: id }),

      updateCanvas: (id, fn) =>
        set((s) => (s.canvases[id] ? { canvases: { ...s.canvases, [id]: fn(s.canvases[id]) } } : s)),

      onNodesChange: (cid, changes) =>
        get().updateCanvas(cid, (c) => ({ ...c, nodes: applyNodeChanges(changes, c.nodes) })),

      onEdgesChange: (cid, changes) =>
        get().updateCanvas(cid, (c) => ({ ...c, edges: applyEdgeChanges(changes, c.edges) })),

      // Process 13: connect nodes with edges.
      onConnect: (cid, conn) =>
        get().updateCanvas(cid, (c) => ({ ...c, edges: rfAddEdge({ ...conn, id: uid('e') }, c.edges) })),

      addNodes: (cid, nodes, edges = []) =>
        get().updateCanvas(cid, (c) => ({ ...c, nodes: [...c.nodes, ...nodes], edges: [...c.edges, ...edges] })),

      removeNode: (cid, nodeId) =>
        get().updateCanvas(cid, (c) => ({
          ...c,
          nodes: c.nodes.filter((n) => n.id !== nodeId),
          edges: c.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
        })),

      updateNodeData: (cid, nodeId, fn) =>
        get().updateCanvas(cid, (c) => ({
          ...c,
          nodes: c.nodes.map((n) => (n.id === nodeId ? ({ ...n, data: fn(n.data as never) } as AppNode) : n)),
        })),

      // Process 14 [tool assign]
      setTopic: (cid, topic, status = 'done') =>
        get().updateCanvas(cid, (c) => ({ ...c, topic, topicStatus: status })),

      // Process 13: group related nodes.
      groupNodes: (cid, nodeIds) =>
        get().updateCanvas(cid, (c) => {
          const members = c.nodes.filter((n) => nodeIds.includes(n.id) && n.type !== 'group' && !n.parentId);
          if (members.length < 1) return c;
          const pad = 30;
          const w = (n: AppNode) => n.measured?.width ?? NODE_WIDTH[n.type ?? 'text'];
          const h = (n: AppNode) => n.measured?.height ?? 80;
          const minX = Math.min(...members.map((n) => n.position.x)) - pad;
          const minY = Math.min(...members.map((n) => n.position.y)) - pad - 24;
          const maxX = Math.max(...members.map((n) => n.position.x + w(n))) + pad;
          const maxY = Math.max(...members.map((n) => n.position.y + h(n))) + pad;
          const gid = uid('g');
          const group: AppNode = {
            id: gid,
            type: 'group',
            position: { x: minX, y: minY },
            style: { width: maxX - minX, height: maxY - minY },
            data: { label: 'Group' },
          };
          const ids = new Set(members.map((m) => m.id));
          const rest = c.nodes.filter((n) => !ids.has(n.id));
          const moved = members.map(
            (n) =>
              ({
                ...n,
                parentId: gid,
                selected: false,
                position: { x: n.position.x - minX, y: n.position.y - minY },
              }) as AppNode,
          );
          // Parents must precede children.
          return { ...c, nodes: [group, ...rest, ...moved] };
        }),

      ungroup: (cid, gid) =>
        get().updateCanvas(cid, (c) => {
          const g = c.nodes.find((n) => n.id === gid);
          if (!g) return c;
          return {
            ...c,
            nodes: c.nodes
              .filter((n) => n.id !== gid)
              .map((n) =>
                n.parentId === gid
                  ? ({
                      ...n,
                      parentId: undefined,
                      position: { x: n.position.x + g.position.x, y: n.position.y + g.position.y },
                    } as AppNode)
                  : n,
              ),
          };
        }),

      // Process 21 [tool extract]: transfer_selection -> copied_subgraph (nodes + internal edges).
      copy: (cid, nodeIds) => {
        const c = get().canvases[cid];
        if (!c) return 0;
        const ids = new Set(nodeIds);
        // Include children of selected groups.
        c.nodes.forEach((n) => n.parentId && ids.has(n.parentId) && ids.add(n.id));
        const nodes = c.nodes.filter((n) => ids.has(n.id));
        if (!nodes.length) return 0;
        const edges = c.edges.filter((e) => ids.has(e.source) && ids.has(e.target));
        set({ clipboard: JSON.parse(JSON.stringify({ nodes, edges })) });
        return nodes.length;
      },

      // Process 21 [tool compose]: copied_subgraph + paste_location -> child_canvas (structure preserved).
      paste: (cid, at) => {
        const clip = get().clipboard;
        if (!clip) return [];
        const top = clip.nodes.filter((n) => !n.parentId || !clip.nodes.some((m) => m.id === n.parentId));
        const minX = Math.min(...top.map((n) => n.position.x));
        const minY = Math.min(...top.map((n) => n.position.y));
        const idMap = new Map(clip.nodes.map((n) => [n.id, uid()]));
        const nodes = clip.nodes.map((n) => {
          const isTop = top.includes(n);
          return {
            ...n,
            id: idMap.get(n.id)!,
            parentId: n.parentId && idMap.get(n.parentId),
            selected: true,
            position: isTop ? { x: at.x + n.position.x - minX, y: at.y + n.position.y - minY } : n.position,
            data: { ...n.data, status: n.data.status === 'loading' ? 'error' : n.data.status },
          } as AppNode;
        });
        const edges = clip.edges.map((e) => ({
          ...e,
          id: uid('e'),
          source: idMap.get(e.source)!,
          target: idMap.get(e.target)!,
        }));
        get().updateCanvas(cid, (c) => ({
          ...c,
          nodes: [...c.nodes.map((n) => ({ ...n, selected: false }) as AppNode), ...nodes],
          edges: [...c.edges, ...edges],
        }));
        return nodes.map((n) => n.id);
      },

      // Processes 15, 16, 17: child canvas connected to a parent.
      createChildCanvas: (parentId, topic, seed) => {
        const c = newCanvas(topic, parentId, seed);
        set((s) => ({ canvases: { ...s.canvases, [c.id]: c } }));
        return c.id;
      },

      // Process 18: higher-level canvas above the hierarchy containing `canvasId`.
      createBroadTopic: (canvasId, topic) => {
        const s = get();
        const rootId = rootOf(s.canvases, canvasId);
        const parent = newCanvas(topic, null, true);
        set({
          canvases: {
            ...s.canvases,
            [parent.id]: parent,
            [rootId]: { ...s.canvases[rootId], parentId: parent.id },
          },
        });
        return parent.id;
      },

      // Process 19: independent hierarchy.
      createIndependent: (topic) => {
        const c = newCanvas(topic, null, true);
        set((s) => ({ canvases: { ...s.canvases, [c.id]: c } }));
        return c.id;
      },

      // Process 20: common parent above several independent hierarchies.
      connectHierarchies: (rootIds, topic) => {
        const s = get();
        const parent = newCanvas(topic, null, true);
        const canvases = { ...s.canvases, [parent.id]: parent };
        for (const id of rootIds) if (canvases[id]) canvases[id] = { ...canvases[id], parentId: parent.id };
        set({ canvases });
        return parent.id;
      },

      // Process 22: prune a canvas and its whole branch.
      deleteBranch: (canvasId) => {
        const s = get();
        const gone = new Set(descendants(s.canvases, canvasId));
        const parentId = s.canvases[canvasId]?.parentId ?? null;
        const canvases: Record<string, Canvas> = {};
        for (const [id, c] of Object.entries(s.canvases)) {
          if (gone.has(id)) continue;
          // Portals into deleted canvases become ordinary nodes again.
          canvases[id] = {
            ...c,
            nodes: c.nodes.map((n) =>
              n.data.portalTo && gone.has(n.data.portalTo as string)
                ? ({ ...n, data: { ...n.data, portalTo: undefined } } as AppNode)
                : n,
            ),
          };
        }
        if (!Object.keys(canvases).length) {
          const fresh = newCanvas('Untitled canvas', null, false);
          canvases[fresh.id] = fresh;
        }
        const active = gone.has(s.activeCanvasId)
          ? parentId && canvases[parentId]
            ? parentId
            : Object.keys(canvases)[0]
          : s.activeCanvasId;
        set({ canvases, activeCanvasId: active });
      },
    }),
    {
      name: 'system-x-workspace',
      version: 1,
      partialize: (s) => ({ canvases: s.canvases, activeCanvasId: s.activeCanvasId, clipboard: s.clipboard }),
      // Loading states cannot survive a reload; mark them as errors so they can be retried.
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        for (const c of Object.values(state.canvases)) {
          if (c.topicStatus === 'loading') c.topicStatus = 'done';
          c.nodes = c.nodes.map((n) => {
            const d = { ...n.data } as Record<string, unknown>;
            if (d.status === 'loading') {
              d.status = 'error';
              d.error = 'Interrupted by reload';
            }
            if (Array.isArray(d.turns))
              d.turns = (d.turns as { status: string; abstractionStatus?: string }[]).map((t) => ({
                ...t,
                status: t.status === 'loading' ? 'error' : t.status,
                abstractionStatus: t.abstractionStatus === 'loading' ? 'error' : t.abstractionStatus,
              }));
            return { ...n, data: d } as AppNode;
          });
        }
      },
    },
  ),
);

export const activeCanvas = (s: State) => s.canvases[s.activeCanvasId];
