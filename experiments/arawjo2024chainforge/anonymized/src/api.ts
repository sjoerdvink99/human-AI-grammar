async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
  return j as T;
}

export const api = {
  generate: (b: { prompt: string; system?: string; model: string }) => post<{ text: string }>('/api/generate', b),
  score: (b: { criteria: string; min: number; max: number; prompt: string; response: string; model: string }) =>
    post<{ score: number | null; explanation?: string; error?: string }>('/api/score', b),
  extract: (b: { instruction: string; response: string; model: string }) =>
    post<{ value: number | null; error?: string }>('/api/extract', b),
  execute: (b: { language: string; code: string; items: unknown[] }) =>
    post<{ results: { value: number | null; error?: string }[] }>('/api/execute', b),
};

/** run async tasks with limited parallelism, reporting progress */
export async function pool<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>, onDone?: (done: number) => void) {
  const out: R[] = new Array(items.length);
  let next = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
        onDone?.(++done);
      }
    }),
  );
  return out;
}
