import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api, type ConceptAction } from './api';
import * as T from './tools';
import type { Canvas, CNode, HNode, Level, ThreadTurn, XY } from './types';

type Subgraph = ReturnType<typeof T.extractSubgraph>;

interface State {
  canvases: Record<string, Canvas>; // r1, r36, r41, … keyed by canvas id
  hierarchy: HNode[]; // r33
  activeId: string;
  threads: Record<string, ThreadTurn[]>; // P6 rounds per answer node
  splitChildId: string | null; // P21: child canvas shown next to the active one
  clipboard: Subgraph | null; // P21: r53, waiting for a drop position r54
  lastTopLevelId: string | null; // P19 → P20
  hierarchySelection: string | null; // r39 / r42 / r55

  // canvas-level
  setActive: (id: string) => void;
  patchCanvas: (id: string, fn: (c: Canvas) => Canvas) => void;
  addText: (text: string, kind: 'prompt' | 'note', at?: XY) => void; // P1
  ask: (nodeId: string) => Promise<void>; // P2 (+P7)
  elaborate: (nodeId: string) => Promise<void>; // P3
  subtopics: (nodeId: string) => Promise<void>; // P4
  questions: (nodeId: string) => Promise<void>; // P5
  followup: (nodeId: string, instruction: string) => Promise<void>; // P6
  computeLevels: (canvasId: string, nodeId: string) => Promise<void>; // P7
  setDetail: (n: number) => void; // P8
  setLevelOverride: (nodeId: string, level: Level | null) => void; // P9
  extractConcept: (sourceId: string, span: string) => void; // P10
  conceptAction: (nodeId: string, action: ConceptAction) => Promise<void>; // P11
  moveNodes: (canvasId: string, positions: Record<string, XY>) => void; // P12
  editNode: (nodeId: string, text: string) => void; // P13
  deleteNodes: (canvasId: string, ids: string[]) => void; // P13
  connect: (canvasId: string, source: string, target: string) => void; // P13
  suggestTitle: () => Promise<void>; // P14
  titleStatus: 'idle' | 'pending' | 'error';
  diveIn: (nodeId: string) => Promise<void>; // P15
  retry: (canvasId: string, nodeId: string) => void;

  // hierarchy
  selectHierarchy: (id: string | null) => void;
  addChildCanvas: (parentId: string, topic: string) => void; // P16
  suggestBroader: (id: string) => Promise<void>; // P17
  broaderStatus: 'idle' | 'pending' | 'error';
  addRootCanvas: (topic: string) => void; // P18
  addTopLevel: (topic: string) => void; // P19
  addUnderTopLevel: (topic: string) => void; // P20
  deleteCanvas: (id: string) => void; // P22

  // split view / P21
  setSplit: (childId: string | null) => void;
  copySelection: (ids: string[]) => void;
  dropClipboard: (at: XY) => void;
  cancelClipboard: () => void;

  reset: () => void;
}

function initial() {
  const c = T.emptyCanvas('Untitled canvas');
  return {
    canvases: { [c.id]: c },
    hierarchy: [{ id: c.id, parentId: null }] as HNode[],
    activeId: c.id,
    threads: {},
    splitChildId: null,
    clipboard: null,
    lastTopLevelId: null,
    hierarchySelection: null,
    titleStatus: 'idle' as const,
    broaderStatus: 'idle' as const,
  };
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const useStore = create<State>()(
  persist(
    (set, get) => {
      const patch = (id: string, fn: (c: Canvas) => Canvas) =>
        set((s) => (s.canvases[id] ? { canvases: { ...s.canvases, [id]: fn(s.canvases[id]) } } : {}));
      const active = () => get().canvases[get().activeId];
      const findCanvasOf = (nodeId: string) =>
        Object.values(get().canvases).find((c) => c.nodes.some((n) => n.id === nodeId));
      const node = (c: Canvas, id: string) => c.nodes.find((n) => n.id === id);

      /** Shared shape of the single-text generative steps (P2, P3, P11). */
      async function generateText(
        canvasId: string,
        placeholderId: string,
        call: () => Promise<{ text: string }>,
        after?: () => void,
      ) {
        try {
          const { text } = await call();
          if (!text.trim()) throw new Error('Model returned empty text');
          patch(canvasId, (c) =>
            T.settleNode(T.updateNode(c, placeholderId, { text, status: undefined, error: undefined }), placeholderId),
          );
          after?.();
        } catch (e) {
          patch(canvasId, (c) => T.updateNode(c, placeholderId, { status: 'error', error: errMsg(e) }));
        }
      }

      /** Shared shape of the list generative steps (P4, P5, P15). */
      async function generateList(
        canvasId: string,
        placeholderId: string,
        kind: CNode['kind'],
        origin: CNode['origin'],
        call: () => Promise<{ items: string[] }>,
      ) {
        try {
          const { items } = await call();
          patch(canvasId, (c) => T.expandPlaceholder(c, placeholderId, kind, items, origin));
        } catch (e) {
          patch(canvasId, (c) => T.updateNode(c, placeholderId, { status: 'error', error: errMsg(e) }));
        }
      }

      function placeholder(canvasId: string, parentId: string, n: Omit<CNode, 'id'>, label?: string): string {
        let id = '';
        patch(canvasId, (c) => {
          const r = T.addChildNodes(c, parentId, [{ ...n, status: 'pending' }], label);
          id = r.ids[0];
          return r.canvas;
        });
        return id;
      }

      const runners = {
        answer(canvasId: string, sourceId: string, phId: string) {
          const c = get().canvases[canvasId];
          const prompt = T.extractPrompt(c, sourceId); // r4
          const context = T.ancestorContext(c, sourceId);
          return generateText(canvasId, phId, () => api.answer({ prompt, context }), () =>
            get().computeLevels(canvasId, phId),
          );
        },
        elaborate(canvasId: string, sourceId: string, phId: string) {
          const c = get().canvases[canvasId];
          const text = node(c, sourceId)?.text ?? '';
          return generateText(canvasId, phId, () => api.elaborate({ text, context: T.ancestorContext(c, sourceId) }));
        },
        concept(canvasId: string, sourceId: string, phId: string, action: ConceptAction) {
          const c = get().canvases[canvasId];
          const concept = node(c, sourceId)?.text ?? '';
          const srcEdge = c.edges.find((e) => e.target === sourceId);
          const source = srcEdge ? node(c, srcEdge.source)?.text : undefined;
          return generateText(canvasId, phId, () => api.concept({ concept, action, source }));
        },
        subtopic(canvasId: string, sourceId: string, phId: string) {
          const c = get().canvases[canvasId];
          const text = node(c, sourceId)?.text ?? '';
          return generateList(canvasId, phId, 'subtopic', 'subtopic', () =>
            api.subtopics({ text, context: T.ancestorContext(c, sourceId) }),
          );
        },
        question(canvasId: string, sourceId: string, phId: string) {
          const c = get().canvases[canvasId];
          const text = node(c, sourceId)?.text ?? '';
          return generateList(canvasId, phId, 'question', 'question', () =>
            api.questions({ text, context: T.ancestorContext(c, sourceId) }),
          );
        },
      };

      return {
        ...initial(),

        setActive: (id) => set({ activeId: id, splitChildId: null, clipboard: null }),
        patchCanvas: patch,

        // P1: (r1_1) -> [human specify] r2 -> [tool modify] -> r1_2
        addText: (text, kind, at) => {
          const t = text.trim();
          if (!t) return;
          patch(get().activeId, (c) => T.addTextNode(c, t, kind, at).canvas);
        },

        // P2: select node (r3) -> extract r4 -> model_1 r5 -> modify r1 ; then P7
        ask: async (nodeId) => {
          const c = findCanvasOf(nodeId);
          if (!c) return;
          const ph = placeholder(c.id, nodeId, { kind: 'response', text: '', origin: 'answer' });
          await runners.answer(c.id, nodeId, ph);
        },

        // P3
        elaborate: async (nodeId) => {
          const c = findCanvasOf(nodeId);
          if (!c) return;
          const ph = placeholder(c.id, nodeId, { kind: 'response', text: '', origin: 'elaborate' }, 'elaborate');
          await runners.elaborate(c.id, nodeId, ph);
        },

        // P4
        subtopics: async (nodeId) => {
          const c = findCanvasOf(nodeId);
          if (!c) return;
          const ph = placeholder(c.id, nodeId, { kind: 'subtopic', text: '', origin: 'subtopic' }, 'subtopic');
          await runners.subtopic(c.id, nodeId, ph);
        },

        // P5
        questions: async (nodeId) => {
          const c = findCanvasOf(nodeId);
          if (!c) return;
          const ph = placeholder(c.id, nodeId, { kind: 'question', text: '', origin: 'question' }, 'question');
          await runners.question(c.id, nodeId, ph);
        },

        // P6: loop — each round is kept in threads[nodeId]; the graph (r1_3) and answer (r5_1) are unchanged
        followup: async (nodeId, instruction) => {
          const q = instruction.trim();
          const c = findCanvasOf(nodeId);
          const n = c && node(c, nodeId);
          if (!q || !c || !n) return;
          const prior = (get().threads[nodeId] ?? []).filter((t) => t.a).map((t) => ({ q: t.q, a: t.a! }));
          const qEdge = c.edges.find((e) => e.target === nodeId);
          const question = qEdge ? node(c, qEdge.source)?.text : undefined;
          set((s) => ({ threads: { ...s.threads, [nodeId]: [...(s.threads[nodeId] ?? []), { q, status: 'pending' }] } }));
          const idx = (get().threads[nodeId] ?? []).length - 1;
          const setTurn = (t: Partial<ThreadTurn>) =>
            set((s) => ({
              threads: { ...s.threads, [nodeId]: (s.threads[nodeId] ?? []).map((x, i) => (i === idx ? { ...x, ...t } : x)) },
            }));
          try {
            const { text } = await api.followup({ question, answer: n.text, thread: prior, instruction: q });
            setTurn({ a: text, status: undefined });
          } catch (e) {
            setTurn({ a: errMsg(e), status: 'error' });
          }
        },

        // P7: r5 -> [tool compose] r17* -> [model_2 generate] r18*, r19, r20*
        computeLevels: async (canvasId, nodeId) => {
          const c = get().canvases[canvasId];
          const n = c && node(c, nodeId);
          if (!n) return;
          patch(canvasId, (x) => T.updateNode(x, nodeId, { levelsStatus: 'pending' }));
          try {
            const levels = await api.zoomLevels({ answer: n.text });
            patch(canvasId, (x) => T.updateNode(x, nodeId, { levels, levelsStatus: 'done' }));
          } catch {
            patch(canvasId, (x) => T.updateNode(x, nodeId, { levelsStatus: 'error' }));
          }
        },

        // P8: r21 numeric
        setDetail: (n) => patch(get().activeId, (c) => ({ ...c, detail: n })),
        // P9: r24 categorical
        setLevelOverride: (nodeId, level) => {
          const c = findCanvasOf(nodeId);
          if (c) patch(c.id, (x) => T.updateNode(x, nodeId, { levelOverride: level }));
        },

        // P10
        extractConcept: (sourceId, span) => {
          const c = findCanvasOf(sourceId);
          if (c && span.trim()) patch(c.id, (x) => T.addConceptNode(x, sourceId, span).canvas);
        },

        // P11
        conceptAction: async (nodeId, action) => {
          const c = findCanvasOf(nodeId);
          if (!c) return;
          const ph = placeholder(c.id, nodeId, { kind: 'response', text: '', origin: 'concept', levelOverride: null }, action);
          await runners.concept(c.id, nodeId, ph, action);
        },

        // P12
        moveNodes: (canvasId, positions) => patch(canvasId, (c) => ({ ...c, positions: { ...c.positions, ...positions } })),
        // P13
        editNode: (nodeId, text) => {
          const c = findCanvasOf(nodeId);
          if (c) patch(c.id, (x) => T.updateNode(x, nodeId, { text }));
        },
        deleteNodes: (canvasId, ids) => patch(canvasId, (c) => T.deleteNodes(c, ids)),
        connect: (canvasId, s, t) => patch(canvasId, (c) => T.connect(c, s, t)),

        // P14
        titleStatus: 'idle',
        suggestTitle: async () => {
          const c = active();
          const texts = T.allTexts(c); // r31*
          if (!texts.length) return;
          set({ titleStatus: 'pending' });
          try {
            const { title } = await api.canvasTitle({ texts }); // r32
            patch(c.id, (x) => ({ ...x, title })); // [tool assign]
            set({ titleStatus: 'idle' });
          } catch {
            set({ titleStatus: 'error' });
          }
        },

        // P15
        diveIn: async (nodeId) => {
          const parent = findCanvasOf(nodeId);
          const n = parent && node(parent, nodeId);
          if (!parent || !n) return;
          if (n.childCanvasId && get().canvases[n.childCanvasId]) {
            set({ splitChildId: n.childCanvasId });
            return;
          }
          const topic = n.text.trim(); // r35
          const title = topic.length > 60 ? topic.slice(0, 57) + '…' : topic;
          let child = T.emptyCanvas(title); // r36
          const root = T.addTextNode(child, topic, 'topic', { x: 0, y: 0 });
          child = { ...root.canvas, nodes: root.canvas.nodes.map((x) => ({ ...x, origin: 'dive' as const })) };
          set((s) => ({
            canvases: {
              ...s.canvases,
              [child.id]: child,
              [parent.id]: T.updateNode(s.canvases[parent.id], nodeId, { childCanvasId: child.id }), // r1_11
            },
            hierarchy: T.addChildCanvas(s.hierarchy, parent.id, child.id), // r33_2
            splitChildId: parent.id === s.activeId ? child.id : s.splitChildId,
          }));
          const ph = placeholder(child.id, root.id, { kind: 'subtopic', text: '', origin: 'subtopic' }, 'subtopic');
          const context = T.ancestorContext(parent, nodeId);
          await generateList(child.id, ph, 'subtopic', 'subtopic', () => api.subtopics({ text: topic, context })); // r37 -> r38* -> r36_2
        },

        retry: (canvasId, nodeId) => {
          const c = get().canvases[canvasId];
          const n = c && node(c, nodeId);
          const edge = c?.edges.find((e) => e.target === nodeId);
          if (!n || !edge) return;
          patch(canvasId, (x) => T.updateNode(x, nodeId, { status: 'pending', error: undefined }));
          const src = edge.source;
          switch (n.origin) {
            case 'answer':
              runners.answer(canvasId, src, nodeId);
              break;
            case 'elaborate':
              runners.elaborate(canvasId, src, nodeId);
              break;
            case 'concept':
              runners.concept(canvasId, src, nodeId, (edge.label as ConceptAction) ?? 'explain');
              break;
            case 'subtopic':
              runners.subtopic(canvasId, src, nodeId);
              break;
            case 'question':
              runners.question(canvasId, src, nodeId);
              break;
          }
        },

        // ---- hierarchy (r33) ----
        selectHierarchy: (id) => set({ hierarchySelection: id }),

        // P16
        addChildCanvas: (parentId, topic) => {
          const t = topic.trim();
          if (!t) return;
          const c = T.emptyCanvas(t); // r41
          set((s) => ({ canvases: { ...s.canvases, [c.id]: c }, hierarchy: T.addChildCanvas(s.hierarchy, parentId, c.id) }));
        },

        // P17
        broaderStatus: 'idle',
        suggestBroader: async (id) => {
          const s = get();
          const me = s.canvases[id];
          if (!me) return;
          const parentId = s.hierarchy.find((h) => h.id === id)?.parentId ?? null;
          const siblings = s.hierarchy
            .filter((h) => h.parentId === parentId && h.id !== id)
            .map((h) => s.canvases[h.id]?.title)
            .filter(Boolean)
            .slice(0, 6);
          set({ broaderStatus: 'pending' });
          try {
            const { topic } = await api.broaderTopic({
              topic: me.title,
              siblings,
              parent: parentId ? s.canvases[parentId]?.title : undefined,
            }); // r44
            const c = T.emptyCanvas(topic); // r45
            set((st) => ({
              canvases: { ...st.canvases, [c.id]: c },
              hierarchy: T.insertParent(st.hierarchy, id, c.id),
              broaderStatus: 'idle',
            }));
          } catch {
            set({ broaderStatus: 'error' });
          }
        },

        // P18
        addRootCanvas: (topic) => {
          const t = topic.trim();
          if (!t) return;
          const c = T.emptyCanvas(t); // r47
          set((s) => ({ canvases: { ...s.canvases, [c.id]: c }, hierarchy: T.addChildCanvas(s.hierarchy, null, c.id) }));
        },

        // P19
        addTopLevel: (topic) => {
          const t = topic.trim();
          if (!t) return;
          const c = T.emptyCanvas(t); // r49
          set((s) => ({
            canvases: { ...s.canvases, [c.id]: c },
            hierarchy: T.wrapRoots(s.hierarchy, c.id),
            lastTopLevelId: c.id,
          }));
        },

        // P20 (continues from P19's r33_6)
        addUnderTopLevel: (topic) => {
          const t = topic.trim();
          const top = get().lastTopLevelId;
          if (!t || !top || !get().canvases[top]) return;
          const c = T.emptyCanvas(t); // r51
          set((s) => ({ canvases: { ...s.canvases, [c.id]: c }, hierarchy: T.addChildCanvas(s.hierarchy, top, c.id) }));
        },

        // P22
        deleteCanvas: (id) => {
          const s = get();
          if (s.hierarchy.length <= 1) return;
          const { hierarchy, removed } = T.removeCanvas(s.hierarchy, id);
          if (!hierarchy.length) return;
          const gone = new Set(removed);
          const canvases = Object.fromEntries(
            Object.entries(s.canvases)
              .filter(([k]) => !gone.has(k))
              .map(([k, c]) => [
                k,
                { ...c, nodes: c.nodes.map((n) => (n.childCanvasId && gone.has(n.childCanvasId) ? { ...n, childCanvasId: undefined } : n)) },
              ]),
          );
          set({
            canvases,
            hierarchy,
            activeId: gone.has(s.activeId) ? hierarchy[0].id : s.activeId,
            splitChildId: s.splitChildId && gone.has(s.splitChildId) ? null : s.splitChildId,
            hierarchySelection: null,
            lastTopLevelId: s.lastTopLevelId && gone.has(s.lastTopLevelId) ? null : s.lastTopLevelId,
          });
        },

        // ---- P21 ----
        setSplit: (childId) => set({ splitChildId: childId, clipboard: null }),
        copySelection: (ids) => {
          const sub = T.extractSubgraph(active(), ids); // r53
          if (sub.nodes.length) set({ clipboard: sub });
        },
        dropClipboard: (at) => {
          const { clipboard, splitChildId } = get();
          if (!clipboard || !splitChildId) return;
          patch(splitChildId, (c) => T.composeSubgraph(c, clipboard, at)); // r36_3
          set({ clipboard: null });
        },
        cancelClipboard: () => set({ clipboard: null }),

        reset: () => set(initial()),
      };
    },
    {
      name: 'system-x-state',
      version: 1,
      partialize: (s) => ({
        canvases: s.canvases,
        hierarchy: s.hierarchy,
        activeId: s.activeId,
        threads: s.threads,
        lastTopLevelId: s.lastTopLevelId,
      }),
      // pending generations cannot survive a reload: mark them as failed so they can be retried
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        for (const c of Object.values(state.canvases)) {
          c.nodes = c.nodes.map((n) => ({
            ...n,
            ...(n.status === 'pending' ? { status: 'error' as const, error: 'Interrupted by reload' } : {}),
            ...(n.levelsStatus === 'pending' ? { levelsStatus: 'error' as const } : {}),
          }));
        }
        for (const k of Object.keys(state.threads)) {
          state.threads[k] = state.threads[k].map((t) => (t.status === 'pending' ? { ...t, status: 'error', a: 'Interrupted by reload' } : t));
        }
      },
    },
  ),
);
