import type { Job, WorkspaceSummary } from '../../shared/types.ts';

export async function api<T = unknown>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(`/api${path}`, {
    ...rest,
    headers: json !== undefined ? { 'Content-Type': 'application/json' } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}

export const getState = () => api<WorkspaceSummary>('/state');

export async function pollJob(id: string, onUpdate: (j: Job) => void): Promise<Job> {
  for (;;) {
    const job = await api<Job>(`/jobs/${id}`);
    onUpdate(job);
    if (job.status !== 'running') return job;
    await new Promise((r) => setTimeout(r, 400));
  }
}

export const imageUrl = (id: string) => `/api/images/${id}.png`;
