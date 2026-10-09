import type { ZoomLevels } from './types';

async function post<T>(op: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/${op}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

export type ConceptAction = 'explain' | 'example' | 'importance';

export const api = {
  answer: (b: { prompt: string; context?: string[] }) => post<{ text: string }>('answer', b),
  elaborate: (b: { text: string; context?: string[] }) => post<{ text: string }>('elaborate', b),
  subtopics: (b: { text: string; context?: string[] }) => post<{ items: string[] }>('subtopics', b),
  questions: (b: { text: string; context?: string[] }) => post<{ items: string[] }>('questions', b),
  followup: (b: { question?: string; answer: string; thread?: { q: string; a: string }[]; instruction: string }) =>
    post<{ text: string }>('followup', b),
  zoomLevels: (b: { answer: string }) => post<ZoomLevels>('zoom-levels', b),
  concept: (b: { concept: string; action: ConceptAction; source?: string }) => post<{ text: string }>('concept', b),
  canvasTitle: (b: { texts: string[] }) => post<{ title: string }>('canvas-title', b),
  broaderTopic: (b: { topic: string; siblings?: string[]; parent?: string }) => post<{ topic: string }>('broader-topic', b),
};
