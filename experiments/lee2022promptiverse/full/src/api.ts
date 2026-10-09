import type { CandidateEntity, CandidateRelations, RecommendedClass } from '../shared/types';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** [model_1 extract] */
export function extract(transcript: string) {
  return post<{ candidateEntities: CandidateEntity[]; candidateRelations: CandidateRelations }>('/api/extract', { transcript });
}

/** [model_2 assign] */
export async function classify(transcript: string, head: string, tail: string) {
  return (await post<{ classes: RecommendedClass[] }>('/api/classify', { transcript, head, tail })).classes;
}
