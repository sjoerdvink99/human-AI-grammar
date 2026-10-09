import type {
  ClusterMemberships,
  ClusterModifiersResponse,
  GenerationSettings,
  ImageItem,
  ImageLayout,
  ImageModifiersResponse,
  SubjectHistory,
} from '../../shared/types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: r.statusText }));
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j as T;
}

export const api = {
  corpus: () => fetch('/api/corpus').then((r) => r.json()) as Promise<{ communityPrompts: number; modifiers: number }>,
  images: () => fetch('/api/images').then((r) => r.json()) as Promise<ImageItem[]>,
  extendSubject: (atomicSubject: string) =>
    post<{ subjectSuggestions: string[]; subjectHistory: SubjectHistory }>('/api/subject/extend', { atomicSubject }),
  steerSubject: (subjectHistory: SubjectHistory, steeringInstruction: string) =>
    post<{ subjectSuggestions: string[]; subjectHistory: SubjectHistory }>('/api/subject/steer', { subjectHistory, steeringInstruction }),
  extendStyle: (subjectSuggestions: string[], atomicStyle: string) =>
    post<{ retrievedExamples: string[]; styledPrompts: string[] }>('/api/style/extend', { subjectSuggestions, atomicStyle }),
  generate: (imagePrompt: string, negativePrompt: string, generationSettings: GenerationSettings) =>
    post<{ images: ImageItem[]; errors: string[] }>('/api/images/generate', { imagePrompt, negativePrompt, generationSettings }),
  imageModifiers: (id: string, imagePrompt: string) => post<ImageModifiersResponse>(`/api/images/${id}/modifiers`, { imagePrompt }),
  integrate: (imagePrompt: string, modifier: string) => post<{ imagePrompt: string }>('/api/prompt/integrate', { imagePrompt, modifier }),
  layout: (imageIds: string[]) => post<ImageLayout>('/api/layout', { imageIds }),
  cluster: (imageLayout: ImageLayout, k?: number) => post<ClusterMemberships>('/api/cluster', { imageLayout, k }),
  clusterModifiers: (clusterMemberships: ClusterMemberships) => post<ClusterModifiersResponse>('/api/cluster/modifiers', { clusterMemberships }),
  remove: (imageIds: string[]) => post<ImageItem[]>('/api/images/remove', { imageIds }),
};
