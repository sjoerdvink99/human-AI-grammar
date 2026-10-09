// Application state: the graph (r3), the selection (r4, r21, r25, …), comparisons (r40) and pending model jobs.
// `[tool_1 compose]` (add node), `[tool_1 modify]` (replace / delete node) live here.
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, type ReactNode } from 'react';
import type { ChartNode, Comparison, Graph } from './lib/types';
import { execute } from './lib/execute';
import { effectiveCode } from './lib/effective';

export interface Job {
  id: number;
  label: string;
  error?: string;
}

interface State {
  graph: Graph;
  selection: string[]; // node ids; last one is the "primary" node shown in the inspector
  comparisons: Comparison[];
  jobs: Job[];
  nextId: number;
}

type Action =
  | { type: 'addNode'; node: ChartNode; parents: string[] }
  | { type: 'updateNode'; id: string; patch: Partial<ChartNode> }
  | { type: 'deleteNode'; id: string }
  | { type: 'select'; ids: string[] }
  | { type: 'addComparison'; comparison: Comparison }
  | { type: 'removeComparison'; index: number }
  | { type: 'jobStart'; job: Job }
  | { type: 'jobEnd'; id: number; error?: string }
  | { type: 'dismissJob'; id: number }
  | { type: 'load'; state: Partial<State> }
  | { type: 'reset' };

const STORAGE_KEY = 'system-x-session-v1';
const empty: State = { graph: { nodes: [], edges: [] }, selection: [], comparisons: [], jobs: [], nextId: 1 };

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'addNode': {
      const num = Number(a.node.id.slice(1)) || s.nextId;
      return {
        ...s,
        nextId: Math.max(s.nextId, num + 1),
        graph: {
          nodes: [...s.graph.nodes, a.node],
          edges: [...s.graph.edges, ...a.parents.map((p) => ({ source: p, target: a.node.id }))],
        },
        selection: [a.node.id],
      };
    }
    case 'updateNode':
      return { ...s, graph: { ...s.graph, nodes: s.graph.nodes.map((n) => (n.id === a.id ? { ...n, ...a.patch } : n)) } };
    case 'deleteNode': {
      // P15: remove the node, then any descendants left without a parent.
      const removed = new Set([a.id]);
      let edges = s.graph.edges.filter((e) => e.source !== a.id && e.target !== a.id);
      let changed = true;
      while (changed) {
        changed = false;
        for (const n of s.graph.nodes) {
          if (removed.has(n.id) || n.origin === 'root') continue;
          const hadParents = s.graph.edges.some((e) => e.target === n.id);
          const hasParents = edges.some((e) => e.target === n.id);
          if (hadParents && !hasParents) {
            removed.add(n.id);
            edges = edges.filter((e) => e.source !== n.id && e.target !== n.id);
            changed = true;
          }
        }
      }
      return {
        ...s,
        graph: { nodes: s.graph.nodes.filter((n) => !removed.has(n.id)), edges },
        selection: s.selection.filter((id) => !removed.has(id)),
      };
    }
    case 'select':
      return { ...s, selection: a.ids };
    case 'addComparison':
      return { ...s, comparisons: [...s.comparisons, a.comparison] };
    case 'removeComparison':
      return { ...s, comparisons: s.comparisons.filter((_, i) => i !== a.index) };
    case 'jobStart':
      return { ...s, jobs: [...s.jobs, a.job] };
    case 'jobEnd':
      return a.error
        ? { ...s, jobs: s.jobs.map((j) => (j.id === a.id ? { ...j, error: a.error } : j)) }
        : { ...s, jobs: s.jobs.filter((j) => j.id !== a.id) };
    case 'dismissJob':
      return { ...s, jobs: s.jobs.filter((j) => j.id !== a.id) };
    case 'load':
      return { ...empty, ...a.state, jobs: [] };
    case 'reset':
      return empty;
  }
}

function loadInitial(): State {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...empty, ...JSON.parse(raw), jobs: [] };
  } catch {
    /* ignore */
  }
  return empty;
}

let jobCounter = 0;

function useSessionValue() {
  const [state, dispatch] = useReducer(reducer, undefined, loadInitial);
  const stateRef = useRef(state);
  stateRef.current = state;
  const idRef = useRef(state.nextId);
  const runSeq = useRef<Record<string, number>>({});

  useEffect(() => {
    const { jobs: _jobs, ...persist } = state;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persist));
  }, [state]);

  const getNode = useCallback((id: string) => stateRef.current.graph.nodes.find((n) => n.id === id), []);

  /** [tool_2 execute] then [tool_1 compose]: run the code and add the chart as a new node of r3. */
  const addChart = useCallback(
    async (partial: Omit<ChartNode, 'id' | 'createdAt' | 'svg' | 'error'>, parents: string[]): Promise<string> => {
      // reserve the id immediately so concurrent jobs do not collide
      const num = Math.max(idRef.current, stateRef.current.nextId);
      idRef.current = num + 1;
      const id = `n${num}`;
      const node: ChartNode = { ...partial, id, createdAt: Date.now() };
      try {
        node.svg = await execute(effectiveCode(node));
      } catch (e) {
        node.error = (e as Error).message;
      }
      dispatch({ type: 'addNode', node, parents });
      return id;
    },
    [],
  );

  /** Re-execute a node in place after its code, widget values or literal overrides change (loops P5, P7, P9). */
  const updateAndRun = useCallback(async (id: string, patch: Partial<ChartNode>) => {
    const node = stateRef.current.graph.nodes.find((n) => n.id === id);
    if (!node) return;
    const next = { ...node, ...patch };
    stateRef.current = { ...stateRef.current, graph: { ...stateRef.current.graph, nodes: stateRef.current.graph.nodes.map((n) => (n.id === id ? next : n)) } };
    dispatch({ type: 'updateNode', id, patch });
    const seq = (runSeq.current[id] = (runSeq.current[id] ?? 0) + 1);
    let result: Partial<ChartNode>;
    try {
      result = { svg: await execute(effectiveCode(next)), error: undefined };
    } catch (e) {
      result = { error: (e as Error).message };
    }
    // Ignore stale renders when the user keeps dragging a slider.
    if (runSeq.current[id] === seq) dispatch({ type: 'updateNode', id, patch: result });
  }, []);

  /** Wrap a model-backed operation in a visible pending job (loading + error states for `~`). */
  const runJob = useCallback(async <T,>(label: string, fn: () => Promise<T>): Promise<T | undefined> => {
    const id = ++jobCounter;
    dispatch({ type: 'jobStart', job: { id, label } });
    try {
      const r = await fn();
      dispatch({ type: 'jobEnd', id });
      return r;
    } catch (e) {
      dispatch({ type: 'jobEnd', id, error: (e as Error).message });
      return undefined;
    }
  }, []);

  return useMemo(
    () => ({ state, dispatch, getNode, addChart, updateAndRun, runJob }),
    [state, getNode, addChart, updateAndRun, runJob],
  );
}

type Session = ReturnType<typeof useSessionValue>;
const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const value = useSessionValue();
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside provider');
  return v;
}
