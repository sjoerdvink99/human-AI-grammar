import type { GenerateRequest, GenerateResponse, TrainRequest, TrainResponse } from './shared';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}

/** process 1 [model train] */
export const apiTrain = (req: TrainRequest) => post<TrainResponse>('/api/train', req);
/** process 2/3 [model generate]~ */
export const apiGenerate = (req: GenerateRequest) => post<GenerateResponse>('/api/generate', req);
