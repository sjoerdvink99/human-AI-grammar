import type { ChatMessage } from './types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}

/** model_1 generate~ */
export const generate = (body: { prompt: string; model: string; sampleIndex: number; history?: ChatMessage[]; system?: string; fresh?: boolean }) =>
  post<{ text: string; cached: boolean }>('/api/generate', body);

/** model_2 evaluate / model_2 extract */
export const score = (body: { mode: 'score' | 'extract'; instruction: string; response: string; context?: string; model: string; min?: number; max?: number }) =>
  post<{ value: number | null; raw: string }>('/api/score', body);

/** tool execute */
export const execute = (body: { code: string; responses: unknown[] }) =>
  post<{ scores: (number | null)[]; errors: (string | null)[] }>('/api/execute', body);

export const clearCache = () => post('/api/cache/clear', {});

/** Run `fn` over items with at most `limit` in flight, reporting progress. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>, onProgress?: (done: number) => void): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
      onProgress?.(++done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
