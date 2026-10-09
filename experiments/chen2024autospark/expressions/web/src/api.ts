import type { Session } from '../../shared/types.ts';

export async function api<T = Session>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body === undefined ? undefined : body instanceof FormData
    ? { method: 'POST', body }
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}
