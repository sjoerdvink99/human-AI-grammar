/** Client for the backend model endpoints. Runs batches with limited concurrency and reports progress. */
export async function postJSON<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export async function inBatches<I, O>(
  items: I[],
  size: number,
  concurrency: number,
  run: (batch: I[]) => Promise<O[]>,
  onProgress: (done: number, total: number, partial: O[]) => void,
  signal?: AbortSignal,
): Promise<{ results: O[]; errors: string[] }> {
  const batches: I[][] = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  const results: O[] = [];
  const errors: string[] = [];
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < batches.length && !signal?.aborted) {
      const b = batches[next++];
      try {
        results.push(...(await run(b)));
      } catch (e) {
        if (signal?.aborted) return;
        errors.push((e as Error).message);
      }
      done += b.length;
      onProgress(done, items.length, [...results]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, batches.length) }, worker));
  return { results, errors };
}
