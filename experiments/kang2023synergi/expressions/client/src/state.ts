// Application state, named after the design's representations. Persisted in localStorage.
import { useEffect, useReducer } from "react";
import type { CitationContext, Clip, OutlineNode, Paper, ThreadNode, ThreadResult } from "../../shared/types";
import { emptyOutline } from "./outline";

export interface AppState {
  paper?: Paper; // paper_1 / paper_2 (the paper in the reader)
  clips: Clip[]; // saved_clips
  selectedClipIds: string[]; // selected_clips
  runs: ThreadResult[]; // every round of process 2 (thread_hierarchy_2 per round)
  activeRun: number;
  contexts: Record<string, CitationContext>; // all relevant contexts from all rounds (referenced by the outline)
  selectedThreadId?: string; // selected_thread
  selectedNodes: string[]; // selected_nodes: "t:<threadId>" or "c:<contextId>"
  outline: OutlineNode; // outline_1/2/3
  outlineHistory: OutlineNode[]; // earlier outline versions (undo)
}

export type Action =
  | { type: "setPaper"; paper: Paper }
  | { type: "addClip"; clip: Clip }
  | { type: "removeClip"; id: string }
  | { type: "toggleClip"; id: string }
  | { type: "addRun"; run: ThreadResult }
  | { type: "setActiveRun"; i: number }
  | { type: "relabelRun"; i: number; hierarchy: ThreadNode }
  | { type: "selectThread"; id?: string }
  | { type: "toggleNode"; key: string }
  | { type: "clearNodes" }
  | { type: "setOutline"; outline: OutlineNode }
  | { type: "undoOutline" };

const KEY = "systemx-state-v1";

const initial = (): AppState => {
  const base: AppState = { clips: [], selectedClipIds: [], runs: [], activeRun: 0, contexts: {}, selectedNodes: [], outline: emptyOutline(), outlineHistory: [] };
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return { ...base, ...JSON.parse(saved) };
  } catch {
    /* ignore */
  }
  return base;
};

function reducer(s: AppState, a: Action): AppState {
  switch (a.type) {
    case "setPaper":
      return { ...s, paper: a.paper };
    case "addClip":
      return { ...s, clips: [a.clip, ...s.clips], selectedClipIds: [a.clip.id, ...s.selectedClipIds] };
    case "removeClip":
      return { ...s, clips: s.clips.filter((c) => c.id !== a.id), selectedClipIds: s.selectedClipIds.filter((x) => x !== a.id) };
    case "toggleClip":
      return {
        ...s,
        selectedClipIds: s.selectedClipIds.includes(a.id) ? s.selectedClipIds.filter((x) => x !== a.id) : [...s.selectedClipIds, a.id],
      };
    case "addRun":
      return {
        ...s,
        runs: [...s.runs, a.run],
        activeRun: s.runs.length,
        contexts: { ...s.contexts, ...a.run.contexts },
        selectedThreadId: undefined,
        selectedNodes: [],
      };
    case "setActiveRun":
      return { ...s, activeRun: a.i, selectedThreadId: undefined, selectedNodes: [] };
    case "relabelRun":
      return { ...s, runs: s.runs.map((r, i) => (i === a.i ? { ...r, hierarchy: a.hierarchy } : r)) };
    case "selectThread":
      return { ...s, selectedThreadId: a.id };
    case "toggleNode":
      return { ...s, selectedNodes: s.selectedNodes.includes(a.key) ? s.selectedNodes.filter((k) => k !== a.key) : [...s.selectedNodes, a.key] };
    case "clearNodes":
      return { ...s, selectedNodes: [] };
    case "setOutline":
      return { ...s, outline: a.outline, outlineHistory: [...s.outlineHistory.slice(-49), s.outline] };
    case "undoOutline": {
      const prev = s.outlineHistory[s.outlineHistory.length - 1];
      return prev ? { ...s, outline: prev, outlineHistory: s.outlineHistory.slice(0, -1) } : s;
    }
  }
}

export function useAppState() {
  const [state, dispatch] = useReducer(reducer, undefined, initial);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* quota: ignore */
    }
  }, [state]);
  return [state, dispatch] as const;
}
