import type { Persona, Project } from '../../shared/types.ts';

async function json<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `Request failed (${r.status})`);
  return body as T;
}

export const fileUrl = (p: Project, file: string) => `/api/files/${p.id}/${file}`;

export const api = {
  listProjects: () => fetch('/api/projects').then((r) => json<Project[]>(r)),
  getProject: (id: string) => fetch(`/api/projects/${id}`).then((r) => json<Project>(r)),
  personas: () => fetch('/api/personas').then((r) => json<Persona[]>(r)),
  createProject: (form: FormData) => fetch('/api/projects', { method: 'POST', body: form }).then((r) => json<Project>(r)),
  resimulate: (id: string, form: FormData) => fetch(`/api/projects/${id}/resimulate`, { method: 'POST', body: form }).then((r) => json<Project>(r)),
  reply: (id: string, commentId: string, text: string) =>
    fetch(`/api/projects/${id}/reply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ commentId, text }) }).then((r) => json<Project>(r)),
  personaComment: (id: string, persona: string, name: string) =>
    fetch(`/api/projects/${id}/persona-comment`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ persona, name }) }).then((r) => json<Project>(r)),
  deleteProject: (id: string) => fetch(`/api/projects/${id}`, { method: 'DELETE' }).then((r) => json<{ ok: boolean }>(r)),
};
