import type { GenerateAdjust, TrainingStats, VaeWeights } from './lib/decoder';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status}`);
  return data as T;
}

export const api = {
  getWeights: () => req<VaeWeights>('GET', '/api/weights'),
  saveWeights: (w: VaeWeights) => req<VaeWeights>('POST', '/api/weights', w),
  resetWeights: () => req<VaeWeights>('DELETE', '/api/weights'),
  /** [model train] */
  train: (pairs: { name: string; texture: string; height: string }[], stats: TrainingStats) =>
    req<{ weights: VaeWeights; costUsd?: number; attempts: number }>('POST', '/api/train', { pairs, stats }),
  /** [model generate]~ */
  heightfield: (texture: string, weights: VaeWeights, variation = 0) =>
    req<{ adjust: GenerateAdjust; costUsd?: number; attempts: number }>('POST', '/api/heightfield', { texture, weights, variation }),
};
