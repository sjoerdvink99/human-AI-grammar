import type { FoundPassage } from '../types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as T;
}

/** process 2: [model_1 generate]~ */
export const suggestPurposes = (body: {
  crops: string[];
  markedText: string;
  labels: string[];
  context: string[];
  purposes: string[];
}) => post<{ suggestions: { purpose: string; explanation: string }[] }>('/api/suggest-purposes', body).then((r) => r.suggestions);

/** process 3: [model_2 generate]~ */
export const findPassages = (body: { fullText: string; purpose: string; sourceQuote: string; maxResults?: number }) =>
  post<{ passages: FoundPassage[] }>('/api/find-passages', body).then((r) => r.passages);
