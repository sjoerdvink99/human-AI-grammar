/** Typed client for the model endpoints in server/index.ts. */
import type { Abstractions } from './types';

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  prompt: (text: string) => post<{ prompt: string; response: string }>('prompt', { text }),
  explain: (text: string) => post<{ text: string }>('explain', { text }),
  explainExtracted: (text: string) => post<{ text: string }>('explain-extracted', { text }),
  questions: (text: string) => post<{ questions: string[] }>('questions', { text }),
  subtopics: (text: string) => post<{ subtopics: string[] }>('subtopics', { text }),
  followup: (history: { prompt: string; response: string }[], followup: string) =>
    post<{ response: string }>('followup', { history, followup }),
  abstractions: (response: string) => post<Abstractions>('abstractions', { response }),
  canvasTopic: (texts: string[]) => post<{ topic: string }>('canvas-topic', { texts }),
  diveSubtopics: (topic: string) => post<{ subtopics: string[] }>('dive-subtopics', { topic }),
  hierarchySubtopic: (parentTopic: string, existing: string[], ancestors: string[]) =>
    post<{ topic: string }>('hierarchy-subtopic', { parentTopic, existing, ancestors }),
};
