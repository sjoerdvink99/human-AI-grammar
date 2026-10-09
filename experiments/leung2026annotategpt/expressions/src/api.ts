import type { HistoryEntry, StrokeType, SuggestedAnnotation } from './types';

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}

export const getHistory = () => fetch('/api/history').then((r) => json<HistoryEntry[]>(r));

export const appendHistory = (entry: HistoryEntry) =>
  fetch('/api/history', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry) }).then((r) =>
    json<HistoryEntry[]>(r),
  );

export const generatePurposes = (input: {
  annotatedText: string;
  strokeTypes: StrokeType[];
  historyMatches: HistoryEntry[];
  imageDataUrl?: string;
}) =>
  fetch('/api/purposes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }).then((r) =>
    json<{ purposes: string[] }>(r),
  );

export const generateAnnotations = (input: { documentText: string; purpose: string }) =>
  fetch('/api/annotate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }).then((r) =>
    json<{ annotations: SuggestedAnnotation[] }>(r),
  );
