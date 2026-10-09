import type { Annotation, Candidate, Doc, GenerationContext, HistoricalContext, Plan, UploadedImage } from '../../shared/types.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json as T;
}

export async function uploadImages(files: File[]): Promise<UploadedImage[]> {
  const fd = new FormData();
  files.forEach((f) => fd.append('images', f));
  const res = await fetch('/api/upload', { method: 'POST', body: fd });
  if (!res.ok) throw new Error('Upload failed');
  return (await res.json()).images;
}

/** process 1: [model_1 translate]~ */
export const translate = (question: string, defectiveSpec: string, imageIds: string[]) =>
  post<{ intent: string }>('/api/translate', { question, defectiveSpec, imageIds }).then((r) => r.intent);
/** [model_2 generate]~ plans */
export const generatePlans = (context: GenerationContext) => post<{ plans: Plan[] }>('/api/plans', { context }).then((r) => r.plans);
/** [tool_1 match] */
export const retrieve = (context: GenerationContext, plans: Plan[]) => post<{ documents: Doc[][] }>('/api/retrieve', { context, plans }).then((r) => r.documents);
/** [model_2 compose]~ summaries */
export const summarize = (context: GenerationContext, plans: Plan[], documents: Doc[][]) =>
  post<{ summaries: string[] }>('/api/summaries', { context, plans, documents }).then((r) => r.summaries);
/** [model_2 generate]~ specs */
export const generateSpecs = (context: GenerationContext, plans: Plan[], documents: Doc[][], summaries: string[]) =>
  post<{ candidates: Candidate[] }>('/api/specs', { context, plans, documents, summaries }).then((r) => r.candidates);
/** [model_2 compose]~ feedback_intent */
export const composeFeedback = (context: GenerationContext, spec: string, annotation: Annotation | null, feedbackText: string) =>
  post<{ feedbackIntent: string }>('/api/feedback', { context, spec, annotation, feedbackText }).then((r) => r.feedbackIntent);
/** [tool_3 compose] */
export const composeContext = (body: {
  question: string; defectiveSpec: string; intent: string; previous: HistoricalContext | null;
  plans: Plan[]; summaries: string[]; selectedSpec: string; feedbackIntent: string;
}) => post<{ historicalContext: HistoricalContext }>('/api/context', body).then((r) => r.historicalContext);
