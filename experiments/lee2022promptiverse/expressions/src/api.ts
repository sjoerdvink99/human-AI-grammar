import type { CandidateEntity, CandidateGraph, RecommendedClass } from './types.ts';
import type { RecommendInput } from '../server/model2.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

/** [model_1 extract] */
export function extract(transcript: string) {
  return post<{ candidate_entities: CandidateEntity[]; candidate_relations: CandidateGraph }>('/api/extract', { transcript });
}

/** [model_2 assign] */
export async function recommendClasses(input: RecommendInput): Promise<RecommendedClass[]> {
  return (await post<{ recommended_classes: RecommendedClass[] }>('/api/recommend-classes', input)).recommended_classes;
}
