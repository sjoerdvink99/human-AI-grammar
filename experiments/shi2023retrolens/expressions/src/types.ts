/**
 * Types named after the identifiers in design.json (version suffix dropped).
 */

export type Availability = 'in_stock' | 'not_in_stock';
export type Eligibility = 'eligible' | 'ineligible' | 'already_available';

/** (product_1: artifact formal) */
export type Product = string;

/** A node of an (…: artifact graph) route. */
export interface RouteNode {
  id: string;
  structure: string;
  role: 'target' | 'precursor';
  availability?: Availability;
}

/** A step of a route: one product made from one or more reactants. */
export interface RouteStep {
  id: string;
  productId: string;
  reactantIds: string[];
  label: string;
  source?: 'model' | 'revision' | 'human';
}

/** (route_1 / route_2 / route_3 / ai_routes_1 / manual_route_1: artifact graph) */
export interface RouteGraph {
  id: string;
  source: 'seed' | 'model' | 'human';
  rationale?: string;
  nodes: RouteNode[];
  steps: RouteStep[];
}

/** (route_constraints_1: instruction record) */
export interface RouteConstraints {
  maxSteps: number;
  maxBranching: number;
  requireAvailableLeaves: boolean;
  avoidMotifs: string[];
  notes: string;
  candidateCount: number;
}

/** (ranking_preferences_1: instruction record) */
export interface RankingPreferences {
  weights: { feasibility: number; availability: number; brevity: number };
  strategy: 'balanced' | 'shortest' | 'stock_first' | 'most_feasible';
}

/** (candidate_steps_1: selection graph)* */
export interface CandidateStep {
  id: string;
  targetNodeId: string;
  targetStructure: string;
  templateId: string;
  label: string;
  prior: number;
  reactants: string[];
}

/** (candidate_plans_1 / ranked_plans_1: selection graph)* */
export interface CandidatePlan {
  id: string;
  steps: CandidateStep[];
  newLeaves: string[];
  rank?: number;
  score?: number;
}

/** (plan_scores_1: evaluation numeric)* */
export interface PlanScore {
  planId: string;
  score: number;
  components: { feasibility: number; availability: number; brevity: number };
  availableLeaves: string[];
}

/** Process 1 result bundle. */
export interface Triage {
  product_1: Product;
  availability_1: Availability;
  availability_detail: { availability: Availability; catalogSize: number; matched: string | null };
  largest_ring_1: number;
  ring_sizes: number[];
  ai_eligibility_1: Eligibility;
  eligibility_reasons: string[];
}

/** A kept version of the working route, so earlier rounds stay comparable. */
export interface RouteVersion {
  key: string;
  identifier: 'route_1' | 'route_2' | 'route_3';
  round: number;
  origin: string;
  route: RouteGraph;
}

/** (reactants_1: artifact formal)* paired with (manual_route_1: artifact graph) */
export interface ManualDecomposition {
  manual_route_1: RouteGraph;
  reactants_1: string[];
}
