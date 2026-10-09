export interface SentenceDTO { id: number; text: string; category: string | null; clusterId: number | null; x: number; y: number }
export interface ConceptStatus { phase: 'idle' | 'embedding' | 'training' | 'matching' | 'labelling' | 'ready' | 'error'; progress: number; info: string }
export interface StateDTO { name: string; hasCategories: boolean; categorizing: boolean; embeddingBackend: string; embeddingModel: string; sentences: SentenceDTO[]; conceptStatus: ConceptStatus }
export interface SuggestedConcept { id: number; label: string; activation: number; similarity: number; reason: 'present' | 'related'; examples: string[] }
export interface ConceptDTO { id: number; label: string; examples: string[]; frequency: number }
export interface Inversion { text: string; cosine: number }

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

export const api = {
  state: () => req<StateDTO>('GET', '/api/state'),
  status: () => req<{ categorizing: boolean; conceptStatus: ConceptStatus; version: number }>('GET', '/api/status'),
  loadSample: () => req<StateDTO>('POST', '/api/dataset/sample'),
  loadDataset: (name: string, rows: { text: string; category?: string | null }[]) => req<StateDTO>('POST', '/api/dataset', { name, rows }),
  concepts: () => req<{ status: ConceptStatus; concepts: ConceptDTO[] }>('GET', '/api/concepts'),
  suggestConcepts: (sentenceId: number) => req<{ suggested: SuggestedConcept[] }>('POST', '/api/concepts/suggest', { sentenceId }),
  augmentConcepts: (sentenceId: number, settings: { id: number; weight: number }[], count: number) =>
    req<{ inverted: Inversion; sentences: string[] }>('POST', '/api/augment/concepts', { sentenceId, settings, count }),
  endpoints: (sentenceId: number, x: number, y: number) =>
    req<{ suggestions: { id: number; text: string; d: number }[] }>('POST', '/api/interpolation/endpoints', { sentenceId, x, y }),
  interpolate: (sentenceId: number, endpoint: string, count: number) =>
    req<{ inverted: Inversion[]; sentences: { text: string; t: number }[] }>('POST', '/api/augment/interpolate', { sentenceId, endpoint, count }),
  ideas: (sentenceId: number) => req<{ ideas: string[] }>('POST', '/api/llm/ideas', { sentenceId }),
  llm: (sentenceId: number, prompt: string, count: number) => req<{ sentences: string[] }>('POST', '/api/augment/llm', { sentenceId, prompt, count }),
  project: (items: { id: string; text: string }[]) => req<{ positions: { id: string; x: number; y: number }[] }>('POST', '/api/project', { items }),
};
