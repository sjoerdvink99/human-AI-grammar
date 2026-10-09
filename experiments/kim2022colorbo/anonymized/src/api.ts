import { MatchScores, ModelParams } from '../shared/types';
import type { MatchInput } from '../server/model';

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}

export const api = {
  getTraining: async () => (await fetch('/api/training')).text(),
  putTraining: async (csv: string) =>
    json<{ rows: number }>(await fetch('/api/training', { method: 'PUT', headers: { 'Content-Type': 'text/csv' }, body: csv })),
  getModel: async () => json<ModelParams | null>(await fetch('/api/model')),
  train: async () => json<ModelParams>(await fetch('/api/train', { method: 'POST' })),
  match: async (elements: MatchInput[]) =>
    (
      await json<{ scores: MatchScores[] }>(
        await fetch('/api/match', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ elements }) }),
      )
    ).scores,
};
