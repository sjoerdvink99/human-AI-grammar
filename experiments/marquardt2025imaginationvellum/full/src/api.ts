import type { GenRequest } from './types.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

/** model_1 generate / modify */
export const model1 = (request: GenRequest) => post<{ svg: string }>('/api/model1', { request }).then((r) => r.svg);
/** model_2 expand */
export const model2Expand = (globalTags: string[], localTags: string[]) =>
  post<{ augmented: string }>('/api/model2/expand', { globalTags, localTags }).then((r) => r.augmented);
/** model_3 extract */
export const model3Extract = (image: string) =>
  post<{ analysis: string }>('/api/model3/extract', { image }).then((r) => r.analysis);
