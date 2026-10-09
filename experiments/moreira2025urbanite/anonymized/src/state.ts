// Application state for the planning flow. Field names follow the design identifiers.
import { createContext, useContext, useEffect, useState } from 'react';
import type { DecomposeOutput, Edge, Spec, SpecVerdict, StepNode, Dataset, WorkflowGraph } from '../shared/types.ts';

export interface StepWork {
  /** r15 versions (instruction language). Last = current. */
  r15: string[];
  /** r16 versions (artifact formal — SQLite). Last = current. */
  r16: string[];
}

export interface PlanState {
  /** r22 — dataset the step code runs on (also its schema is attached to r1). */
  dataset: Dataset | null;
  /** r1 — the user's request. */
  r1: string;
  /** r2 versions — expanded goal. */
  r2: string[];
  /** r3 — structured spec. */
  r3: Spec | null;
  /** r4 — spec verdict. */
  r4: SpecVerdict | null;
  /** r5 + proposal instructions, awaiting the human selection (r7). */
  proposal: { r5: { nodes: StepNode[]; edges: Edge[]; columns: string[] }; decomposition: DecomposeOutput } | null;
  /** r6 versions — step instructions keyed by node id. Last = current. */
  r6: Record<string, string>[];
  /** r8 — committed workflow graph (with embedded version history). */
  r8: WorkflowGraph | null;
  /** r20 — step suggestions for a revised goal. */
  r20: string[];
  /** Per-step work: r15/r16 versions. */
  steps: Record<string, StepWork>;
  /** Current human selection of a step (P3). */
  selectedStep: string | null;
  /** r17 draft (may be prefilled from a suggestion). */
  r17: string;
}

export const emptyPlan: PlanState = {
  dataset: null, r1: '', r2: [], r3: null, r4: null, proposal: null, r6: [], r8: null, r20: [], steps: {}, selectedStep: null, r17: '',
};

const KEY = 'system-x-plan-v1';

export function usePlanStore() {
  const [state, setState] = useState<PlanState>(() => {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? { ...emptyPlan, ...JSON.parse(raw) } : emptyPlan;
    } catch {
      return emptyPlan;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* quota: ignore */
    }
  }, [state]);
  const update = (patch: Partial<PlanState> | ((s: PlanState) => Partial<PlanState>)) =>
    setState((s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) }));
  return { state, update, reset: () => setState((s) => ({ ...emptyPlan, dataset: s.dataset })) };
}

export type PlanStore = ReturnType<typeof usePlanStore>;
export const PlanContext = createContext<PlanStore | null>(null);
export const usePlan = () => {
  const s = useContext(PlanContext);
  if (!s) throw new Error('PlanContext missing');
  return s;
};

export const last = <T,>(xs: T[]): T | undefined => xs[xs.length - 1];
export const currentR6 = (s: PlanState) => last(s.r6) ?? {};
