import type { AlignmentScore, ApproximateMode, Correspondence, Graph, Match, MatchEmbedding, OverviewPoint, QueryGraph, SearchResult } from '../shared/types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j as T;
}

export interface DatabaseResponse {
  graphDatabase: Graph[];
  status: { phase: string; error: string | null };
  databaseOverview: OverviewPoint[];
  matchEmbeddings: MatchEmbedding[];
}

export const api = {
  database: async (): Promise<DatabaseResponse> => (await fetch('/api/database')).json(),
  preprocess: () => post<{ phase: string }>('/api/preprocess', {}),
  search: (query: QueryGraph) => post<SearchResult>('/api/search', { query }),
  approximate: (query: QueryGraph, matches: Match[], mode: ApproximateMode) =>
    post<{ perturbedQueries: QueryGraph[]; finalQuery: QueryGraph; matches: Match[]; rounds: { query: QueryGraph; newMatches: Match[] }[] }>(
      '/api/approximate',
      { query, matches, mode },
    ),
  approximateAlign: (query: QueryGraph, matches: Match[]) =>
    post<{ alignmentScores: AlignmentScore[]; correspondences: Correspondence[] }>('/api/approximate/align', { query, matches }),
};
