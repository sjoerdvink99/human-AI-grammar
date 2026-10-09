import { Candidate, ConstraintGraph, Dataset, FieldRanges, Row, Segment } from '../shared/types.ts';

async function req<T>(url: string, body?: unknown, contentType = 'application/json'): Promise<T> {
  const res = await fetch(url, body === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: contentType === 'application/json' ? JSON.stringify(body) : (body as string),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data as T;
}

export type DatasetResponse = Dataset & { vocab: string[] };

export const api = {
  dataset: () => req<DatasetResponse>('/api/dataset'),
  uploadCsv: (csv: string) => req<DatasetResponse>('/api/dataset', csv, 'text/csv'),
  resetDataset: () => req<DatasetResponse>('/api/dataset', {}),
  generate: (input: Row, opts: { k?: number; graph?: ConstraintGraph | null; prefix?: string[] } = {}) =>
    req<{ candidates: Candidate[] }>('/api/generate', { input, ...opts }),
  assign: (input: Row, text: string) => req<{ segments: Segment[] }>('/api/assign', { input, text }),
  forecast: (graph: ConstraintGraph, n: number, seed: number) =>
    req<{ inputs: Row[]; results: Candidate[] }>('/api/forecast', { graph, n, seed }),
  ranges: (graph: ConstraintGraph, ranges: FieldRanges) =>
    req<{ inputs: Row[]; total: number; results: Candidate[] }>('/api/ranges', { graph, ranges }),
};
