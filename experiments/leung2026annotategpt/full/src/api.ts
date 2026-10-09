import type { AnnotatedText, AnnotationImages, HistoryEntry, StrokeType, SuggestedAnnotation } from './types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `${url} failed (${res.status})`);
  return json as T;
}

/** Process 2 [tool match] */
export const matchHistory = (strokeTypes: StrokeType[], annotatedText: string) =>
  post<{ matches: HistoryEntry[] }>('/api/history/match', { strokeTypes, annotatedText }).then((r) => r.matches);

/** Process 2 [model_1 generate]~ */
export const inferPurpose = (input: {
  annotationImages: AnnotationImages;
  annotatedText: AnnotatedText;
  strokeTypes: StrokeType[];
  historyMatches: HistoryEntry[];
  avoid?: string[];
}) => post<{ options: string[] }>('/api/purpose', input).then((r) => r.options);

/** Process 2 [tool modify] */
export const saveToHistory = (entry: { purpose: string; strokeTypes: StrokeType[]; annotatedText: string }) =>
  post<{ entry: HistoryEntry }>('/api/history', entry).then((r) => r.entry);

/** Process 3 [model_2 generate]~ */
export const generateFeedback = (input: { documentText: string; confirmedPurpose: string; sourceText?: string }) =>
  post<{ suggestions: SuggestedAnnotation[] }>('/api/feedback', input).then((r) => r.suggestions);
