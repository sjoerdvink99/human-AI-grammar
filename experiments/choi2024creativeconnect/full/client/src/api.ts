import type { Arrangement, Idea, Job, Layout, MergeResult, MoreSketchesResult, ReferenceAnalysis } from '../../shared/types.ts';

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}

export async function importReference(file: File): Promise<Job<ReferenceAnalysis>> {
  const fd = new FormData();
  fd.append('image', file);
  return json(await fetch('/api/references', { method: 'POST', body: fd }));
}

export async function recommendKeywords(basis: string[], existing: string[]): Promise<string[]> {
  const r = await json<{ keywords: string[] }>(
    await fetch('/api/recommend', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ basis, existing }) }),
  );
  return r.keywords;
}

export async function merge(mergeKeywords: string[], arrangement?: Arrangement): Promise<Job<MergeResult>> {
  return json(
    await fetch('/api/merge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mergeKeywords, arrangement }),
    }),
  );
}

export async function moreSketches(idea: Idea, layoutVariants: Layout[], usedLayoutIndices: number[], aspect: number): Promise<Job<MoreSketchesResult>> {
  return json(
    await fetch('/api/more-sketches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idea: { description: idea.description, objects: idea.objects }, layoutVariants, usedLayoutIndices, aspect }),
    }),
  );
}

/** Poll a job until it finishes, reporting every update. */
export async function pollJob<T>(job: Job<T>, onUpdate: (j: Job<T>) => void): Promise<T> {
  let current = job;
  onUpdate(current);
  while (current.status === 'running') {
    await new Promise((r) => setTimeout(r, 1000));
    current = await json<Job<T>>(await fetch(`/api/jobs/${job.id}`));
    onUpdate(current);
  }
  if (current.status === 'error') throw new Error(current.error ?? 'job failed');
  return current.result as T;
}

export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
