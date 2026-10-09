import { z } from 'zod';
import { callModelJson } from './model.ts';
import type { CandidateEntity, CandidateGraph } from '../src/types.ts';

// [model_1 extract]: transcript_1 -> candidate_entities_1* + candidate_relations_1

const SYSTEM = `You are model_1, a concept extractor. From a transcript you extract the key concepts
(entities) a learner should understand and the relations between them that the transcript states or
clearly implies. You reply with JSON only, no prose.`;

const Schema = z.object({
  entities: z
    .array(
      z.object({
        name: z.string().min(1),
        description: z.string().default(''),
        quote: z.string().default(''),
      }),
    )
    .min(1),
  relations: z
    .array(
      z.object({
        source: z.string().min(1),
        target: z.string().min(1),
        label: z.string().default('related to'),
        evidence: z.string().default(''),
      }),
    )
    .default([]),
});

export function slug(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'entity';
}

export async function extractCandidates(
  transcript: string,
): Promise<{ candidate_entities: CandidateEntity[]; candidate_relations: CandidateGraph }> {
  const prompt = `Transcript:
"""
${transcript}
"""

Return JSON of the form:
{
  "entities": [{"name": "short concept name (1-4 words)", "description": "one-sentence definition grounded in the transcript", "quote": "a short verbatim phrase from the transcript mentioning it"}],
  "relations": [{"source": "entity name", "target": "entity name", "label": "short verb phrase, e.g. 'is a type of'", "evidence": "short verbatim phrase from the transcript"}]
}
Extract between 8 and 40 entities, ordered by importance. Every relation's source and target must be
exactly one of the entity names you listed. Do not invent concepts that are not in the transcript.`;

  return callModelJson({ system: SYSTEM, prompt }, (raw) => {
    const parsed = Schema.parse(raw);
    // Enforce: unique entities, ids derived from names; quotes must come from the transcript.
    const lower = transcript.toLowerCase();
    const byName = new Map<string, CandidateEntity>();
    for (const e of parsed.entities) {
      const key = e.name.trim().toLowerCase();
      if (byName.has(key)) continue;
      let id = slug(e.name);
      while ([...byName.values()].some((x) => x.id === id)) id += '-2';
      const quote = e.quote && lower.includes(e.quote.toLowerCase()) ? e.quote : '';
      byName.set(key, { id, name: e.name.trim(), description: e.description, quote });
    }
    const edges = parsed.relations
      .map((r) => ({
        s: byName.get(r.source.trim().toLowerCase()),
        t: byName.get(r.target.trim().toLowerCase()),
        r,
      }))
      .filter((x) => x.s && x.t && x.s !== x.t)
      .map(({ s, t, r }) => ({ source: s!.id, target: t!.id, label: r.label, evidence: r.evidence }));
    return { candidate_entities: [...byName.values()], candidate_relations: { edges } };
  });
}
