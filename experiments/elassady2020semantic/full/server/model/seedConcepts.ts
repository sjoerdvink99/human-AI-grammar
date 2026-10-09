// model_1 extract: corpus_keywords_1 + documents_1 → seed_concepts_1.
import type { Doc, Keyword, SeedConcept } from '../../shared/types.ts';
import type { Embeddings } from '../tools/embeddings.ts';
import { kmeans } from '../tools/linalg.ts';
import { normalizeToken } from '../tools/text.ts';
import { callModel } from './provider.ts';

const SYSTEM = `You act as a topic model used as a seed-word extraction heuristic for a concept-based text analysis tool.
Given a corpus' keywords and sample documents, you identify the main semantic concepts of the corpus and, for each,
a handful of seed words that best characterise it. You only ever use words from the provided keyword list, spelled exactly as listed.
You reply only with JSON matching the schema.`;

const SCHEMA = {
  type: 'object',
  properties: {
    concepts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'short concept name, 1-3 words' },
          seeds: { type: 'array', items: { type: 'string' }, description: '3-6 seed words from the keyword list' },
        },
        required: ['name', 'seeds'],
      },
    },
  },
  required: ['concepts'],
};

export function buildSeedPrompt(keywords: Keyword[], docs: Doc[], k: number): string {
  const kw = keywords.slice(0, 250).map((x) => x.word).join(', ');
  const step = Math.max(1, Math.floor(docs.length / 40));
  const sample = docs
    .filter((_, i) => i % step === 0)
    .slice(0, 40)
    .map((d) => `- ${d.title}: ${d.text.slice(0, 160).replace(/\s+/g, ' ')}…`)
    .join('\n');
  return `Corpus: ${docs.length} documents.

Keyword list (most descriptive first):
${kw}

Sample documents:
${sample}

Task: identify ${k} distinct semantic concepts that together cover the corpus. For each concept give a short name and 3-6 seed words.
Rules: every seed word must appear verbatim in the keyword list; a word may belong to only one concept; prefer specific, unambiguous words over generic ones.`;
}

/** Validation enforces the representation: seeds come from corpus_keywords, are unique across concepts, ≥2 per concept. */
export function validateSeeds(raw: unknown, keywords: Keyword[], k: number): SeedConcept[] {
  const vocab = new Set(keywords.map((x) => x.word));
  const used = new Set<string>();
  const list = (raw as { concepts?: unknown })?.concepts;
  if (!Array.isArray(list)) throw new Error('model_1 output has no concepts array');
  const out: SeedConcept[] = [];
  const names = new Set<string>();
  for (const c of list) {
    const name = String((c as SeedConcept)?.name ?? '').trim().slice(0, 40);
    const seeds = ((c as SeedConcept)?.seeds ?? [])
      .map((s) => String(s).toLowerCase().trim())
      .map((s) => (vocab.has(s) ? s : normalizeToken(s)))
      .filter((s) => vocab.has(s) && !used.has(s));
    const uniq = [...new Set(seeds)].slice(0, 6);
    if (!name || uniq.length < 2 || names.has(name.toLowerCase())) continue;
    uniq.forEach((s) => used.add(s));
    names.add(name.toLowerCase());
    out.push({ name, seeds: uniq });
  }
  if (out.length < 2) throw new Error('model_1 returned fewer than 2 valid concepts');
  return out.slice(0, Math.max(k, 2) + 2);
}

/** Deterministic fallback used only when the model call fails: k-means over keyword embeddings. */
export function fallbackSeeds(keywords: Keyword[], emb: Embeddings, k: number): SeedConcept[] {
  const top = keywords.filter((x) => emb.has(x.word)).slice(0, 150);
  const assign = kmeans(top.map((x) => emb.get(x.word)!), k, 5);
  const out: SeedConcept[] = [];
  for (let c = 0; c < k; c++) {
    const members = top.filter((_, i) => assign[i] === c).slice(0, 5);
    if (members.length >= 2) out.push({ name: members[0].word, seeds: members.map((m) => m.word) });
  }
  return out;
}

export async function extractSeedConcepts(keywords: Keyword[], docs: Doc[], k: number) {
  const res = await callModel(
    { step: 'model_1 extract', system: SYSTEM, prompt: buildSeedPrompt(keywords, docs, k), schema: SCHEMA },
    (raw) => validateSeeds(raw, keywords, k),
  );
  return { seeds: res.output, source: res.source };
}
