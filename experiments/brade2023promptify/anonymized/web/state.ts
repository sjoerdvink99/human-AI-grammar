/** Application state. Field names follow design identifiers (see PLAN.md / README). */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GenImage, GenSettings, IdeaBoard, Layout } from '../shared/types';

export interface PromptVersion { prompt: string; source: string; at: number }

export interface AppState {
  theme: string;                               // r1
  ideationPrompt: string;                      // r2
  ideaBoards: IdeaBoard[];                     // r4 versions (each holds an r3 version)
  boardIndex: number;                          // which r3/r4 version is current
  chosenIdea: string;                          // r5
  ideaFeedback: string;                        // r6
  description: string;                         // r11
  references: { text: string; score: number }[]; // r13
  candidates: string[];                        // r15
  prompt: string;                              // r16 (current)
  promptHistory: PromptVersion[];              // r16 versions
  negative: string;                            // r19
  settings: GenSettings;                       // r20
  images: GenImage[];                          // r21
  selectedImageId: string | null;              // r22
  suggestionPicks: string[];                   // r26
  captions: Record<string, string>;            // r23 / r35
  keywords: Record<string, string[]>;          // r24 / r36
  embeddings: Record<string, number[]>;        // r28
  layout: Layout;                              // r30
  spacing: number;                             // r34
  clusters: Record<string, number>;            // r32
  selectedCluster: number | null;              // r40
  clusterPicks: string[];                      // r43
  promptFilter: string[];                      // r46
  marked: string[];                            // r48
}

export const initialState: AppState = {
  theme: '', ideationPrompt: '', ideaBoards: [], boardIndex: -1, chosenIdea: '', ideaFeedback: '',
  description: '', references: [], candidates: [], prompt: '', promptHistory: [],
  negative: '', settings: { count: 4, style: 'flat vector', background: 'scene' },
  images: [], selectedImageId: null, suggestionPicks: [], captions: {}, keywords: {}, embeddings: {},
  layout: {}, spacing: 1, clusters: {}, selectedCluster: null, clusterPicks: [], promptFilter: [], marked: [],
};

const KEY = 'system-x-state-v1';

export function useStore() {
  const [state, setState] = useState<AppState>(() => {
    try { const s = localStorage.getItem(KEY); return s ? { ...initialState, ...JSON.parse(s) } : initialState; }
    catch { return initialState; }
  });
  // ref is the synchronous source of truth so flows can read state right after updating it.
  const ref = useRef(state);
  useEffect(() => {
    const t = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* quota */ } }, 300);
    return () => clearTimeout(t);
  }, [state]);
  const update = useCallback((fn: (s: AppState) => Partial<AppState>) => {
    const next = { ...ref.current, ...fn(ref.current) };
    ref.current = next;
    setState(next);
  }, []);
  const get = useCallback(() => ref.current, []);
  const reset = useCallback(() => { localStorage.removeItem(KEY); ref.current = initialState; setState(initialState); }, []);
  return { state, update, get, reset };
}

export type Store = ReturnType<typeof useStore>;

/** Push a new r16 version (keeps history for comparison and revert). */
export function withPrompt(s: AppState, prompt: string, source: string): Partial<AppState> {
  if (prompt === s.prompt) return {};
  return { prompt, promptHistory: [...s.promptHistory, { prompt, source, at: Date.now() }] };
}
