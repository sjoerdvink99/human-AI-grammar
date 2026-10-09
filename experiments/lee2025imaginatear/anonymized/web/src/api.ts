import type { AppState, Job, SceneGraph, UserPose, SceneOp } from '../../server/types';
import type { FlowView } from '../../server/flows';

export type { FlowView };
export type FullState = AppState & { modelLog: { role: string; ms: number; ok: boolean; at: string; error?: string }[] };

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const body = await r.json().catch(() => ({ error: r.statusText }));
  if (!r.ok) throw new Error(body.error ?? r.statusText);
  return body as T;
}
const post = <T>(url: string, body?: unknown) =>
  req<T>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

export const api = {
  state: () => req<FullState>('/api/state'),
  job: (id: string) => req<Job>(`/api/jobs/${id}`),
  scan: (images: Blob[], scanJson: unknown) => {
    const fd = new FormData();
    images.forEach((b, i) => fd.append('images', b, `frame${i + 1}.png`));
    fd.append('scan', new Blob([JSON.stringify(scanJson)], { type: 'application/json' }), 'scan.json');
    return req<{ jobId: string }>('/api/scan', { method: 'POST', body: fd });
  },
  localize: (images: Blob[]) => {
    const fd = new FormData();
    images.forEach((b, i) => fd.append('images', b, `query${i + 1}.png`));
    return req<{ userPose: UserPose; queryImages: string[] }>('/api/localize', { method: 'POST', body: fd });
  },
  addNote: (text: string) => post('/api/notes', { text }),
  deleteNote: (id: string) => req(`/api/notes/${id}`, { method: 'DELETE' }),
  ask: (transcript: string) => post<{ question: string; answer: string }>('/api/ask', { transcript }),
  ideas: (transcript: string) => post('/api/ideas', { transcript }),
  pinIdea: (idea: string) => post('/api/ideas/select', { idea }),
  reachable: () => post<{ candidates: string[] }>('/api/reachable'),
  execute: (op: SceneOp) => post<{ graph: SceneGraph }>('/api/execute', op),
  command: (transcript: string, chooseOptions: boolean) => post<FlowView>('/api/command', { transcript, chooseOptions }),
  flow: (id: string) => req<FlowView>(`/api/flows/${id}`),
  choose: (id: string, index: number) => post<FlowView>(`/api/flows/${id}/choose`, { index }),
  reset: () => post('/api/reset'),
};
