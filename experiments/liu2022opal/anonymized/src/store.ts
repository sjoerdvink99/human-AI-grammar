// Application state. Names follow design.json identifiers (see comments).
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api } from './api.ts';
import { DEFAULT_MODIFIERS, MAX_BATCH } from './lib/compose.ts';
import type { BoardItem, BoardVersion } from './lib/layout.ts';
import type { ImageMode, StyleMatch } from '../shared/types.ts';

export type KeywordList = 'subjects' | 'tones' | 'subjectExpansions' | 'toneExpansions';

export interface Modifier { text: string; active: boolean }

interface State {
  source: string; // r1
  subjects: string[]; // r2
  tones: string[]; // r3
  subjectExpansions: string[]; // r5
  toneExpansions: string[]; // r7
  /** r9 (subjects), r12 (tones), r15 (subjectExpansions), r18 (toneExpansions) */
  checked: Record<KeywordList, string[]>;
  modifiers: Modifier[]; // r8
  searchResults: StyleMatch[]; // r28
  comboMatches: { combo: string; matches: StyleMatch[] } | null; // r30 + r32

  boardItems: BoardItem[]; // r52 contents (prompt/image pairs)
  boardVersions: BoardVersion[]; // r52_1, r52_2, … (last is current)

  setSource(s: string): void;
  setKeywords(k: { subjects: string[]; tones: string[] }): void;
  addExpansions(list: 'subjectExpansions' | 'toneExpansions', items: string[]): void;
  toggleChecked(list: KeywordList, kw: string): void;
  clearChecked(list: KeywordList): void;
  setModifiers(m: Modifier[]): void;
  setSearchResults(r: StyleMatch[]): void;
  setComboMatches(c: { combo: string; matches: StyleMatch[] } | null): void;

  generateImages(inputs: string[], source: string, mode?: ImageMode): number;
  retryItem(id: string): void;
  modifyBoard(op: 'remove' | 'pin' | 'unpin', ids: string[]): void;
  undoBoard(): void;
}

const uid = () => Math.random().toString(36).slice(2, 10);
const uniq = (xs: string[]) => [...new Set(xs)];

export const useStore = create<State>()(
  persist(
    (set, get) => {
      const runImage = async (id: string) => {
        const item = get().boardItems.find((i) => i.id === id);
        if (!item) return;
        const patch = (p: Partial<BoardItem>) =>
          set((s) => ({ boardItems: s.boardItems.map((i) => (i.id === id ? { ...i, ...p } : i)) }));
        patch({ status: 'pending', error: undefined });
        try {
          const { svg } = await api.image(item.prompt, item.mode);
          patch({ svg, status: 'done' });
        } catch (e: any) {
          patch({ status: 'error', error: String(e?.message ?? e) });
        }
      };

      return {
        source: '',
        subjects: [],
        tones: [],
        subjectExpansions: [],
        toneExpansions: [],
        checked: { subjects: [], tones: [], subjectExpansions: [], toneExpansions: [] },
        modifiers: DEFAULT_MODIFIERS.map((text, i) => ({ text, active: i < 2 })),
        searchResults: [],
        comboMatches: null,
        boardItems: [],
        boardVersions: [{ removed: [], pinned: [] }],

        setSource: (source) => set({ source }),
        setKeywords: ({ subjects, tones }) =>
          set({
            subjects,
            tones,
            subjectExpansions: [],
            toneExpansions: [],
            checked: { subjects: [], tones: [], subjectExpansions: [], toneExpansions: [] },
          }),
        addExpansions: (list, items) => set((s) => ({ [list]: uniq([...s[list], ...items]) }) as Partial<State>),
        toggleChecked: (list, kw) =>
          set((s) => {
            const cur = s.checked[list];
            const next = cur.includes(kw) ? cur.filter((k) => k !== kw) : [...cur, kw];
            return { checked: { ...s.checked, [list]: next } };
          }),
        clearChecked: (list) => set((s) => ({ checked: { ...s.checked, [list]: [] } })),
        setModifiers: (modifiers) => set({ modifiers }),
        setSearchResults: (searchResults) => set({ searchResults }),
        setComboMatches: (comboMatches) => set({ comboMatches }),

        /** [model_3 generate]~ for a batch of instructions, then [tool_1 compose] into the board (process 18). */
        generateImages: (inputs, source, mode = 'prompt') => {
          const batch = inputs.slice(0, MAX_BATCH);
          const now = Date.now();
          const items: BoardItem[] = batch.map((prompt, i) => ({
            id: uid(),
            prompt,
            status: 'pending',
            source,
            mode,
            createdAt: now + i,
          }));
          set((s) => ({ boardItems: [...s.boardItems, ...items] }));
          items.forEach((it) => void runImage(it.id));
          return batch.length;
        },
        retryItem: (id) => void runImage(id),

        /** Process 19 — [tool_1 modify]: r52_n → r52_(n+1). Earlier versions are kept for undo. */
        modifyBoard: (op, ids) =>
          set((s) => {
            const cur = s.boardVersions[s.boardVersions.length - 1];
            const next: BoardVersion =
              op === 'remove'
                ? { removed: uniq([...cur.removed, ...ids]), pinned: cur.pinned.filter((p) => !ids.includes(p)) }
                : op === 'pin'
                  ? { removed: cur.removed, pinned: uniq([...cur.pinned, ...ids]) }
                  : { removed: cur.removed, pinned: cur.pinned.filter((p) => !ids.includes(p)) };
            return { boardVersions: [...s.boardVersions, next].slice(-50) };
          }),
        undoBoard: () => set((s) => (s.boardVersions.length > 1 ? { boardVersions: s.boardVersions.slice(0, -1) } : {})),
      };
    },
    {
      name: 'system-x',
      // pending generations cannot survive a reload; mark them so the user can retry
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        state.boardItems = state.boardItems.map((i) =>
          i.status === 'pending' ? { ...i, status: 'error', error: 'Interrupted by page reload' } : i,
        );
      },
    },
  ),
);

export const currentVersion = (s: State) => s.boardVersions[s.boardVersions.length - 1];
