import type { GeneratedImage, GenerationSettings, IntegrationExample, SteeredSubjectQuery } from '../shared/types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

const slim = (images: GeneratedImage[]) => images.map(({ id, svg }) => ({ id, svg }));

export const api = {
  resources: () =>
    fetch('/api/resources').then((r) => r.json()) as Promise<{
      modifierCorpus: string[];
      integrationExamples: IntegrationExample[];
      community: { status: string; error?: string; count: number };
    }>,
  expandSubject: (atomicSubject: string) =>
    post<{ subjectQuery: string; subjectSuggestions: string[] }>('/api/subject/expand', { atomicSubject }),
  steerSubject: (b: { atomicSubject: string; subjectPrompt: string; subjectSuggestions: string[]; steeringInstruction: string }) =>
    post<{ steeredSubjectQuery: SteeredSubjectQuery; subjectSuggestions: string[] }>('/api/subject/steer', b),
  retrieveStyle: (atomicStyle: string) =>
    post<{ styleEmbedding: number[]; retrievedExamples: { prompt: string; score: number }[] }>('/api/style/retrieve', { atomicStyle }),
  expandStyle: (b: { subjectPrompt: string; atomicStyle: string; retrievedExamples: string[] }) =>
    post<{ styleQueries: string[]; styledPrompts: string[] }>('/api/style/expand', b),
  generate: (b: { imagePrompt: string; negativePrompt: string; settings: GenerationSettings }) =>
    post<{ images: GeneratedImage[]; requested: number }>('/api/images/generate', b),
  caption: (images: GeneratedImage[]) => post<{ captions: Record<string, string> }>('/api/images/caption', { images: slim(images) }),
  match: (images: GeneratedImage[], captions: Record<string, string>) =>
    post<{ keywords: Record<string, string[]> }>('/api/images/match', {
      images: images.map(({ id, svg }) => ({ id, svg, caption: captions[id] ?? '' })),
    }),
  embed: (images: GeneratedImage[]) => post<{ embeddings: Record<string, number[]> }>('/api/images/embed', { images: slim(images) }),
  integrate: (b: { imagePrompt: string; modifier: string; source: 'image' | 'cluster' }) =>
    post<{ query: string; imagePrompt: string }>('/api/prompt/integrate', b),
};

export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
