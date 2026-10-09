import { callModel } from './model';
import { keywordRegex } from '../src/lib/text';
import type { Concept, Phrase } from '../src/lib/types';

export interface ConceptRequest {
  phrases: Phrase[]; // r3
  sampleDocs: string[]; // a sample of r1 for context
}

const SYSTEM = `You organise a document collection into interpretable concepts.
A concept is a recurring theme that can be detected in a document by literal keywords.
Return only JSON matching the schema.`;

const SCHEMA = {
  type: 'object',
  properties: {
    concepts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '1-3 word concept name' },
          description: { type: 'string', description: 'one sentence' },
          keywords: { type: 'array', items: { type: 'string' }, description: '3-10 literal words or short phrases' },
        },
        required: ['name', 'description', 'keywords'],
      },
    },
  },
  required: ['concepts'],
};

export function buildPrompt(req: ConceptRequest): string {
  return `Candidate key phrases mined from the collection (phrase — number of documents containing it):
${req.phrases.map((p) => `- ${p.phrase} — ${p.docFreq}`).join('\n')}

Example documents:
${req.sampleDocs.map((d, i) => `${i + 1}. ${d}`).join('\n')}

Extract 6 to 10 distinct concepts that together cover the collection.
For each concept give a short name, a one-sentence description, and 3 to 10 keywords.
Keywords must be literal lowercase words or short phrases as they appear in the documents (base forms; plurals are matched automatically).
Do not reuse a keyword across concepts.`;
}

/**
 * Validates model output: well-formed fields, deduplicated names and keywords, and only keywords that
 * literally occur in the collection (so every concept can be expanded into document scores by tool_2).
 */
export function validateConcepts(raw: unknown, corpus: string[]): Concept[] {
  const list = (raw as { concepts?: unknown })?.concepts;
  if (!Array.isArray(list)) throw new Error('Model output has no concepts array');
  const seenNames = new Set<string>();
  const seenKw = new Set<string>();
  const out: Concept[] = [];
  for (const c of list) {
    const name = typeof c?.name === 'string' ? c.name.trim() : '';
    if (!name || seenNames.has(name.toLowerCase())) continue;
    const keywords: string[] = (Array.isArray(c.keywords) ? c.keywords : [])
      .filter((k: unknown): k is string => typeof k === 'string')
      .map((k: string) => k.toLowerCase().trim())
      .filter((k: string) => k && !seenKw.has(k) && corpus.some((d) => keywordRegex(k).test(d)));
    if (!keywords.length) continue;
    keywords.forEach((k) => seenKw.add(k));
    seenNames.add(name.toLowerCase());
    out.push({
      id: `c${out.length}`,
      name,
      description: typeof c.description === 'string' ? c.description.trim() : '',
      keywords,
    });
  }
  if (out.length < 2) throw new Error('Model returned fewer than two usable concepts');
  return out;
}

/** [model_1 extract] r3 (+ r1 sample) → r4 */
export async function extractConcepts(req: ConceptRequest, corpus: string[]): Promise<Concept[]> {
  const raw = await callModel<unknown>({ system: SYSTEM, prompt: buildPrompt(req), schema: SCHEMA });
  return validateConcepts(raw, corpus);
}
