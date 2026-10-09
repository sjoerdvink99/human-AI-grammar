import type { ColorEmbedding, MatchRequest, SuggestedColor } from '../shared/types';

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}

export const api = {
  embedding: () => fetch('/api/embedding').then((r) => json<{ embedding: ColorEmbedding | null; training: boolean }>(r)),
  train: () => fetch('/api/train', { method: 'POST' }).then((r) => json<{ embedding: ColorEmbedding }>(r)),
  match: (req: MatchRequest) =>
    fetch('/api/match', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req) })
      .then((r) => json<{ suggestedColors: SuggestedColor[] }>(r)),
};
