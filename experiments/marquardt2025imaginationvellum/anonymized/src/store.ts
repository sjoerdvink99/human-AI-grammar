// Application state: the board with its version history (r1, r13, …), the prompt collections (r2, r3),
// and the expanded prompt (r50). Persisted to localStorage.
import { useCallback, useEffect, useState } from 'react';
import type { Board, BoardVersion } from './types.ts';

const KEY = 'system-x-state-v1';

export interface PersistedState {
  history: BoardVersion[];
  index: number;
  contentPrompts: string[]; // r2*
  stylePrompts: string[];   // r3*
  expandedPrompt: string;   // r50
}

/** r1_1: an empty board. */
export const emptyBoard = (): Board => ({ width: 1200, height: 800, background: '#f7f4ee', elements: [] });

function load(): PersistedState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return { history: [{ board: emptyBoard(), label: 'empty board (r1_1)', at: Date.now() }], index: 0, contentPrompts: [], stylePrompts: [], expandedPrompt: '' };
}

export function useAppState() {
  const [state, setState] = useState<PersistedState>(load);
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* quota: keep in memory */ }
  }, [state]);

  const board = state.history[state.index].board;

  /** Commits a new board version. `coalesce` replaces the top version instead (used while dragging). */
  const commit = useCallback((next: Board | ((b: Board) => Board), label: string, coalesce = false) => {
    setState((s) => {
      const cur = s.history[s.index];
      const nb = typeof next === 'function' ? next(cur.board) : next;
      if (coalesce && cur.label === label && s.index === s.history.length - 1 && s.index > 0) {
        const history = [...s.history]; history[s.index] = { board: nb, label, at: Date.now() };
        return { ...s, history };
      }
      const history = [...s.history.slice(0, s.index + 1), { board: nb, label, at: Date.now() }].slice(-60);
      return { ...s, history, index: history.length - 1 };
    });
  }, []);

  const goTo = useCallback((index: number) => setState((s) => ({ ...s, index: Math.max(0, Math.min(s.history.length - 1, index)) })), []);
  const setPrompts = useCallback((which: 'contentPrompts' | 'stylePrompts', list: string[]) => setState((s) => ({ ...s, [which]: list })), []);
  const setExpanded = useCallback((expandedPrompt: string) => setState((s) => ({ ...s, expandedPrompt })), []);
  const reset = useCallback(() => setState({ history: [{ board: emptyBoard(), label: 'empty board (r1_1)', at: Date.now() }], index: 0, contentPrompts: [], stylePrompts: [], expandedPrompt: '' }), []);

  return { ...state, board, commit, goTo, setPrompts, setExpanded, reset };
}
export type AppState = ReturnType<typeof useAppState>;
