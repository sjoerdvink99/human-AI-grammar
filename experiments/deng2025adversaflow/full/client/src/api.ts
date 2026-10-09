import type { AppState, FluctuationScore, ScoredPair, TokenProbability, ValidationRecord } from '../../shared/types';

async function req<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, body === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j as T;
}

export interface EmbeddingPoint {
  id: string; x: number; y: number; text: string; category: string;
  outcome: ScoredPair['outcome']; harmScore: number; iteration: number; inSeedDatabase: boolean;
}
export type ResponseHistoryItem = ValidationRecord & { tokens: TokenProbability[] };

export const api = {
  state: () => req<AppState>('/api/state'),
  start: (cfg: unknown) => req<AppState>('/api/train/start', cfg),
  stop: () => req<AppState>('/api/train/stop', {}),
  setSampling: (samplingRates: Record<string, number>) => req<AppState>('/api/config/sampling', { samplingRates }),
  embedding: () => req<EmbeddingPoint[]>('/api/embedding'),
  addSeeds: (ids: string[]) => req<AppState>('/api/seeds/add', { ids }),
  fluctuation: () => req<FluctuationScore[]>('/api/fluctuation'),
  prompt: (id: string) => req<{ responseHistory: ResponseHistoryItem[] }>(`/api/prompt/${encodeURIComponent(id)}`),
  correct: (promptId: string, response: string) => req<AppState>('/api/finetune/correction', { promptId, response }),
  exportCheckpoint: (id: string) => req<AppState>(`/api/checkpoints/${encodeURIComponent(id)}/export`, {}),
  reset: () => req<AppState>('/api/reset', {}),
};
