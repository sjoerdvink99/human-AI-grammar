/**
 * Representation types of the Human-AI grammar design in `design.json`.
 *
 * Each exported type is named after a design identifier without its version suffix,
 * so `product_1` is a `Product`, `route_2` is a `Route`, and so on.
 */

/** `(product_1: artifact formal)` — the target molecule to deconstruct. */
export interface Product {
  /** SMILES as entered by the chemist. */
  smiles: string;
  /** RDKit-canonical SMILES, used as the identity of a molecule everywhere. */
  canonicalSmiles: string;
  /** Optional human-readable name. */
  name?: string;
}

/** `(availability_1: label categorical)` */
export type Availability = 'purchasable' | 'readily_available' | 'unavailable';

export const AVAILABILITY_LABELS: Record<Availability, string> = {
  purchasable: 'Commercially purchasable',
  readily_available: 'Readily available',
  unavailable: 'Not available',
};

/** `(largest_ring_1: artifact numeric)` — size of the largest ring, 0 when acyclic. */
export interface LargestRing {
  size: number;
  /** Sizes of every ring in the smallest set of smallest rings. */
  ringSizes: number[];
  atomCount: number;
}

/** `(ai_eligibility_1: label categorical)` */
export type AiEligibility = 'eligible' | 'too_complex' | 'no_deconstruction_needed';

export const AI_ELIGIBILITY_LABELS: Record<AiEligibility, string> = {
  eligible: 'AI planner can handle this molecule',
  too_complex: 'Too complex for the AI planner — allocate to the chemist',
  no_deconstruction_needed: 'Already available — no deconstruction needed',
};

/** The threshold the design fixes for `[tool_3 assign]`. */
export const LARGEST_RING_THRESHOLD = 12;

/** The full result of process 1. */
export interface Assessment {
  product_1: Product;
  availability_1: Availability;
  largest_ring_1: LargestRing;
  ai_eligibility_1: AiEligibility;
  /** Catalog entry that matched, when `tool_1` found one. */
  catalogMatch?: { name: string; supplier: string };
}

/** How a node entered the route. */
export type NodeOrigin = 'target' | 'ai' | 'manual';

/**
 * A node of `(route_*: artifact graph)`. The tree is retrosynthetic: a node is a molecule,
 * its children are the reactants of the reaction that makes it.
 */
export interface RouteNode {
  id: string;
  smiles: string;
  canonicalSmiles: string;
  origin: NodeOrigin;
  /** Name of the reaction that converts this node's children into this node. */
  reactionName?: string;
  conditions?: string;
  /** Id of the `ai_routes_1` item this node came from, for AI branches. */
  aiRouteId?: string;
  /** Depth-ordered index of the deconstruction step that produced the children. */
  stepIndex?: number;
  assessment?: Assessment;
  children: RouteNode[];
}

/** `(route_1: artifact graph)` and its later versions. */
export interface Route {
  /** Grammar version label this tree corresponds to: `route_1`, `route_2`, `route_3`. */
  version: string;
  root: RouteNode;
  /** Monotonic counter so every version is distinguishable in the history. */
  revision: number;
  note?: string;
}

/** `(route_constraints_1: instruction record)` */
export interface RouteConstraints {
  maxSteps: number;
  maxReactantsPerStep: number;
  requirePurchasableLeaves: boolean;
  avoidReactionClasses: string[];
  preferredReactionClasses: string[];
  notes: string;
}

export const DEFAULT_ROUTE_CONSTRAINTS: RouteConstraints = {
  maxSteps: 3,
  maxReactantsPerStep: 3,
  requirePurchasableLeaves: false,
  avoidReactionClasses: [],
  preferredReactionClasses: [],
  notes: '',
};

export const REACTION_CLASSES = [
  'amide coupling',
  'reductive amination',
  'Suzuki coupling',
  'Buchwald-Hartwig amination',
  'SN2 alkylation',
  'Grignard addition',
  'ester hydrolysis',
  'Wittig olefination',
  'Friedel-Crafts acylation',
  'organometallic',
  'protecting group manipulation',
  'oxidation',
  'reduction',
] as const;

/** One retro step inside a predicted route. */
export interface AiRouteStep {
  /** The molecule being deconstructed, as returned by the model (canonicalised on validation). */
  product: string;
  canonicalProduct: string;
  reactionName: string;
  reactants: string[];
  canonicalReactants: string[];
  conditions?: string;
}

/** `(ai_routes_1: artifact graph)*` with its `(route_confidences_1: evaluation numeric)*`. */
export interface AiRoute {
  id: string;
  steps: AiRouteStep[];
  /** `route_confidences_1` item for this route, in [0, 1]. */
  confidence: number;
  rationale: string;
  /** Leaves of the predicted route that `tool_1` recognises as available. */
  availableLeaves: string[];
  unavailableLeaves: string[];
}

export interface GenerateRoutesResult {
  /** `(ai_routes_1: artifact graph)*` */
  ai_routes_1: AiRoute[];
  /** `(route_confidences_1: evaluation numeric)*`, index-aligned with `ai_routes_1`. */
  route_confidences_1: number[];
  /** Routes the validator rejected, with the reason; surfaced in the UI. */
  rejected: { reason: string; raw: unknown }[];
  /** Raw model text, kept for inspection. */
  rawResponse: string;
}

/** `(reactants_1: artifact formal)*` */
export interface Reactant {
  smiles: string;
  canonicalSmiles: string;
}

/** `(manual_route_1: artifact graph)` — one deconstruction step entered by hand. */
export interface ManualRoute {
  /** Node of the route being deconstructed. */
  targetNodeId: string;
  productSmiles: string;
  reactionName: string;
  conditions?: string;
  reactants_1: Reactant[];
}

export type ProblemKind =
  | 'low_yield'
  | 'hazardous'
  | 'expensive'
  | 'unavailable'
  | 'low_selectivity';

export const PROBLEM_LABELS: Record<ProblemKind, string> = {
  low_yield: 'Low yield',
  hazardous: 'Hazardous',
  expensive: 'Expensive',
  unavailable: 'Not available',
  low_selectivity: 'Poor selectivity',
};

/** `(problematic_molecules_1: selection formal)*` */
export interface ProblematicMolecule {
  nodeId: string;
  smiles: string;
  problem: ProblemKind;
}

export type RankingCriterion =
  | 'problem_coverage'
  | 'fewest_changes'
  | 'step_recency'
  | 'availability_gain'
  | 'ai_replan_ability';

export const RANKING_CRITERIA: { key: RankingCriterion; label: string; hint: string }[] = [
  {
    key: 'problem_coverage',
    label: 'Problem coverage',
    hint: 'How many of the marked molecules the plan addresses',
  },
  {
    key: 'fewest_changes',
    label: 'Fewest changes',
    hint: 'How little of the existing route the plan discards',
  },
  {
    key: 'step_recency',
    label: 'Late steps first',
    hint: 'Prefers revising steps near the problems over early ones',
  },
  {
    key: 'availability_gain',
    label: 'Availability gain',
    hint: 'How many unavailable leaves the plan removes from the route',
  },
  {
    key: 'ai_replan_ability',
    label: 'AI can re-plan',
    hint: 'Whether the AI planner is eligible for the molecules the plan reopens',
  },
];

/** `(ranking_preferences_1: instruction record)` */
export interface RankingPreferences {
  weights: Record<RankingCriterion, number>;
}

export const DEFAULT_RANKING_PREFERENCES: RankingPreferences = {
  weights: {
    problem_coverage: 1,
    fewest_changes: 0.5,
    step_recency: 0.5,
    availability_gain: 0.5,
    ai_replan_ability: 0.25,
  },
};

/** `(candidate_steps_1: selection graph)*` — an earlier manual step that could be revised. */
export interface CandidateStep {
  id: string;
  /** Node whose deconstruction would be redone. */
  nodeId: string;
  smiles: string;
  reactionName: string;
  /** Depth of the node in the tree; 0 is the target. */
  depth: number;
  /** Marked molecules that sit under this step. */
  addressesNodeIds: string[];
  /** Number of nodes that would be discarded by redoing this step. */
  discardedNodeCount: number;
}

/** `(candidate_plans_1: selection graph)*` and, once ranked, `(ranked_plans_1: …)*`. */
export interface CandidatePlan {
  id: string;
  stepIds: string[];
  steps: CandidateStep[];
  /** Union of marked molecules the plan addresses. */
  addressesNodeIds: string[];
  discardedNodeCount: number;
  description: string;
}

/** `(plan_scores_1: evaluation numeric)*` */
export interface PlanScore {
  planId: string;
  total: number;
  perCriterion: Record<RankingCriterion, number>;
}

export interface RevisionResult {
  candidate_steps_1: CandidateStep[];
  candidate_plans_1: CandidatePlan[];
  plan_scores_1: PlanScore[];
  ranked_plans_1: CandidatePlan[];
}

/** One entry of the process trace shown in the UI. */
export interface TraceEntry {
  at: number;
  process: number;
  /** Grammar notation of the transformation, e.g. `[tool_2 extract]`. */
  transform: string;
  /** Resulting state, in grammar notation. */
  produces: string;
  detail: string;
}
