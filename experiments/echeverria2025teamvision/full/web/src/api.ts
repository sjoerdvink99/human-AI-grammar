import { useEffect, useState } from 'react';
import type { Analytics, Interval, Session, ShareState } from '../../server/types.ts';

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.json !== undefined ? { 'Content-Type': 'application/json' } : init?.headers,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body as T;
}

export const post = <T,>(url: string, json: unknown = {}) => api<T>(url, { method: 'POST', json });
export const del = <T,>(url: string) => api<T>(url, { method: 'DELETE' });

export function analyticsUrl(id: string, iv: Interval | null): string {
  if (!iv || iv.kind === 'whole') return `/api/sessions/${id}/analytics`;
  const q = new URLSearchParams({ kind: iv.kind, start: String(iv.start), end: String(iv.end), label: iv.label });
  if (iv.tagId) q.set('tagId', iv.tagId);
  return `/api/sessions/${id}/analytics?${q}`;
}
export const fetchAnalytics = (id: string, iv: Interval | null) => api<Analytics>(analyticsUrl(id, iv));

/** Live session + projector share state over server-sent events. */
export function useSessionEvents(id: string) {
  const [session, setSession] = useState<Session | null>(null);
  const [share, setShare] = useState<ShareState>({ kind: 'none' });
  useEffect(() => {
    const es = new EventSource(`/api/sessions/${id}/events`);
    es.onmessage = (e) => {
      const d = JSON.parse(e.data);
      if (d.session) setSession(d.session);
      setShare(d.share);
    };
    return () => es.close();
  }, [id]);
  return { session, share, setSession };
}

export const fmt = (s: number) => {
  const m = Math.floor(Math.max(0, s) / 60);
  const ss = Math.floor(Math.max(0, s) % 60);
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
};
