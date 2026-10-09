/** Thin client over the server endpoints; one function per transformation it runs. */
import type {
  Assessment,
  CandidatePlan,
  CandidateStep,
  GenerateRoutesResult,
  PlanScore,
  ProblematicMolecule,
  RankingPreferences,
  Route,
  RouteConstraints,
} from '../shared/types';

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let payload: any;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`unexpected response from ${path}: ${text.slice(0, 200)}`);
  }
  if (!res.ok) throw new Error(payload.error ?? `request to ${path} failed`);
  return payload as T;
}

/** Process 1 */
export function assess(smiles: string, name?: string): Promise<Assessment> {
  return post<Assessment>('/api/assess', { smiles, name });
}

export interface StructureCheck {
  input: string;
  valid: boolean;
  canonicalSmiles?: string;
  availability_1?: string;
  catalogName?: string;
  error?: string;
}

/** Process 3 — validation behind the structure editor */
export function validateStructures(smiles: string[]): Promise<{ results: StructureCheck[] }> {
  return post('/api/validate-structure', { smiles });
}

/** Process 2 */
export function requestAiRoutes(args: {
  assessment: Assessment;
  route: Route;
  targetNodeId: string;
  constraints: RouteConstraints;
}): Promise<GenerateRoutesResult & { selectedRouteId: string | null }> {
  return post('/api/ai-routes', args);
}

/** Process 5 */
export function requestRevisions(args: {
  route: Route;
  problematicMolecules: ProblematicMolecule[];
  rankingPreferences: RankingPreferences;
}): Promise<{
  candidate_steps_1: CandidateStep[];
  candidate_plans_1: CandidatePlan[];
  plan_scores_1: PlanScore[];
  ranked_plans_1: CandidatePlan[];
}> {
  return post('/api/revisions', args);
}

export function depictUrl(smiles: string, w = 200, h = 140): string {
  return `/api/depict?smiles=${encodeURIComponent(smiles)}&w=${w}&h=${h}`;
}
