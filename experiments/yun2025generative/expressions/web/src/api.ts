import { useCallback, useState } from 'react';
import type { Job } from '../../shared/types';

export async function api<T>(url: string, init?: { method?: string; body?: unknown; form?: FormData }): Promise<T> {
  const res = await fetch(url, {
    method: init?.method ?? (init?.body || init?.form ? 'POST' : 'GET'),
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.form ?? (init?.body ? JSON.stringify(init.body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  return data as T;
}

/** Runs a backend job (a generative step) and exposes loading state, progress log, and errors. */
export function useJob<T>() {
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (url: string, body: unknown): Promise<T | undefined> => {
    setRunning(true);
    setError(null);
    setLog([]);
    try {
      let job = await api<Job<T>>(url, { body: body ?? {} });
      while (job.status === 'running') {
        await new Promise((r) => setTimeout(r, 1000));
        job = await api<Job<T>>(`/api/jobs/${job.id}`);
        setLog(job.log);
      }
      if (job.status === 'error') throw new Error(job.error);
      return job.result;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return undefined;
    } finally {
      setRunning(false);
    }
  }, []);
  return { run, running, log, error, setError };
}
