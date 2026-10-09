import type { Db } from '../shared/types.ts';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { 'Content-Type': 'application/json' };
  }
  const r = await fetch(url, init);
  const data = await r.json().catch(() => ({ error: r.statusText }));
  if (!r.ok) throw new Error(data.error || r.statusText);
  return data as T;
}
export const api = {
  state: () => req<Db>('GET', '/api/state'),
  get: <T,>(url: string) => req<T>('GET', url),
  post: <T,>(url: string, body?: unknown) => req<T>('POST', url, body ?? {}),
  put: <T,>(url: string, body: unknown) => req<T>('PUT', url, body),
};
