import type { Comment, Persona, PipelineSettings, Project, Run, VideoMetadata } from '../../server/types.ts';
export type { Comment, Persona, PipelineSettings, Project, Run, VideoMetadata };

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body as T;
}
const json = (method: string, data: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

export type MetadataInput = Omit<VideoMetadata, 'duration'>;
export interface ProjectSummary { id: string; title: string; createdAt: string; thumbnail: string | null; runs: number }

export const api = {
  projects: () => req<ProjectSummary[]>('/api/projects'),
  project: (id: string) => req<Project>(`/api/projects/${id}`),
  create(video: File, thumbnail: File | null, metadata: MetadataInput, settings: Partial<PipelineSettings>) {
    const fd = new FormData();
    fd.append('video', video);
    if (thumbnail) fd.append('thumbnail', thumbnail);
    fd.append('metadata', JSON.stringify(metadata));
    fd.append('settings', JSON.stringify(settings));
    return req<Project>('/api/projects', { method: 'POST', body: fd });
  },
  rerun(id: string, metadata: MetadataInput, thumbnail: File | null, settings: Partial<PipelineSettings>) {
    const fd = new FormData();
    if (thumbnail) fd.append('thumbnail', thumbnail);
    fd.append('metadata', JSON.stringify(metadata));
    fd.append('settings', JSON.stringify(settings));
    return req<Run>(`/api/projects/${id}/runs`, { method: 'POST', body: fd });
  },
  reply: (id: string, runId: string, commentId: string, text: string) =>
    req<{ userReply: Comment; generated: Comment; comments: Comment[] }>(`/api/projects/${id}/runs/${runId}/replies`, json('POST', { commentId, text })),
  customComment: (id: string, runId: string, persona: string) =>
    req<{ persona: Persona; comment: Comment; comments: Comment[] }>(`/api/projects/${id}/runs/${runId}/custom-comments`, json('POST', { persona })),
  personas: () => req<Persona[]>('/api/personas'),
  savePersonas: (p: Persona[]) => req<Persona[]>('/api/personas', json('PUT', p)),
  resetPersonas: () => req<Persona[]>('/api/personas/reset', { method: 'POST' }),
};

export const media = (projectId: string, file: string) => `/media/${projectId}/${file}`;
export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
