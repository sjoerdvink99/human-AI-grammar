async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok || data.error) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}
async function get<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
import type { GenSettings, IdeaBoard } from '../shared/types';

export const api = {
  resources: () => get<{ vocabulary: string[]; guidelines: string[]; axes: string[]; styles: string[]; backgrounds: string[] }>('/api/resources'),
  ideas: (theme: string) => post<{ prompt: string; ideas: string[] }>('/api/ideas', { theme }),
  reviseIdeas: (board: IdeaBoard, chosen: string, feedback: string) =>
    post<{ request: unknown; ideas: string[] }>('/api/ideas/revise', { board, chosen, feedback }),
  dataset: () => get<{ rows: Record<string, string>[]; status: string }>('/api/dataset'),
  embedDataset: () => post<{ status: string; items: { text: string; vec: number[] }[] }>('/api/dataset/embed', {}),
  prompts: (idea: string, description: string, k: number) =>
    post<{ queryVec: number[]; references: { text: string; score: number }[]; requests: string[]; prompts: string[] }>('/api/prompts', { idea, description, k }),
  generate: (prompt: string, negative: string, settings: GenSettings, variant: number) =>
    post<{ svg: string }>('/api/generate', { prompt, negative, settings, variant }),
  caption: (images: { id: string; svg: string }[]) => post<{ captions: string[] }>('/api/caption', { images }),
  match: (items: { id: string; svg: string; caption: string }[]) => post<{ keywords: string[][] }>('/api/match', { items }),
  embedImages: (images: { id: string; svg: string }[]) => post<{ vectors: number[][] }>('/api/embed-images', { images }),
  refineImage: (prompt: string, chosen: string[], negative: string) =>
    post<{ request: string; prompt: string }>('/api/refine-image', { prompt, chosen, negative }),
  refineCluster: (prompt: string, terms: string[], direction: 'more' | 'less') =>
    post<{ request: string; prompt: string }>('/api/refine-cluster', { prompt, terms, direction }),
};
