import type { JobStatus } from '../shared/types';

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    method: init?.method ?? (init?.json !== undefined || init?.body ? 'POST' : 'GET'),
    headers: init?.json !== undefined ? { 'content-type': 'application/json' } : init?.headers,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

/** Start a server job and poll until it finishes, reporting progress. */
export async function runJob<T>(url: string, body: unknown, onProgress: (p: number, msg: string) => void): Promise<T> {
  const { jobId } = await api<{ jobId: string }>(url, { json: body });
  for (;;) {
    await new Promise((r) => setTimeout(r, 800));
    const j = await api<JobStatus<T>>(`/api/jobs/${jobId}`);
    if (j.status === 'done') return j.result as T;
    if (j.status === 'error') throw new Error(j.error);
    onProgress(j.progress, j.message);
  }
}
