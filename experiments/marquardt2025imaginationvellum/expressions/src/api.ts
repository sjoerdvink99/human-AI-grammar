import type { AnyRequest, LocalTag, SvgResponse } from './types.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export const api = {
  /** model_1 generate~ / modify~ */
  sketch: (endpoint: 'generate' | 'modify', kind: string, request: AnyRequest) =>
    post<SvgResponse>(`/api/${endpoint}`, { kind, request }),
  /** model_2 expand~ */
  expand: (globalTags: string[], localTags: LocalTag[]) =>
    post<{ augmentedPrompt: string }>('/api/expand', { globalTags, localTags: localTags.map((t) => ({ text: t.text })) }),
  /** model_3 extract */
  analyze: (svg: string) => post<{ analysis: string }>('/api/analyze', { svg }),
};
