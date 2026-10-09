import type { Project } from '../../server/types.ts';

export type ProjectView = Project & { running: boolean };
export type ProjectSummary = Pick<Project, 'id' | 'name' | 'createdAt'>;

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? res.statusText);
  }
  return res.json();
}

export const api = {
  list: () => fetch('/api/projects').then((r) => json<ProjectSummary[]>(r)),
  get: (id: string) => fetch(`/api/projects/${id}`).then((r) => json<ProjectView>(r)),
  create: (form: FormData) => fetch('/api/projects', { method: 'POST', body: form }).then((r) => json<ProjectView>(r)),
  run: (id: string, which: 'all' | 'p1' | 'p2') =>
    fetch(`/api/projects/${id}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ which }),
    }).then((r) => json<ProjectView>(r)),
  patch: (id: string, body: Partial<Project>) =>
    fetch(`/api/projects/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then((r) => json<ProjectView>(r)),
  compose: (id: string) => fetch(`/api/projects/${id}/compose`, { method: 'POST' }).then((r) => json<ProjectView>(r)),
  frameUrl: (id: string, frameId: string) => `/api/projects/${id}/frames/${frameId}`,
  videoUrl: (id: string) => `/api/projects/${id}/video`,
  tutorialUrl: (id: string, download = false) => `/api/projects/${id}/tutorial${download ? '?download=1' : ''}`,
};

export const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export const newId = (prefix: string, taken: string[]) => {
  let i = taken.length + 1;
  while (taken.includes(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
};
