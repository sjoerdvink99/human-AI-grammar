import type { LabeledExample, SegmentationResult, SegmentLabel, SessionCreated, StyleProgram, MeshData } from '../../shared/types';

async function req<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  samples: () => req<string[]>('/api/samples'),
  examples: () => req<{ source: string; examples: LabeledExample[] }>('/api/examples'),
  uploadExamples: (examples: unknown) => req<{ source: string; count: number }>('/api/examples', examples),
  resetExamples: () => req<{ source: string; count: number }>('/api/examples/reset', {}),
  /** process 1 tool steps */
  startFromSample: (sample: string) => req<SessionCreated>('/api/session', { sample }),
  startFromUpload: (name: string, positions: number[], upAxis: 'y' | 'z') => req<SessionCreated>('/api/session', { name, positions, upAxis }),
  /** process 2 */
  resegment: (id: string, segmentCount: number) => req<SegmentationResult>(`/api/session/${id}/resegment`, { segmentCount }),
  /** [model modify]~ */
  stylize: (id: string, labels: SegmentLabel[], stylePrompt: string) =>
    req<{ program: StyleProgram; warnings: string[]; mesh: MeshData; maxDisplacement: number }>(`/api/session/${id}/stylize`, { labels, stylePrompt }),
};
