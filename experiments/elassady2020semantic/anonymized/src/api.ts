import type { Concept, Doc, Phrase } from './lib/types';

/** Client for [model_1 extract]: sends r3 (+ a sample of r1) to the backend, receives validated r4. */
export async function fetchConcepts(phrases: Phrase[], docs: Doc[]): Promise<Concept[]> {
  const step = Math.max(1, Math.floor(docs.length / 15));
  const sampleDocs = docs.filter((_, i) => i % step === 0).slice(0, 15).map((d) => d.text.slice(0, 400));
  const res = await fetch('/api/concepts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phrases: phrases.slice(0, 60), sampleDocs, corpus: docs.map((d) => d.text) }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body.concepts as Concept[];
}
