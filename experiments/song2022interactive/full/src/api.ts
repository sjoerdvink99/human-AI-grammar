import type { AlignmentScore, DatabaseOverview, Graph, Match, MatchEmbeddings, PrepareStatus } from '../shared/types';

async function j<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error ?? r.statusText);
  return data as T;
}

export const api = {
  database: () => j<Graph[]>('/api/database'),
  prepareStatus: () => j<{ status: PrepareStatus; overview: DatabaseOverview | null; matchEmbeddings: MatchEmbeddings | null }>('/api/prepare'),
  prepare: (force: boolean) => j<{ status: PrepareStatus }>('/api/prepare', { force }),
  /** [model_1 match] */
  match: (query: Graph, exclude: string[] = []) => j<{ matches: Match[] }>('/api/match', { query, exclude }),
  /** [model_2 match] */
  align: (pairs: { query: Graph; graphId: string }[]) => j<{ scores: AlignmentScore[] }>('/api/align', { pairs }),
};
