import type { AppState } from './types';

export class ApiError extends Error {}

export async function api<T = {}>(path: string, body?: unknown): Promise<T & { state: AppState }> {
  const init: RequestInit = body instanceof FormData
    ? { method: 'POST', body }
    : body !== undefined
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {};
  const res = await fetch(`/api${path}`, init);
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new ApiError(json.error || `HTTP ${res.status}`);
  return json;
}
