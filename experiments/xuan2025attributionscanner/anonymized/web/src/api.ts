import type { Analysis, Annotation, AnnotationScore, Job, ModelVersion } from '../../server/types.ts';
export type { Analysis, Annotation, AnnotationScore, Job, ModelVersion };

export interface DatasetSummary {
  name: string;
  classes: string[];
  concepts: string[];
  counts: { train: number; test: number };
  models: ModelVersion[];
  runs: { modelVersion: number; accuracy: number; createdAt: string; n: number }[];
}
export interface Point {
  id: string;
  x: number;
  y: number;
  cluster: number;
  label: string;
  prediction: string;
  confidence: number;
  url: string;
}
export type Run = Analysis & { points: Point[] };
export interface ClusterImage {
  id: string;
  url: string;
  overlayUrl: string;
  saliency: number[];
  label: string;
  prediction: string;
  confidence: number;
  correct: boolean;
}
export interface AnnotationState {
  annotations: Annotation[];
  scores: AnnotationScore[];
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? r.statusText);
  return body as T;
}

export const api = {
  datasets: () => req<DatasetSummary[]>('/api/datasets'),
  analyse: (dataset: string, modelVersion: number) =>
    req<Job>('/api/analyse', { method: 'POST', body: JSON.stringify({ dataset, modelVersion }) }),
  fix: (dataset: string, modelVersion: number) => req<Job>('/api/fix', { method: 'POST', body: JSON.stringify({ dataset, modelVersion }) }),
  job: (id: string) => req<Job>(`/api/jobs/${id}`),
  run: (ds: string, v: number) => req<Run>(`/api/runs/${ds}/${v}`),
  cluster: (ds: string, v: number, c: number) => req<ClusterImage[]>(`/api/runs/${ds}/${v}/clusters/${c}`),
  annotations: (ds: string, v: number) => req<AnnotationState>(`/api/annotations/${ds}/${v}`),
  saveAnnotation: (ds: string, v: number, a: Partial<Annotation>) =>
    req<AnnotationState>(`/api/annotations/${ds}/${v}`, { method: 'POST', body: JSON.stringify(a) }),
  deleteAnnotation: (ds: string, v: number, id: string) => req<AnnotationState>(`/api/annotations/${ds}/${v}/${id}`, { method: 'DELETE' }),
};

export const pct = (x: number) => `${Math.round(x * 100)}%`;
