import type { Decision, InpaintSettings, Project } from '../shared/types.ts';

async function json<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error || r.statusText);
  return body as T;
}

export const api = {
  list: () => fetch('/api/projects').then((r) => json<{ id: string; createdAt: string; description: string }[]>(r)),
  get: (id: string) => fetch(`/api/projects/${id}`).then((r) => json<Project>(r)),
  create: (form: FormData) => fetch('/api/projects', { method: 'POST', body: form }).then((r) => json<Project>(r)),
  rerun: (id: string) => fetch(`/api/projects/${id}/rerun`, { method: 'POST' }).then((r) => json<Project>(r)),
  startRound: (id: string, body: { selectedViews: number[]; inpaintPrompt: string; masks: Record<number, string>; settings: InpaintSettings }) =>
    fetch(`/api/projects/${id}/rounds`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => json<Project>(r)),
  decide: (id: string, rid: number, decision: Decision) =>
    fetch(`/api/projects/${id}/rounds/${rid}/decision`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision }) }).then((r) =>
      json<Project>(r),
    ),
  reconstruct: (id: string) => fetch(`/api/projects/${id}/reconstruct`, { method: 'POST' }).then((r) => json<Project>(r)),
};

export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
export const fileUrl = (id: string, name: string) => `/files/${id}/${name}`;
