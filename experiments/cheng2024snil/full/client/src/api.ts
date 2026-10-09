import type { ChartSettings, GameData, GameListing, StoryState } from '../../shared/types.ts';
import type { Job } from '../../server/pipeline/processes.ts';

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}

export const api = {
  games: () => req<GameListing[]>('/api/games'),
  game: (id: string) => req<GameData>(`/api/games/${encodeURIComponent(id)}`),
  stories: () => req<{ storyId: string; headline: string; insight: string; gameId: string; updatedAt: string }[]>('/api/stories'),
  story: (id: string) => req<StoryState>(`/api/stories/${id}`),
  generate: (gameId: string, insight: string) => req<Job>('/api/stories', { method: 'POST', body: JSON.stringify({ gameId, insight }) }),
  job: (id: string) => req<Job>(`/api/jobs/${id}`),
  order: (id: string, order: string[]) => req<StoryState>(`/api/stories/${id}/order`, { method: 'PUT', body: JSON.stringify({ order }) }),
  description: (id: string, eid: string, description: string) => req<StoryState>(`/api/stories/${id}/episodes/${eid}/description`, { method: 'PUT', body: JSON.stringify({ description }) }),
  chart: (id: string, eid: string, settings: ChartSettings) => req<StoryState>(`/api/stories/${id}/episodes/${eid}/chart`, { method: 'PUT', body: JSON.stringify(settings) }),
};
export type { Job };
