// Application state: one store holding the design's shared representations
// (task, prompt_tree, code) plus per-process transient state.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api } from './api.ts';
import type { Recommendation } from './apiTypes.ts';
import type { Code, PromptTree, RunOutput, Snapshot, Task } from './types.ts';
import * as T from './tool1/tree.ts';
import { serializeTree } from './tool1/serialize.ts';
import { applySegments, hasCode, programText, syncFromProgram } from './tool1/program.ts';
import { composeSteps } from './tool1/compose.ts';
import { buildHighlightView, type HighlightView } from './tool1/highlight.ts';
import type { BlockRevision } from './tool1/history.ts';
import { runPython } from './tool2/pyodide.ts';

function initialTree(): PromptTree {
  const id = T.newId();
  return { blocks: { [id]: { id, text: '', children: [], flag: 'new' } }, rootIds: [id] };
}

interface RecState { afterId: string; items: Recommendation[]; loading: boolean; error?: string }

interface State {
  task: Task;
  tree: PromptTree;
  code: Code;
  snapshots: Snapshot[];
  deletedPrompts: string[];
  /** generation_prompt last sent to the model (shown in the UI). */
  generationPrompt: string;

  busy: string | null;
  busyBlockId: string | null;
  error: string | null;
  activeBlockId: string | null;
  /** Block whose text field should take keyboard focus (after it is created). */
  focusId: string | null;
  recommendations: RecState | null;
  highlight: HighlightView | null;
  matching: string | null;
  run: RunOutput | null;
  runStatus: string | null;
  historyBlockId: string | null;

  setTask(t: string): void;
  setActive(id: string | null): void;
  dismissError(): void;
  editText(id: string, text: string): void;
  addSibling(id: string | null): void;
  addChild(id: string): void;
  deleteBlock(id: string): void;
  duplicateBlock(id: string): void;
  moveBlock(id: string, dir: -1 | 1): void;
  indent(id: string): void;
  outdent(id: string): void;
  generate(): Promise<void>;
  updateCode(label?: string): Promise<void>;
  listSteps(id: string): Promise<void>;
  acceptCompletion(id: string, text: string): Promise<void>;
  fetchRecommendations(afterId: string): Promise<void>;
  selectRecommendation(text: string): Promise<void>;
  dismissRecommendations(): void;
  matchPhrase(blockId: string, text: string, start: number): Promise<void>;
  clearHighlight(): void;
  editProgram(text: string): void;
  runProgram(): Promise<void>;
  openHistory(id: string | null): void;
  restoreRevision(id: string, rev: BlockRevision): void;
  resetProject(): void;
}

let version = 0;
let recAbort: AbortController | null = null;
let matchAbort: AbortController | null = null;

export const useStore = create<State>()(
  persist(
    (set, get) => {
      /** Commit a new version of (prompt_tree, code) to the revision history. */
      const snapshot = (label: string, coalesce = false) => {
        const { tree, code, snapshots } = get();
        const last = snapshots[snapshots.length - 1];
        version = Math.max(version, last?.version ?? 0) + 1;
        const snap: Snapshot = { version, label, time: Date.now(), tree, code };
        if (coalesce && last && last.label === label && Date.now() - last.time < 15_000) {
          set({ snapshots: [...snapshots.slice(0, -1), { ...snap, version: last.version }] });
        } else set({ snapshots: [...snapshots, snap] });
      };

      /** Clear change flags on blocks whose text did not change while a request was in flight. */
      const clearFlagsSince = (sent: PromptTree) => {
        const { tree } = get();
        const blocks = { ...tree.blocks };
        for (const [id, b] of Object.entries(blocks)) {
          const s = sent.blocks[id];
          if (s && s.text === b.text) blocks[id] = { ...b, flag: undefined, codeEdited: false };
        }
        set({ tree: { ...tree, blocks } });
      };

      const treeEdit = (tree: PromptTree) => set({ tree, highlight: null });

      return {
        task: '',
        tree: initialTree(),
        code: { segments: {} },
        snapshots: [],
        deletedPrompts: [],
        generationPrompt: '',
        busy: null,
        busyBlockId: null,
        error: null,
        activeBlockId: null,
        focusId: null,
        recommendations: null,
        highlight: null,
        matching: null,
        run: null,
        runStatus: null,
        historyBlockId: null,

        setTask: (task) => set({ task }),
        setActive: (activeBlockId) => set({ activeBlockId }),
        dismissError: () => set({ error: null }),

        // ── Process 1 & 7: [human decompose] / [human modify] on the prompt tree ──
        editText: (id, text) => treeEdit(T.setText(get().tree, id, text)),
        addSibling: (id) => {
          const [tree, nid] = T.insertAfter(get().tree, id);
          set({ tree, activeBlockId: nid, focusId: nid, highlight: null });
          void get().fetchRecommendations(nid);
        },
        addChild: (id) => {
          const [tree, nid] = T.insertChild(get().tree, id);
          set({ tree, activeBlockId: nid, focusId: nid, highlight: null });
          void get().fetchRecommendations(nid);
        },
        deleteBlock: (id) => {
          const { tree, code } = get();
          const removed = [id, ...T.descendants(tree, id)];
          const texts = removed.map((r) => tree.blocks[r]?.text.trim()).filter(Boolean) as string[];
          const segments = { ...code.segments };
          const hadCode = removed.some((r) => segments[r]?.trim());
          for (const r of removed) delete segments[r];
          let next = T.removeBlock(tree, id);
          if (!next.rootIds.length) next = initialTree();
          set({
            tree: next,
            code: { segments },
            highlight: null,
            deletedPrompts: hadCode ? [...get().deletedPrompts, ...texts] : get().deletedPrompts,
          });
        },
        duplicateBlock: (id) => {
          const { tree, code } = get();
          const [next, idMap] = T.duplicateBlock(tree, id);
          const segments = { ...code.segments };
          for (const [src, dst] of Object.entries(idMap)) segments[dst] = segments[src] ?? '';
          set({ tree: next, code: { segments }, highlight: null });
        },
        moveBlock: (id, dir) => treeEdit(T.moveBlock(get().tree, id, dir)),
        indent: (id) => treeEdit(T.indentBlock(get().tree, id)),
        outdent: (id) => treeEdit(T.outdentBlock(get().tree, id)),

        // ── Process 1: [tool_1 translate] → [model generate]~ ──
        generate: async () => {
          if (get().busy) return;
          const sent = get().tree;
          const ser = serializeTree(sent);
          set({ busy: 'Generating code…', error: null, generationPrompt: ser.text, highlight: null });
          try {
            const res = await api.generate({ generationPrompt: ser.text, blockCount: ser.count });
            const segments: Record<string, string> = {};
            for (const id of Object.keys(get().tree.blocks)) segments[id] = '';
            set({ code: applySegments({ segments }, res.segments, ser.indexToId), deletedPrompts: [] });
            clearFlagsSince(sent);
            snapshot('Generated code');
          } catch (e) {
            set({ error: `Code generation failed: ${(e as Error).message}` });
          } finally {
            set({ busy: null });
          }
        },

        // ── Processes 3, 4, 7: [model modify]~ prompt_tree + code → code ──
        updateCode: async (label = 'Updated code from prompts') => {
          if (get().busy) return;
          if (!hasCode(get().code)) return get().generate();
          const sent = get().tree;
          const ser = serializeTree(sent, true);
          const program = programText(sent, get().code).text;
          set({ busy: 'Updating code…', error: null, generationPrompt: ser.text, highlight: null });
          try {
            const res = await api.modify({ generationPrompt: ser.text, program, blockCount: ser.count, deletedPrompts: get().deletedPrompts });
            set({ code: applySegments(get().code, res.segments, ser.indexToId), deletedPrompts: [] });
            clearFlagsSince(sent);
            snapshot(label);
          } catch (e) {
            set({ error: `Code update failed: ${(e as Error).message}` });
          } finally {
            set({ busy: null });
          }
        },

        // ── Process 2: [model decompose]~ → [tool_1 compose] ──
        listSteps: async (id) => {
          if (get().busy) return;
          const { tree, code } = get();
          const segment = code.segments[id] ?? '';
          if (segment.split('\n').filter((l) => l.trim()).length < 2) {
            set({ error: 'List Steps needs a block with at least two lines of generated code.' });
            return;
          }
          const ser = serializeTree(tree);
          set({ busy: 'Listing steps…', busyBlockId: id, error: null });
          try {
            const res = await api.listSteps({ generationPrompt: ser.text, block: ser.idToIndex[id], blockText: tree.blocks[id].text, segment });
            const cur = get();
            if ((cur.code.segments[id] ?? '') !== segment || !cur.tree.blocks[id]) throw new Error('the block changed while steps were being listed');
            const out = composeSteps(cur.tree, cur.code, id, res.steps);
            set({ tree: out.tree, code: out.code, highlight: null });
            snapshot('Listed steps');
          } catch (e) {
            set({ error: `List Steps failed: ${(e as Error).message}` });
          } finally {
            set({ busy: null, busyBlockId: null });
          }
        },

        // ── Process 3: [human modify] accept completion → [model modify]~ ──
        acceptCompletion: async (id, text) => {
          treeEdit(T.setText(get().tree, id, text));
          await get().updateCode('Accepted completion');
        },

        // ── Process 4: [model generate]~ recommendations → [human select] → [model modify]~ ──
        fetchRecommendations: async (afterId) => {
          recAbort?.abort();
          const ctrl = (recAbort = new AbortController());
          const { tree, code } = get();
          const ser = serializeTree(tree);
          set({ recommendations: { afterId, items: [], loading: true } });
          try {
            const res = await api.recommend(
              { generationPrompt: ser.text, program: hasCode(code) ? programText(tree, code).text : '', afterBlock: ser.idToIndex[afterId] },
              ctrl.signal,
            );
            if (!ctrl.signal.aborted) set({ recommendations: { afterId, items: res.recommendations, loading: false } });
          } catch (e) {
            if (!ctrl.signal.aborted) set({ recommendations: { afterId, items: [], loading: false, error: (e as Error).message } });
          }
        },
        selectRecommendation: async (text) => {
          const rec = get().recommendations;
          if (!rec) return;
          const { tree } = get();
          const target = tree.blocks[rec.afterId];
          let nid: string;
          if (target && !target.text.trim()) {
            nid = rec.afterId;
            treeEdit(T.setText(tree, nid, text));
          } else {
            const [next, id] = T.insertAfter(tree, target ? rec.afterId : null, text);
            nid = id;
            treeEdit(next);
          }
          set({ recommendations: null, activeBlockId: nid, focusId: nid });
          await get().updateCode('Added recommended step');
          void get().fetchRecommendations(nid);
        },
        dismissRecommendations: () => { recAbort?.abort(); set({ recommendations: null }); },

        // ── Process 5: [human select] → [model match] → [tool_1 translate] ──
        matchPhrase: async (blockId, text, start) => {
          const { tree, code } = get();
          if (!hasCode(code)) return;
          matchAbort?.abort();
          const ctrl = (matchAbort = new AbortController());
          const ser = serializeTree(tree);
          const program = programText(tree, code).text;
          set({ matching: text });
          try {
            const res = await api.match({ generationPrompt: ser.text, program, block: ser.idToIndex[blockId], phrase: text }, ctrl.signal);
            if (ctrl.signal.aborted) return;
            set({ highlight: buildHighlightView(res.correspondences, get().tree, ser.indexToId, program, { blockId, text, start }), matching: null });
          } catch (e) {
            if (!ctrl.signal.aborted) set({ matching: null, error: `Highlighting failed: ${(e as Error).message}` });
          }
        },
        clearHighlight: () => { matchAbort?.abort(); set({ highlight: null, matching: null }); },

        // ── Process 6: [human modify] code → [tool_1 modify] prompt tree ──
        editProgram: (text) => {
          const { tree, code } = get();
          if (text === programText(tree, code).text) return;
          const out = syncFromProgram(text, tree, code);
          set({ tree: out.tree, code: out.code, highlight: null });
          snapshot('Direct code edit', true);
        },

        // ── Process 8: [tool_2 execute] ──
        runProgram: async () => {
          const { tree, code } = get();
          set({ runStatus: 'Starting…' });
          try {
            const run = await runPython(programText(tree, code).text, (s) => set({ runStatus: s }));
            set({ run });
          } catch (e) {
            set({ run: { stdout: '', error: `Runtime failed to load: ${(e as Error).message}`, images: [], durationMs: 0 } });
          } finally {
            set({ runStatus: null });
          }
        },

        // ── Process 9: [tool_1 extract] → [tool_1 translate] (+ recover) ──
        openHistory: (historyBlockId) => set({ historyBlockId }),
        restoreRevision: (id, rev) => {
          const { tree, code } = get();
          if (!tree.blocks[id]) return;
          const block = { ...tree.blocks[id], text: rev.text, flag: undefined, codeEdited: false };
          set({
            tree: { ...tree, blocks: { ...tree.blocks, [id]: block } },
            code: { segments: { ...code.segments, [id]: rev.code } },
            highlight: null,
          });
          snapshot(`Restored v${rev.version}`);
        },

        resetProject: () => {
          set({
            task: '', tree: initialTree(), code: { segments: {} }, snapshots: [], deletedPrompts: [], generationPrompt: '',
            recommendations: null, highlight: null, run: null, historyBlockId: null, error: null,
          });
        },
      };
    },
    {
      name: 'system-x-project',
      partialize: (s) => ({ task: s.task, tree: s.tree, code: s.code, snapshots: s.snapshots, deletedPrompts: s.deletedPrompts, generationPrompt: s.generationPrompt }),
    },
  ),
);

