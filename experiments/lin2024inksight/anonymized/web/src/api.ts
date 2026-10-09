import type { Brush } from '../../shared/types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

/** Process 1 model step: (r3 + r8*) -> r9 */
export const requestCaption = async (brush: Brush, brushText: string, sentences: string[]) =>
  (await post<{ caption: string }>('/api/caption', { brush, brushText, sentences })).caption;

/** Process 2 model step: r14* -> r15* */
export const requestSuggestions = async (sentences: string[]) =>
  (await post<{ texts: string[] }>('/api/suggestions', { sentences })).texts;
