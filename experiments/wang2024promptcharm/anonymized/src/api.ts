import type { WeightedKeyword } from './lib/prompt';
import type { Match, ModifierRow, PromptRecord, Region } from './types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  refine: (rawPrompt: string) => post<{ prompt: string }>('/api/refine', { rawPrompt }),
  generate: (keywords: WeightedKeyword[], seed?: number) => post<{ svg: string; seed: number }>('/api/generate', { keywords, seed }),
  modifiers: async () => {
    const res = await fetch('/api/modifiers');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as { table: ModifierRow[]; top: ModifierRow[] };
  },
  explore: (selected: string, modifiers: string[]) =>
    post<{ axes: string[]; selectedVector: number[]; similar: Match[]; contrasting: Match[] }>('/api/explore', { selected, modifiers }),
  search: (terms: string[]) => post<{ results: PromptRecord[] }>('/api/search', { terms }),
  edit: (svg: string, keywords: string[], region: Region, instruction: string) =>
    post<{ svg: string }>('/api/edit', { svg, keywords, region, instruction }),
};
