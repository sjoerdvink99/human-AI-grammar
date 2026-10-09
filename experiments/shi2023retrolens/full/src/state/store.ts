/**
 * The representation state of the design, in one place.
 *
 * Every field is named after a design identifier (without its version suffix for things the design
 * versions, such as `route`), and every action is one transformation of one process. Nothing else
 * in the UI mutates state.
 */
import {
  DEFAULT_RANKING_PREFERENCES,
  DEFAULT_ROUTE_CONSTRAINTS,
  type AiRoute,
  type Assessment,
  type CandidatePlan,
  type CandidateStep,
  type ManualRoute,
  type PlanScore,
  type ProblematicMolecule,
  type ProblemKind,
  type RankingCriterion,
  type RankingPreferences,
  type Route,
  type RouteConstraints,
  type TraceEntry,
} from '../../shared/types';
import {
  applyManualRoute,
  applyRevision,
  findNode,
  graftAiRoute,
  initialRoute,
  leaves,
} from '../../shared/route';
import * as api from '../api';

export interface AppState {
  /** Process 1: the assessment of the overall target molecule. */
  assessment?: Assessment;
  /** Process 1 applied to each molecule in the tree, keyed by node id. */
  nodeAssessments: Record<string, Assessment>;
  assessing: boolean;
  assessError?: string;

  /** Every version of `(route_*: artifact graph)`, oldest first. */
  routeHistory: Route[];
  /** Which version is on screen; earlier versions stay available for comparison and revert. */
  routeIndex: number;

  /** Process 2 */
  ai_routes_1: AiRoute[];
  route_confidences_1: number[];
  aiTargetNodeId?: string;
  selectedAiRouteId?: string;
  rejectedRoutes: { reason: string; raw: unknown }[];
  generating: boolean;
  modelError?: string;

  /** Process 6: `route_constraints_1` and its later versions. */
  route_constraints: RouteConstraints;
  constraintsVersion: number;

  /** Process 3 */
  selectedNodeId?: string;
  manual_route_1?: ManualRoute;

  /** Process 5 */
  problematic_molecules_1: ProblematicMolecule[];
  ranking_preferences_1: RankingPreferences;
  candidate_steps_1: CandidateStep[];
  candidate_plans_1: CandidatePlan[];
  plan_scores_1: PlanScore[];
  ranked_plans_1: CandidatePlan[];
  chosen_revision_1?: CandidatePlan;
  recommending: boolean;
  revisionError?: string;
  /** Rounds of process 5 already completed, so the loop is visible. */
  revisionRounds: { at: number; planId: string; description: string; routeRevision: number }[];

  trace: TraceEntry[];
}

const STORAGE_KEY = 'system-x-state-v1';

const initialState: AppState = {
  nodeAssessments: {},
  assessing: false,
  routeHistory: [],
  routeIndex: -1,
  ai_routes_1: [],
  route_confidences_1: [],
  rejectedRoutes: [],
  generating: false,
  route_constraints: DEFAULT_ROUTE_CONSTRAINTS,
  constraintsVersion: 1,
  problematic_molecules_1: [],
  ranking_preferences_1: DEFAULT_RANKING_PREFERENCES,
  candidate_steps_1: [],
  candidate_plans_1: [],
  plan_scores_1: [],
  ranked_plans_1: [],
  recommending: false,
  revisionRounds: [],
  trace: [],
};

type Listener = () => void;

class Store {
  private state: AppState = load() ?? initialState;
  private listeners = new Set<Listener>();

  getState = (): AppState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    save(this.state);
    this.listeners.forEach((l) => l());
  }

  private trace(entry: Omit<TraceEntry, 'at'>): void {
    this.state = { ...this.state, trace: [...this.state.trace, { ...entry, at: Date.now() }] };
  }

  /** The route version currently on screen. */
  currentRoute(): Route | undefined {
    return this.state.routeHistory[this.state.routeIndex];
  }

  private pushRoute(route: Route, patch: Partial<AppState> = {}): void {
    // Versions after the one being viewed are discarded, as in any undo history.
    const history = [...this.state.routeHistory.slice(0, this.state.routeIndex + 1), route];
    this.set({ ...patch, routeHistory: history, routeIndex: history.length - 1 });
  }

  // ---------------------------------------------------------------- process 1

  /**
   * Process 1 for the overall target: `[tool_1 match] -> [tool_2 extract] -> [tool_3 assign]`,
   * then `route_1` is the single-node tree holding that molecule.
   */
  async submitProduct(smiles: string, name?: string): Promise<void> {
    this.set({ assessing: true, assessError: undefined });
    try {
      const assessment = await api.assess(smiles, name);
      const route = initialRoute(assessment);
      this.trace({
        process: 1,
        transform: '[tool_1 match] -> [tool_2 extract] -> [tool_3 assign]',
        produces:
          '(product_1: artifact formal) + (availability_1: label categorical) + (largest_ring_1: artifact numeric) + (ai_eligibility_1: label categorical)',
        detail: `${assessment.product_1.canonicalSmiles}: ${assessment.availability_1}, largest ring ${assessment.largest_ring_1.size}, ${assessment.ai_eligibility_1}`,
      });
      this.set({
        assessment,
        assessing: false,
        nodeAssessments: { [route.root.id]: assessment },
        routeHistory: [route],
        routeIndex: 0,
        selectedNodeId: route.root.id,
        ai_routes_1: [],
        route_confidences_1: [],
        rejectedRoutes: [],
        selectedAiRouteId: undefined,
        aiTargetNodeId: undefined,
        problematic_molecules_1: [],
        candidate_steps_1: [],
        candidate_plans_1: [],
        plan_scores_1: [],
        ranked_plans_1: [],
        chosen_revision_1: undefined,
        revisionRounds: [],
        manual_route_1: undefined,
      });
    } catch (err) {
      this.set({ assessing: false, assessError: (err as Error).message });
    }
  }

  /** Process 1 applied to every molecule that is currently an open leaf of the route. */
  async assessOpenLeaves(): Promise<void> {
    const route = this.currentRoute();
    if (!route) return;
    const pending = leaves(route.root).filter((n) => !this.state.nodeAssessments[n.id]);
    if (pending.length === 0) return;
    this.set({ assessing: true });
    const next = { ...this.state.nodeAssessments };
    for (const node of pending) {
      try {
        next[node.id] = await api.assess(node.smiles);
      } catch {
        // A molecule the toolkit cannot parse is left unassessed and shown as unknown.
      }
    }
    this.trace({
      process: 1,
      transform: '[tool_1 match] -> [tool_2 extract] -> [tool_3 assign]',
      produces: '(availability_1: label categorical) + (largest_ring_1: artifact numeric) + (ai_eligibility_1: label categorical)',
      detail: `assessed ${pending.length} open molecule(s) in the route`,
    });
    this.set({ nodeAssessments: next, assessing: false });
  }

  selectNode(nodeId: string | undefined): void {
    this.set({ selectedNodeId: nodeId });
  }

  viewRouteVersion(index: number): void {
    this.set({ routeIndex: Math.max(0, Math.min(index, this.state.routeHistory.length - 1)) });
  }

  // ---------------------------------------------------------------- process 2

  /**
   * Process 2: `[model generate]~` then `[tool_3 select]`. The highest-confidence route is grafted
   * into the existing tree, taking `route_1` to `route_2`.
   */
  async generateAiRoutes(targetNodeId: string): Promise<void> {
    const route = this.currentRoute();
    if (!route) return;
    const node = findNode(route, targetNodeId);
    const assessment = this.state.nodeAssessments[targetNodeId];
    if (!node || !assessment) {
      this.set({ modelError: 'This molecule has not been assessed yet.' });
      return;
    }
    if (assessment.ai_eligibility_1 !== 'eligible') {
      this.set({
        modelError: `tool_3 allocated this molecule to the chemist (ai_eligibility_1 = ${assessment.ai_eligibility_1}).`,
      });
      return;
    }
    this.set({ generating: true, modelError: undefined, rejectedRoutes: [] });
    try {
      const result = await api.requestAiRoutes({
        assessment,
        route,
        targetNodeId,
        constraints: this.state.route_constraints,
      });
      this.trace({
        process: 2,
        transform: '[model generate]~',
        produces: '(ai_routes_1: artifact graph)* + (route_confidences_1: evaluation numeric)*',
        detail: `${result.ai_routes_1.length} route(s) accepted, ${result.rejected.length} rejected by validation`,
      });
      if (result.ai_routes_1.length === 0) {
        this.set({
          generating: false,
          ai_routes_1: [],
          route_confidences_1: [],
          rejectedRoutes: result.rejected,
          modelError:
            'Every predicted route failed validation against the constraints. Adjust the constraints or regenerate.',
        });
        return;
      }
      const selected =
        result.ai_routes_1.find((r) => r.id === result.selectedRouteId) ?? result.ai_routes_1[0];
      const route_2 = graftAiRoute(route, targetNodeId, selected, 'route_2');
      this.trace({
        process: 2,
        transform: '[tool_3 select]',
        produces: '(route_2: artifact graph)',
        detail: `selected ${selected.id} with the highest confidence ${selected.confidence.toFixed(2)}`,
      });
      this.pushRoute(route_2, {
        generating: false,
        ai_routes_1: result.ai_routes_1,
        route_confidences_1: result.route_confidences_1,
        rejectedRoutes: result.rejected,
        selectedAiRouteId: selected.id,
        aiTargetNodeId: targetNodeId,
      });
      await this.assessOpenLeaves();
    } catch (err) {
      this.set({ generating: false, modelError: (err as Error).message });
    }
  }

  // ---------------------------------------------------------------- process 3

  /**
   * Process 3: `[human decompose]` produces `manual_route_1` + `reactants_1*`, which the
   * application incorporates into the tree, replacing any downstream steps.
   */
  async applyManualDeconstruction(manual: ManualRoute): Promise<void> {
    const route = this.currentRoute();
    if (!route) return;
    this.trace({
      process: 3,
      transform: '[human decompose]',
      produces: '(manual_route_1: artifact graph) + (reactants_1: artifact formal)*',
      detail: `${manual.productSmiles} via ${manual.reactionName} into ${manual.reactants_1
        .map((r) => r.smiles)
        .join(' + ')}`,
    });
    // The hand-entered step takes the tree to a new version; processes 4-6 start from `route_2`.
    const next = applyManualRoute(route, manual, 'route_2');
    this.pushRoute(next, { manual_route_1: manual });
    await this.assessOpenLeaves();
  }

  // ---------------------------------------------------------------- process 4

  /** Process 4: `[human select]` on the alternatives sidebar, giving `route_3`. */
  async selectAlternativeRoute(aiRouteId: string): Promise<void> {
    const route = this.currentRoute();
    const targetNodeId = this.state.aiTargetNodeId;
    const alternative = this.state.ai_routes_1.find((r) => r.id === aiRouteId);
    if (!route || !targetNodeId || !alternative) return;
    const route_3 = graftAiRoute(route, targetNodeId, alternative, 'route_3');
    this.trace({
      process: 4,
      transform: '[human select]',
      produces: '(route_3: artifact graph)',
      detail: `replaced the displayed AI branch with ${alternative.id} (confidence ${alternative.confidence.toFixed(2)})`,
    });
    this.pushRoute(route_3, { selectedAiRouteId: aiRouteId });
    await this.assessOpenLeaves();
  }

  // ---------------------------------------------------------------- process 5

  /** Process 5 step 1: `[human select]` marks a molecule as problematic. */
  markProblematic(nodeId: string, problem: ProblemKind): void {
    const route = this.currentRoute();
    const node = route && findNode(route, nodeId);
    if (!node) return;
    const existing = this.state.problematic_molecules_1.filter((p) => p.nodeId !== nodeId);
    const next: ProblematicMolecule[] = [...existing, { nodeId, smiles: node.smiles, problem }];
    this.trace({
      process: 5,
      transform: '[human select]',
      produces: '(problematic_molecules_1: selection formal)*',
      detail: `marked ${node.smiles} as ${problem}`,
    });
    this.set({ problematic_molecules_1: next });
  }

  unmarkProblematic(nodeId: string): void {
    this.set({
      problematic_molecules_1: this.state.problematic_molecules_1.filter((p) => p.nodeId !== nodeId),
    });
  }

  /** Process 5 step 2: `[human specify]` sets `ranking_preferences_1`. */
  setRankingWeight(criterion: RankingCriterion, weight: number): void {
    const weights = { ...this.state.ranking_preferences_1.weights, [criterion]: weight };
    this.trace({
      process: 5,
      transform: '[human specify]',
      produces: '(ranking_preferences_1: instruction record)',
      detail: `${criterion} weight set to ${weight.toFixed(2)}`,
    });
    this.set({ ranking_preferences_1: { weights } });
  }

  /** Process 5 steps 3-6: the four `tool_3` transformations, run together. */
  async recommendRevisions(): Promise<void> {
    const route = this.currentRoute();
    if (!route || this.state.problematic_molecules_1.length === 0) return;
    this.set({ recommending: true, revisionError: undefined, chosen_revision_1: undefined });
    try {
      const result = await api.requestRevisions({
        route,
        problematicMolecules: this.state.problematic_molecules_1,
        rankingPreferences: this.state.ranking_preferences_1,
      });
      this.trace({
        process: 5,
        transform: '[tool_3 extract] -> [tool_3 compose] -> [tool_3 evaluate] -> [tool_3 rank]',
        produces: '(ranked_plans_1: selection graph)* + (plan_scores_1: evaluation numeric)*',
        detail: `${result.candidate_steps_1.length} candidate step(s), ${result.candidate_plans_1.length} plan(s) ranked`,
      });
      this.set({
        recommending: false,
        candidate_steps_1: result.candidate_steps_1,
        candidate_plans_1: result.candidate_plans_1,
        plan_scores_1: result.plan_scores_1,
        ranked_plans_1: result.ranked_plans_1,
      });
    } catch (err) {
      this.set({ recommending: false, revisionError: (err as Error).message });
    }
  }

  /** Process 5 step 7: `[human select]` picks a plan, giving `chosen_revision_1`. */
  chooseRevision(planId: string): void {
    const plan = this.state.ranked_plans_1.find((p) => p.id === planId);
    if (!plan) return;
    this.trace({
      process: 5,
      transform: '[human select]',
      produces: '(chosen_revision_1: selection graph)',
      detail: plan.description,
    });
    this.set({ chosen_revision_1: plan });
  }

  /**
   * Process 5 step 8: `[human modify]` applies the chosen revision and the process returns to
   * `route_2` — the loop the design closes. The previous version stays in the history.
   */
  async applyChosenRevision(): Promise<void> {
    const route = this.currentRoute();
    const plan = this.state.chosen_revision_1;
    if (!route || !plan) return;
    const revised = applyRevision(route, plan);
    this.trace({
      process: 5,
      transform: '[human modify]',
      produces: '(route_2: artifact graph)',
      detail: `${plan.description} — reopened ${plan.steps.length} step(s); round ${this.state.revisionRounds.length + 1}`,
    });
    this.pushRoute(revised, {
      chosen_revision_1: undefined,
      problematic_molecules_1: [],
      candidate_steps_1: [],
      candidate_plans_1: [],
      plan_scores_1: [],
      ranked_plans_1: [],
      revisionRounds: [
        ...this.state.revisionRounds,
        {
          at: Date.now(),
          planId: plan.id,
          description: plan.description,
          routeRevision: revised.revision,
        },
      ],
    });
    await this.assessOpenLeaves();
  }

  // ---------------------------------------------------------------- process 6

  /** Process 6: `[human modify]` on the constraints, giving `route_constraints_2`. */
  updateConstraints(constraints: RouteConstraints): void {
    const version = this.state.constraintsVersion + 1;
    this.trace({
      process: 6,
      transform: '[human modify]',
      produces: `(route_constraints_${version}: instruction record)`,
      detail: `max ${constraints.maxSteps} steps, max ${constraints.maxReactantsPerStep} reactants/step${
        constraints.requirePurchasableLeaves ? ', purchasable leaves required' : ''
      }${constraints.avoidReactionClasses.length ? `, avoiding ${constraints.avoidReactionClasses.join('/')}` : ''}`,
    });
    this.set({ route_constraints: constraints, constraintsVersion: version });
  }

  reset(): void {
    this.state = initialState;
    save(this.state);
    this.listeners.forEach((l) => l());
  }
}

function save(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage being unavailable only costs persistence.
  }
}

function load(): AppState | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as AppState;
    return {
      ...initialState,
      ...parsed,
      generating: false,
      assessing: false,
      recommending: false,
      modelError: undefined,
    };
  } catch {
    return undefined;
  }
}

export const store = new Store();
