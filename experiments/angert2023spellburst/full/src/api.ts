/** Client for the tool_1 backend. */
import type { ComparisonSummary, SemanticMapping } from './types.ts';

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  modify: (code: string, prompt: string) => post<{ code: string }>('/api/modify', { code, prompt }),
  autocomplete: (code: string, prompt: string, signal?: AbortSignal) =>
    post<{ suggestions: string[] }>('/api/autocomplete', { code, prompt }, signal),
  semantic: (code: string, prompt: string) =>
    post<{ code: string; semanticMap: SemanticMapping[] }>('/api/semantic', { code, prompt }),
  merge: (codes: string[], names: string[]) =>
    post<{ code: string; mergePrompt: string }>('/api/merge', { codes, names }),
  extract: (code: string, prompt: string) => post<{ code: string }>('/api/extract', { code, prompt }),
  compare: (codes: string[], names: string[]) =>
    post<{ summary: ComparisonSummary }>('/api/compare', { codes, names }),
};
