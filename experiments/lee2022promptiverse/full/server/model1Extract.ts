// Process 1 — [model_1 extract]: transcript_1 → candidate_entities_1 + candidate_relations_1
import { callModel, parseJsonReply } from './llm';
import { occursIn, sentencesContaining, slug, splitSentences } from '../shared/text';
import type { CandidateEntity, CandidateRelations } from '../shared/types';

const SYSTEM = `You are model_1, an entity and relation extraction model for lecture transcripts.
You identify the knowledge concepts (entities) a lecture teaches and the pairs of concepts that are related.
Respond with a single JSON object and nothing else.`;

const MAX_CHARS = 20_000;

export async function extractKnowledge(
  transcript: string,
): Promise<{ candidateEntities: CandidateEntity[]; candidateRelations: CandidateRelations }> {
  const text = transcript.slice(0, MAX_CHARS);
  const prompt = `Extract candidate knowledge entities and relations from this lecture transcript.

Rules:
- Entities are domain concepts a student should learn (nouns or noun phrases, 1-4 words), not people's names, filler words, or generic words like "lecture" or "example".
- Copy every entity EXACTLY as it is written in the transcript (same words), so it can be found by text search. Use the singular form when the transcript uses both.
- Extract between 15 and 60 entities depending on transcript length.
- Relations are unordered-or-ordered pairs [head, tail] of extracted entities that the transcript states or implies are related. Up to 80 relations.

Return JSON: {"entities": ["..."], "relations": [["head entity", "tail entity"], ...]}

TRANSCRIPT:
"""
${text}
"""`;

  const reply = await callModel({ system: SYSTEM, prompt });
  const raw = parseJsonReply<{ entities?: unknown; relations?: unknown }>(reply);
  return validateExtraction(transcript, raw);
}

/** Enforce the representation: entities must be concepts that occur in the transcript. */
export function validateExtraction(
  transcript: string,
  raw: { entities?: unknown; relations?: unknown },
): { candidateEntities: CandidateEntity[]; candidateRelations: CandidateRelations } {
  const sentences = splitSentences(transcript);
  const entities: CandidateEntity[] = [];
  const bySlug = new Map<string, CandidateEntity>();
  for (const e of Array.isArray(raw.entities) ? raw.entities : []) {
    if (typeof e !== 'string') continue;
    const label = e.trim();
    const id = slug(label);
    if (!id || label.length > 60 || bySlug.has(id)) continue;
    if (!occursIn(label, transcript)) continue; // must come from the transcript
    const c = { id, label, sentences: sentencesContaining(label, sentences) };
    bySlug.set(id, c);
    entities.push(c);
  }
  const links: CandidateRelations['links'] = [];
  const seen = new Set<string>();
  for (const r of Array.isArray(raw.relations) ? raw.relations : []) {
    if (!Array.isArray(r) || r.length < 2) continue;
    const s = bySlug.get(slug(String(r[0])));
    const t = bySlug.get(slug(String(r[1])));
    if (!s || !t || s.id === t.id) continue;
    const key = [s.id, t.id].sort().join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ source: s.id, target: t.id });
  }
  return { candidateEntities: entities, candidateRelations: { links } };
}
