import type { AppState, Comparison, FeedbackRequest, RetrievedPassage } from '../shared/types';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || r.statusText);
  return data as T;
}

export const api = {
  state: () => req<AppState>('GET', '/api/state'),
  reset: () => req<AppState>('POST', '/api/reset'),
  sample: () => req<AppState>('POST', '/api/sample'),
  upload: (b: { rubricText?: string; essays?: { title?: string; text: string }[]; materials?: { name: string; text: string }[] }) =>
    req<AppState>('POST', '/api/upload', b),
  deleteEssay: (id: string) => req<AppState>('DELETE', `/api/essays/${id}`),
  map: (redecompose = false) => req<AppState>('POST', '/api/map', { redecompose }),
  baseline: (essayId: string | null) => req<AppState>('POST', '/api/baseline', { essayId }),
  compare: (essayId: string, regenerate = false) => req<Comparison>('POST', '/api/compare', { essayId, regenerate }),
  score: (essayId: string, criterionId: string, value: number | null) => req<AppState>('PUT', '/api/scores', { essayId, criterionId, value }),
  drafts: (b: { essayId: string; essaySnippets: string[]; rubricSnippets: string[]; request: FeedbackRequest }) =>
    req<{ passages: RetrievedPassage[]; drafts: string[] }>('POST', '/api/feedback/drafts', b),
  record: (b: {
    essayId: string;
    text: string;
    sourceDraft: string;
    request: FeedbackRequest;
    essaySnippets: string[];
    rubricSnippets: string[];
    approved: boolean;
  }) => req<AppState>('POST', '/api/feedback/record', b),
  deleteFeedback: (id: string) => req<AppState>('DELETE', `/api/feedback/${id}`),
};

export const CRITERION_COLORS = ['#2f6fdb', '#d9822b', '#2e9e6a', '#b0478f', '#7a5cd6', '#c4453b'];
export function criterionColor(state: AppState, criterionId: string) {
  const i = state.rubric?.criteria.findIndex((c) => c.id === criterionId) ?? 0;
  return CRITERION_COLORS[Math.max(0, i) % CRITERION_COLORS.length];
}
