import type { Project } from '../../shared/types.ts';

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error || res.statusText);
  return body as T;
}

export type ProjectSummary = Pick<Project, 'id' | 'createdAt' | 'metadata' | 'thumbnail' | 'status'>;

export const api = {
  list: () => fetch('/api/projects').then((r) => json<ProjectSummary[]>(r)),
  get: (id: string) => fetch(`/api/projects/${id}`).then((r) => json<Project>(r)),
  create: (form: FormData) => fetch('/api/projects', { method: 'POST', body: form }).then((r) => json<{ id: string }>(r)),
  analyze: (id: string) => fetch(`/api/projects/${id}/analyze`, { method: 'POST' }).then((r) => json<{ ok: true }>(r)),
  followUp: (id: string, nodeId: string, text: string) =>
    fetch(`/api/projects/${id}/followup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nodeId, text }) }).then((r) =>
      json<Project>(r),
    ),
  ask: (id: string, text: string) =>
    fetch(`/api/projects/${id}/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }).then((r) => json<Project>(r)),
};

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
