/**
 * Application state, one field per identifier in design.json.
 *
 * Version suffixes are kept in the field names so the mapping to the design is
 * literal: `route_1`, `route_2`, `route_3`, `route_constraints_1`,
 * `route_constraints_2`, and so on. `routeVersions` keeps earlier rounds of the
 * working route so the process-5 loop can be compared and reverted.
 */
import { useCallback, useMemo, useReducer } from 'react';
import * as api from '../api';
import { seedRoute } from './route';
import type {
  CandidatePlan,
  CandidateStep,
  Eligibility,
  ManualDecomposition,
  PlanScore,
  RankingPreferences,
  RouteConstraints,
  RouteGraph,
  RouteVersion,
  Triage,
} from '../types';

export const DEFAULT_CONSTRAINTS: RouteConstraints = {
  maxSteps: 3,
  maxBranching: 2,
  requireAvailableLeaves: false,
  avoidMotifs: [],
  notes: '',
  candidateCount: 3,
};

export const DEFAULT_PREFERENCES: RankingPreferences = {
  weights: { feasibility: 0.4, availability: 0.4, brevity: 0.2 },
  strategy: 'balanced',
};

export interface State {
  /* process 1 */
  productDraft: string;
  triage: Triage | null;

  /* process 2 */
  route_1: RouteGraph | null;
  constraintsVersion: number;
  route_constraints_1: RouteConstraints;
  route_constraints_2: RouteConstraints | null;
  ai_routes_1: RouteGraph[];
  route_confidences_1: number[];
  rejected: { index: number; reasons: string[]; confidence: number | null }[];
  tool_selected_index: number;

  /* working + confirmed route */
  route_2: RouteGraph | null;
  route_3: RouteGraph | null;
  routeVersions: RouteVersion[];
  comparedVersionKey: string | null;
  round: number;

  /* process 3 */
  manual: ManualDecomposition | null;

  /* process 5 */
  problematic_molecules_1: string[];
  ranking_preferences_1: RankingPreferences;
  candidate_steps_1: CandidateStep[];
  candidate_plans_1: CandidatePlan[];
  plan_scores_1: PlanScore[];
  ranked_plans_1: CandidatePlan[];
  chosen_revision_1: CandidatePlan | null;

  /* ui */
  busy: null | 'triage' | 'generate' | 'revisions' | 'apply';
  error: string | null;
  log: { at: string; process: number; step: string; detail: string }[];
}

const initial: State = {
  productDraft: '',
  triage: null,
  route_1: null,
  constraintsVersion: 1,
  route_constraints_1: DEFAULT_CONSTRAINTS,
  route_constraints_2: null,
  ai_routes_1: [],
  route_confidences_1: [],
  rejected: [],
  tool_selected_index: -1,
  route_2: null,
  route_3: null,
  routeVersions: [],
  comparedVersionKey: null,
  round: 0,
  manual: null,
  problematic_molecules_1: [],
  ranking_preferences_1: DEFAULT_PREFERENCES,
  candidate_steps_1: [],
  candidate_plans_1: [],
  plan_scores_1: [],
  ranked_plans_1: [],
  chosen_revision_1: null,
  busy: null,
  error: null,
  log: [],
};

type Action =
  | { type: 'patch'; patch: Partial<State> }
  | { type: 'log'; process: number; step: string; detail: string }
  | { type: 'reset' };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'patch':
      return { ...state, ...action.patch };
    case 'log':
      return {
        ...state,
        log: [
          {
            at: new Date().toLocaleTimeString(),
            process: action.process,
            step: action.step,
            detail: action.detail,
          },
          ...state.log,
        ].slice(0, 60),
      };
    case 'reset':
      return { ...initial };
  }
}

export function useSystem() {
  const [state, dispatch] = useReducer(reducer, initial);
  const patch = useCallback((p: Partial<State>) => dispatch({ type: 'patch', patch: p }), []);
  const log = useCallback(
    (process: number, step: string, detail: string) =>
      dispatch({ type: 'log', process, step, detail }),
    [],
  );

  /** The current version of the constraints record (process 6 makes version 2+). */
  const constraints = state.route_constraints_2 ?? state.route_constraints_1;

  /* ------------------------------------------------- process 1 */
  const setProductDraft = useCallback((productDraft: string) => patch({ productDraft }), [patch]);

  const runTriage = useCallback(
    async (product: string) => {
      patch({ busy: 'triage', error: null });
      try {
        const t = await api.triage(product);
        const r1 = seedRoute(t.product_1, t.availability_1);
        patch({
          triage: t,
          route_1: r1,
          route_2: null,
          route_3: null,
          ai_routes_1: [],
          route_confidences_1: [],
          rejected: [],
          tool_selected_index: -1,
          routeVersions: [
            { key: 'route_1', identifier: 'route_1', round: 0, origin: 'seed target', route: r1 },
          ],
          comparedVersionKey: null,
          round: 0,
          manual: null,
          problematic_molecules_1: [],
          candidate_steps_1: [],
          candidate_plans_1: [],
          plan_scores_1: [],
          ranked_plans_1: [],
          chosen_revision_1: null,
          busy: null,
        });
        log(
          1,
          '[tool_1 match] → [tool_2 extract] → [tool_3 assign]',
          `availability_1=${t.availability_1} · largest_ring_1=${t.largest_ring_1} · ai_eligibility_1=${t.ai_eligibility_1}`,
        );
      } catch (e) {
        patch({ busy: null, error: (e as Error).message });
      }
    },
    [patch, log],
  );

  /* ------------------------------------------------- process 2 */
  const generate = useCallback(async () => {
    if (!state.route_1 || !state.triage) return;
    patch({ busy: 'generate', error: null });
    try {
      const out = await api.generateRoutes({
        route_1: state.route_1,
        product_1: state.triage.product_1,
        ai_eligibility_1: state.triage.ai_eligibility_1,
        route_constraints_1: constraints,
      });
      const versions: RouteVersion[] = [...state.routeVersions];
      if (out.route_2) {
        versions.push({
          key: `route_2@r0`,
          identifier: 'route_2',
          round: 0,
          origin: `tool_3 select · candidate ${out.selected_index + 1}`,
          route: out.route_2,
        });
      }
      patch({
        ai_routes_1: out.ai_routes_1,
        route_confidences_1: out.route_confidences_1,
        rejected: out.rejected,
        tool_selected_index: out.selected_index,
        route_2: out.route_2,
        route_3: null,
        routeVersions: versions,
        round: 0,
        problematic_molecules_1: [],
        ranked_plans_1: [],
        candidate_plans_1: [],
        candidate_steps_1: [],
        plan_scores_1: [],
        chosen_revision_1: null,
        busy: null,
      });
      log(
        2,
        '[model generate]~ → [tool_3 select]',
        `${out.ai_routes_1.length} candidate(s) kept, ${out.rejected.length} rejected; tool picked #${out.selected_index + 1}`,
      );
    } catch (e) {
      patch({ busy: null, error: (e as Error).message });
    }
  }, [state.route_1, state.triage, state.routeVersions, constraints, patch, log]);

  /** [tool_3 select] re-run on its own (e.g. after candidates change). */
  const reselect = useCallback(async () => {
    if (!state.ai_routes_1.length) return;
    const out = await api.selectRoute({
      ai_routes_1: state.ai_routes_1,
      route_confidences_1: state.route_confidences_1,
    });
    patch({ tool_selected_index: out.selected_index, route_2: out.route_2 });
    log(2, '[tool_3 select]', `picked candidate #${out.selected_index + 1}`);
  }, [state.ai_routes_1, state.route_confidences_1, patch, log]);

  /* ------------------------------------------------- process 3 */
  const saveManualDecomposition = useCallback(
    (reactants: string[]) => {
      if (!state.triage) return;
      const target = state.triage.product_1;
      const nodes = [
        { id: 'm0', structure: target, role: 'target' as const },
        ...reactants.map((structure, i) => ({
          id: `m${i + 1}`,
          structure,
          role: 'precursor' as const,
        })),
      ];
      const manual_route_1: RouteGraph = {
        id: 'manual_route_1',
        source: 'human',
        nodes,
        steps: [
          {
            id: 'ms1',
            productId: 'm0',
            reactantIds: reactants.map((_, i) => `m${i + 1}`),
            label: 'manual decomposition',
            source: 'human',
          },
        ],
      };
      patch({ manual: { manual_route_1, reactants_1: reactants } });
      log(3, '[human decompose]', `manual_route_1 with ${reactants.length} reactant(s)`);
    },
    [state.triage, patch, log],
  );

  /* ------------------------------------------------- process 4 */
  const confirmRoute = useCallback(
    (route: RouteGraph, origin: string) => {
      const route_3: RouteGraph = { ...route, id: 'route_3' };
      patch({
        route_3,
        routeVersions: [
          ...state.routeVersions,
          {
            key: `route_3@${Date.now()}`,
            identifier: 'route_3',
            round: state.round,
            origin,
            route: route_3,
          },
        ],
      });
      log(4, '[human select]', `route_3 ← ${origin}`);
    },
    [state.routeVersions, state.round, patch, log],
  );

  /* ------------------------------------------------- process 5 */
  const toggleProblematic = useCallback(
    (nodeId: string) => {
      const set = new Set(state.problematic_molecules_1);
      if (set.has(nodeId)) set.delete(nodeId);
      else set.add(nodeId);
      patch({ problematic_molecules_1: [...set] });
    },
    [state.problematic_molecules_1, patch],
  );

  const setPreferences = useCallback(
    (ranking_preferences_1: RankingPreferences) => patch({ ranking_preferences_1 }),
    [patch],
  );

  const computeRevisions = useCallback(async () => {
    if (!state.route_2) return;
    patch({ busy: 'revisions', error: null });
    try {
      const out = await api.computeRevisions({
        route_2: state.route_2,
        problematic_molecules_1: state.problematic_molecules_1,
        ranking_preferences_1: state.ranking_preferences_1,
      });
      patch({ ...out, chosen_revision_1: null, busy: null });
      log(
        5,
        '[tool_3 extract] → compose → evaluate → rank',
        `${out.candidate_steps_1.length} steps · ${out.candidate_plans_1.length} plans · top score ${out.ranked_plans_1[0]?.score ?? '—'}`,
      );
    } catch (e) {
      patch({ busy: null, error: (e as Error).message });
    }
  }, [state.route_2, state.problematic_molecules_1, state.ranking_preferences_1, patch, log]);

  const chooseRevision = useCallback(
    (plan: CandidatePlan | null) => {
      patch({ chosen_revision_1: plan });
      if (plan) log(5, '[human select]', `chosen_revision_1 = ${plan.id} (rank ${plan.rank})`);
    },
    [patch, log],
  );

  /** [human modify] → (route_2) : closes the process-5 loop with a new round. */
  const applyRevision = useCallback(async () => {
    if (!state.route_2 || !state.chosen_revision_1) return;
    patch({ busy: 'apply', error: null });
    try {
      const out = await api.applyRevision({
        route_2: state.route_2,
        chosen_revision_1: state.chosen_revision_1,
      });
      const round = state.round + 1;
      patch({
        route_2: out.route_2,
        round,
        routeVersions: [
          ...state.routeVersions,
          {
            key: `route_2@r${round}`,
            identifier: 'route_2',
            round,
            origin: `revision ${state.chosen_revision_1.id}`,
            route: out.route_2,
          },
        ],
        problematic_molecules_1: [],
        candidate_steps_1: [],
        candidate_plans_1: [],
        plan_scores_1: [],
        ranked_plans_1: [],
        chosen_revision_1: null,
        busy: null,
      });
      log(5, '[human modify] → (route_2)', `round ${round}: revision applied, back to the route`);
    } catch (e) {
      patch({ busy: null, error: (e as Error).message });
    }
  }, [state.route_2, state.chosen_revision_1, state.round, state.routeVersions, patch, log]);

  const revertTo = useCallback(
    (key: string) => {
      const v = state.routeVersions.find((x) => x.key === key);
      if (!v) return;
      patch({ route_2: v.route, round: v.round, problematic_molecules_1: [] });
      log(5, 'revert', `route_2 ← ${v.key} (${v.origin})`);
    },
    [state.routeVersions, patch, log],
  );

  const compareVersion = useCallback(
    (key: string | null) => patch({ comparedVersionKey: key }),
    [patch],
  );

  /* ------------------------------------------------- process 6 */
  const updateConstraints = useCallback(
    (next: RouteConstraints) => {
      const version = state.constraintsVersion + 1;
      patch({ route_constraints_2: next, constraintsVersion: version });
      log(
        6,
        '[human modify]',
        `route_constraints_${version}: maxSteps=${next.maxSteps} maxBranching=${next.maxBranching} availableLeaves=${next.requireAvailableLeaves} avoid=[${next.avoidMotifs.join(' ')}]`,
      );
    },
    [state.constraintsVersion, patch, log],
  );

  const reset = useCallback(() => dispatch({ type: 'reset' }), []);
  const clearError = useCallback(() => patch({ error: null }), [patch]);

  const derived = useMemo(
    () => ({
      constraints,
      scoreById: new Map(state.plan_scores_1.map((s) => [s.planId, s])),
      eligibility: (state.triage?.ai_eligibility_1 ?? null) as Eligibility | null,
      comparedVersion:
        state.routeVersions.find((v) => v.key === state.comparedVersionKey) ?? null,
    }),
    [constraints, state.plan_scores_1, state.triage, state.routeVersions, state.comparedVersionKey],
  );

  return {
    state,
    ...derived,
    setProductDraft,
    runTriage,
    generate,
    reselect,
    saveManualDecomposition,
    confirmRoute,
    toggleProblematic,
    setPreferences,
    computeRevisions,
    chooseRevision,
    applyRevision,
    revertTo,
    compareVersion,
    updateConstraints,
    reset,
    clearError,
  };
}

export type System = ReturnType<typeof useSystem>;
