import type {
  CandidatePlan,
  CandidateStep,
  PlanScore,
  RankingPreferences,
  RouteConstraints,
  RouteGraph,
  Triage,
} from './types';

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`bad response from ${path}: ${text.slice(0, 200)}`);
  }
  if (!res.ok) {
    const d = data as { error?: string; detail?: string };
    throw new Error(d.error ?? `${path} failed with ${res.status}`);
  }
  return data as T;
}

/** process 1 · [tool_1 match] → [tool_2 extract] → [tool_3 assign] */
export const triage = (product_1: string) => post<Triage>('/api/p1/triage', { product_1 });

export interface GenerateResult {
  ai_routes_1: RouteGraph[];
  route_confidences_1: number[];
  rejected: { index: number; reasons: string[]; confidence: number | null }[];
  selected_index: number;
  route_2: RouteGraph | null;
  prompt_chars: number;
}

/** process 2 · [model generate]~ followed by [tool_3 select] */
export const generateRoutes = (payload: {
  route_1: RouteGraph;
  product_1: string;
  ai_eligibility_1: string;
  route_constraints_1: RouteConstraints;
}) => post<GenerateResult>('/api/p2/generate', payload);

/** process 2 · [tool_3 select] on its own */
export const selectRoute = (payload: {
  ai_routes_1: RouteGraph[];
  route_confidences_1: number[];
}) => post<{ selected_index: number; route_2: RouteGraph | null }>('/api/p2/select', payload);

export interface RevisionResult {
  candidate_steps_1: CandidateStep[];
  candidate_plans_1: CandidatePlan[];
  plan_scores_1: PlanScore[];
  ranked_plans_1: CandidatePlan[];
}

/** process 5 · [tool_3 extract] → [tool_3 compose] → [tool_3 evaluate] → [tool_3 rank] */
export const computeRevisions = (payload: {
  route_2: RouteGraph;
  problematic_molecules_1: string[];
  ranking_preferences_1: RankingPreferences;
}) => post<RevisionResult>('/api/p5/revisions', payload);

/** process 5 · [human modify] — apply the chosen revision to the working route */
export const applyRevision = (payload: { route_2: RouteGraph; chosen_revision_1: CandidatePlan }) =>
  post<{ route_2: RouteGraph }>('/api/p5/apply', payload);
