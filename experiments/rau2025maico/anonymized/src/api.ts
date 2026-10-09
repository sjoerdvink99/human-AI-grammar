import type { GenRequest, Run } from '../shared/types.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}

export const generate = (seed: string, request: GenRequest) => post<{ variants: string[]; dropped: number }>('/api/generate', { seed, request });

export const execute = (programs: { id: string; code: string }[], examples: unknown[][]) =>
  post<{ runs: Run[] }>('/api/execute', { programs, examples }).then((r) => r.runs);
