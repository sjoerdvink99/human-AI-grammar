// process 1: [model_1 translate] corpus + embedding_settings → document_embeddings
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { EmbeddingSettings } from '../shared/types.js';
import { docText, getCorpus } from './corpus.js';
import { callModelJSON } from './model/provider.js';
import { documentEncoderPrompt } from './model/prompts.js';
import { asConcepts, Concepts, vectorize } from './vectorize.js';

const DIR = path.resolve('data/cache/embeddings');
mkdirSync(DIR, { recursive: true });

export interface EmbeddingSet {
  id: string;
  corpusId: string;
  settings: EmbeddingSettings;
  vectors: Map<string, Float32Array>;
}
const mem = new Map<string, EmbeddingSet>();
const BATCH = Number(process.env.ENCODE_BATCH ?? 12);

export const embeddingIdFor = (corpusId: string, s: EmbeddingSettings) =>
  createHash('sha1').update(JSON.stringify([corpusId, s.network, [...s.textFields].sort()])).digest('hex').slice(0, 12);

export function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

export async function encodeDocuments(
  corpusId: string,
  settings: EmbeddingSettings,
  onProgress: (p: number, msg: string) => void,
): Promise<EmbeddingSet> {
  if (!settings.textFields.length) throw new Error('select at least one text field');
  const id = embeddingIdFor(corpusId, settings);
  const cached = getEmbeddingSet(id, true);
  if (cached) return cached;
  const corpus = getCorpus(corpusId);
  const docs = corpus.rows.map((r) => ({ id: r.__id, text: docText(r, settings.textFields) }));
  const batches = chunk(docs, BATCH);
  const concepts = new Map<string, Concepts>();
  let done = 0;
  onProgress(0, `encoding ${docs.length} documents with model_1 (${settings.network})`);
  await Promise.all(
    batches.map(async (b) => {
      const res = await callModelJSON(
        { role: 'model_1', model: settings.network, prompt: documentEncoderPrompt(b) },
        (v: any) => {
          if (!Array.isArray(v?.docs)) throw new Error('missing docs');
          return v.docs as { id: string; concepts: unknown }[];
        },
      );
      for (const r of res) {
        try { concepts.set(String(r.id), asConcepts(r.concepts)); } catch { /* skipped, falls back to text-only */ }
      }
      done += b.length;
      onProgress(done / docs.length, `encoded ${done}/${docs.length}`);
    }),
  );
  const vectors = new Map<string, Float32Array>();
  for (const d of docs) vectors.set(d.id, vectorize(d.text, concepts.get(d.id) ?? []));
  const set: EmbeddingSet = { id, corpusId, settings, vectors };
  mem.set(id, set);
  writeFileSync(
    path.join(DIR, id + '.json'),
    JSON.stringify({ id, corpusId, settings, concepts: Object.fromEntries(concepts) }),
  );
  return set;
}

/** Load an embedding set (re-vectorizing from cached concepts). */
export function getEmbeddingSet(id: string, quiet = false): EmbeddingSet | undefined {
  const m = mem.get(id);
  if (m) return m;
  const f = path.join(DIR, id + '.json');
  if (!existsSync(f)) {
    if (quiet) return undefined;
    throw new Error(`embeddings ${id} not found — run the encoder again`);
  }
  const raw = JSON.parse(readFileSync(f, 'utf8'));
  const corpus = getCorpus(raw.corpusId);
  const vectors = new Map<string, Float32Array>();
  for (const r of corpus.rows) vectors.set(r.__id, vectorize(docText(r, raw.settings.textFields), raw.concepts[r.__id] ?? []));
  const set: EmbeddingSet = { id, corpusId: raw.corpusId, settings: raw.settings, vectors };
  mem.set(id, set);
  return set;
}
