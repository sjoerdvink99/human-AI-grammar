import type { CheckResult, ContextRecord, Feedback, Intervention, PublicState, UsageSession, UserResponse } from '../../shared/types.ts';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error ?? r.statusText);
  return data as T;
}

export type HistoryItem = UsageSession & { labels: { source: string; overuse: boolean }[] };

export const api = {
  state: () => req<PublicState>('GET', '/api/state'),
  reset: () => req<PublicState>('POST', '/api/reset'),
  setMonitoredApps: (apps: string[]) => req<PublicState>('POST', '/api/monitored-apps', { apps }),
  clock: (simNow: number) => req<{ ok: boolean }>('POST', '/api/clock', { simNow }),
  check: (context: ContextRecord) => req<CheckResult>('POST', '/api/check', { context }),
  endSession: (id: string, simTime: number) => req('POST', `/api/sessions/${id}/end`, { simTime }),
  answerPrompt: (id: string, overuse: boolean | null) => req<PublicState>('POST', `/api/label-prompts/${id}`, { overuse }),
  train: () => req<PublicState>('POST', '/api/train', { reason: 'user requested (Train now)' }),
  respond: (id: string, feedback: Feedback | null, response: UserResponse, simTime: number) =>
    req<Intervention>('POST', `/api/interventions/${id}/response`, { feedback, response, simTime }),
  history: () => req<HistoryItem[]>('GET', '/api/history'),
  retroLabel: (sessionId: string, overuse: boolean) => req('POST', `/api/history/${sessionId}/label`, { overuse }),
};
