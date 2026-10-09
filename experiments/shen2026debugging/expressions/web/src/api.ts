import type {
  Annotation,
  Candidate,
  Doc,
  ExecResult,
  HistoricalContext,
  ImageInput,
  Summary,
} from '../../shared/types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json as T;
}

/** intent_1 for process 2, historical_context_1 for process 4 */
export type CtxBody = { intent: string } | { history: HistoricalContext };

export const api = {
  translate: (question: string, defectiveSpec: string, images: ImageInput[]) =>
    post<{ intent: string }>('/api/intent', { question, defectiveSpec, images }),
  plans: (ctx: CtxBody) => post<{ plans: string[] }>('/api/plans', ctx),
  match: (plans: string[]) => post<{ documents: Doc[] }>('/api/match', { plans }),
  summaries: (ctx: CtxBody, plans: string[], documents: Doc[]) =>
    post<{ summaries: Summary[] }>('/api/summaries', { ...ctx, plans, documents }),
  specs: (ctx: CtxBody, documents: Doc[], summaries: Summary[]) =>
    post<{ candidates: Candidate[] }>('/api/specs', { ...ctx, documents, summaries }),
  execute: (spec: string) => post<ExecResult>('/api/execute', { spec }),
  feedbackIntent: (
    ctx: CtxBody,
    spec: string,
    annotatedView: ImageInput | null,
    annotations: Annotation[],
    feedbackText: string,
    viewSize: { width: number; height: number },
  ) =>
    post<{ feedbackIntent: string }>('/api/feedback-intent', {
      ...ctx,
      spec,
      annotatedView,
      annotations,
      feedbackText,
      viewSize,
    }),
  history: (body: {
    history: HistoricalContext | null;
    question: string;
    intent: string;
    spec: string;
    feedbackIntent: string;
  }) => post<{ history: HistoricalContext }>('/api/history', body),
};
