import type { Graph, GraphEmbedding, NodeEmbedding, NodeScore, QueryGraph } from '../../shared/types.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? res.statusText);
  return json as T;
}

export interface Process1State {
  r1: Graph[];
  r2: GraphEmbedding[] | null;
  r3: NodeEmbedding[] | null;
  status: { r2: string; r3: string; error?: string };
}

export const api = {
  process1: async (): Promise<Process1State> => (await fetch('/api/process1')).json(),
  retryProcess1: () => post('/api/process1/retry', {}),
  uploadCollection: (graphs: Graph[]) => post('/api/collection', graphs),
  /** [model_1 match] */
  model1Match: (query: QueryGraph, candidateIds?: string[]) =>
    post<{ matches: { graphId: string; confidence: number }[] }>('/api/model1/match', { query, candidateIds }),
  /** [model_2 match] */
  model2Match: (query: QueryGraph, graphIds: string[]) =>
    post<{ scores: NodeScore[] }>('/api/model2/match', { query, graphIds }),
};
