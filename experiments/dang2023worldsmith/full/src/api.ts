import type { ModelRequestBody, ModelResponse, Project } from './types';

export async function requestModel(body: ModelRequestBody): Promise<ModelResponse> {
  const res = await fetch('/api/model', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data as ModelResponse;
}

export async function loadProject(): Promise<Project | null> {
  const res = await fetch('/api/project');
  return res.ok ? ((await res.json()) as Project | null) : null;
}

export async function saveProject(p: Project): Promise<void> {
  await fetch('/api/project', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
}
