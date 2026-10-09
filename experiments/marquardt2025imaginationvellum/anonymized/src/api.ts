import type { GenerateRequest, ModifyRequest } from './types.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

/** [model_1 generate]~ */
export const generateImage = (req: GenerateRequest) => post<{ svg: string }>('/api/generate-image', req).then((r) => r.svg);
/** [model_1 modify]~ */
export const modifyImage = (req: ModifyRequest) => post<{ svg: string }>('/api/modify-image', req).then((r) => r.svg);
/** [model_2 expand]~ */
export const expandPrompts = (contentPrompts: string[], stylePrompts: string[]) =>
  post<{ prompt: string }>('/api/expand-prompts', { contentPrompts, stylePrompts }).then((r) => r.prompt);
/** [model_3 extract] */
export const captionImage = (svg: string) => post<{ caption: string }>('/api/caption', { svg }).then((r) => r.caption);
