import type { ActionSet, AssetLabel, ObjectParameters, Scene, Suggestion } from '../shared/types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j as T;
}

export const api = {
  library: () => fetch('/api/library').then((r) => r.json()) as Promise<{ labels: AssetLabel[]; thumbnails: string[] }>,
  uploadThumbnails: (thumbnails: Record<string, string>) => post('/api/thumbnails', { thumbnails }),
  labelAssets: (force = false) => post<{ labels: AssetLabel[] }>('/api/label-assets', { force }),
  suggestions: (request: string, sceneView: string, scene: Scene) =>
    post<{ suggestions: Suggestion[]; objectParameters: ObjectParameters[]; viewId: string }>('/api/suggestions', { request, sceneView, scene }),
  actions: (body: { suggestion: Suggestion; scene: Scene; viewId?: string; sceneView?: string; previous?: ActionSet }) =>
    post<{ actions: ActionSet }>('/api/actions', body),
};
