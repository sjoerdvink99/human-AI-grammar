import type { Annotation, Project, Proposal, Segment, ConsistencyReport, Interval, ScorerWeights } from '../../shared/types';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? `${r.status} ${r.statusText}`);
  return data as T;
}

export const api = {
  list: () => req<{ id: string; name: string; createdAt: string; frames: number; annotations: number }[]>('GET', '/api/projects'),
  create: (b: { name: string; duration: number; fps: number; width: number; height: number }) => req<Project>('POST', '/api/projects', b),
  get: (id: string) => req<Project>('GET', `/api/projects/${id}`),
  remove: (id: string) => req('DELETE', `/api/projects/${id}`),
  patch: (id: string, b: Partial<Pick<Project, 'labelSchema' | 'threshold' | 'name'>>) => req<Project>('PATCH', `/api/projects/${id}`, b),
  uploadMedia: (id: string, b: { frames: unknown[]; clips: unknown[] }) => req('POST', `/api/projects/${id}/media`, b),
  extract: (id: string, fi: number) => req<Proposal[]>('POST', `/api/projects/${id}/frames/${fi}/extract`),
  assign: (id: string, fi: number) => req<Proposal[]>('POST', `/api/projects/${id}/frames/${fi}/assign`),
  evaluate: (id: string, fi: number) => req<{ proposals: Proposal[]; suggestions: Proposal[] }>('POST', `/api/projects/${id}/frames/${fi}/evaluate`),
  addAnnotation: (id: string, a: Partial<Annotation>) => req<Annotation>('POST', `/api/projects/${id}/annotations`, a),
  deleteAnnotation: (id: string, aid: string) => req('DELETE', `/api/projects/${id}/annotations/${aid}`),
  buildSegments: (id: string, maxGap: number) => req<{ expandedCount: number; interpolatedCount: number; report: ConsistencyReport; intervals: Interval[]; segments: Segment[] }>('POST', `/api/projects/${id}/build-segments`, { maxGap }),
  propagate: (id: string, b: { annotationId: string; shotThreshold: number; stopAtSilence: boolean; maxSeconds: number }) => req<Segment>('POST', `/api/projects/${id}/propagate`, b),
  addSegment: (id: string, s: Segment) => req<Segment[]>('POST', `/api/projects/${id}/segments`, s),
  putSegments: (id: string, s: Segment[]) => req<Segment[]>('PUT', `/api/projects/${id}/segments`, s),
  train: (id: string) => req<{ scorer: ScorerWeights; positives: number; negatives: number }>('POST', `/api/projects/${id}/train`),
};
