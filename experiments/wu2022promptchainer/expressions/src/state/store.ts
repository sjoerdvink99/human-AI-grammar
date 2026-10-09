// Application state, named after the design identifiers. Persisted to localStorage.
import { useSyncExternalStore } from "react";
import type { Chain, Run, Subtask, TestRound } from "../engine/types";

export interface AppState {
  application_goal: string;
  subtasks: Subtask[];
  chain: Chain;
  /** P3 test rounds per node (earlier rounds kept for comparison) */
  testRounds: Record<string, TestRound[]>;
  /** P3 test_input per node (handle -> text) */
  testInputs: Record<string, Record<string, string>>;
  /** P4/P5 runs (execution traces), newest first */
  runs: Run[];
  activeRunId: string | null;
  selectedNodeId: string | null;
  chain_input: string;
  tab: "node" | "run";
  /** bumped when a whole chain is loaded so the canvas re-fits */
  canvasKey: number;
}

const KEY = "systemx.state.v1";

const initial: AppState = {
  application_goal: "",
  subtasks: [],
  chain: {
    version: 1,
    nodes: [
      { id: "in", type: "input", position: { x: 0, y: 150 }, data: { label: "chain_input" } },
      { id: "out", type: "output", position: { x: 600, y: 150 }, data: { label: "chain_output" } },
    ],
    edges: [],
  },
  testRounds: {},
  testInputs: {},
  runs: [],
  activeRunId: null,
  selectedNodeId: null,
  chain_input: "",
  tab: "node",
  canvasKey: 0,
};

function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = { ...initial, ...JSON.parse(raw) } as AppState;
      // runs interrupted by a reload cannot resume
      s.runs = s.runs.map((r) => (r.status === "running" || r.status === "waiting" ? { ...r, status: "error" } : r));
      return s;
    }
  } catch {
    /* ignore */
  }
  return initial;
}

let state: AppState = load();
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

export function getState() {
  return state;
}

export function setState(update: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const patch = typeof update === "function" ? update(state) : update;
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => localStorage.setItem(KEY, JSON.stringify(state)), 300);
}

export function resetState(next?: Partial<AppState>) {
  setState({ ...initial, ...next, canvasKey: Date.now() });
}

export function useStore<T>(sel: (s: AppState) => T): T {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => sel(state),
  );
}

export function updateRun(id: string, patch: Partial<Run> | ((r: Run) => Partial<Run>)) {
  setState((s) => ({
    runs: s.runs.map((r) => (r.id === id ? { ...r, ...(typeof patch === "function" ? patch(r) : patch) } : r)),
  }));
}

export const uid = (p = "") => p + Math.random().toString(36).slice(2, 9);
