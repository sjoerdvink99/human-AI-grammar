// diffusiondb: artifact tabular. A local table of (prompt, parameters, image) rows plus the
// precomputed database prompt and image embeddings (model_2 translate, run once at seed time).
import fs from 'node:fs';
import path from 'node:path';
import type { DbRow } from '../shared/types.js';
import { hashKey, primeCache } from './embed.js';

export const DB_FILE = path.resolve('data/diffusiondb.json');
export const DB_EMB_FILE = path.resolve('data/diffusiondb_embeddings.json');

export interface DbEmbeddings {
  /** database_image_embeddings, keyed by row id */
  image: Record<string, number[]>;
  /** retrieved_prompt_features source, keyed by row id */
  prompt: Record<string, number[]>;
}

let rows: DbRow[] | null = null;
let embeddings: DbEmbeddings | null = null;

export function loadDb(): { rows: DbRow[]; embeddings: DbEmbeddings } {
  if (!rows) {
    if (!fs.existsSync(DB_FILE)) throw new Error('data/diffusiondb.json missing — run `npm run seed`');
    rows = (JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) as DbRow[]).filter((r) => r.svg);
  }
  if (!embeddings) {
    embeddings = fs.existsSync(DB_EMB_FILE)
      ? JSON.parse(fs.readFileSync(DB_EMB_FILE, 'utf8'))
      : { image: {}, prompt: {} };
    // Make cached vectors available to embed() so database items are never re-encoded.
    const prime: Record<string, number[]> = {};
    for (const r of rows) {
      if (embeddings!.image[r.id]) prime[hashKey('image', r.svg)] = embeddings!.image[r.id];
      if (embeddings!.prompt[r.id]) prime[hashKey('text', r.prompt)] = embeddings!.prompt[r.id];
    }
    primeCache(prime);
  }
  return { rows, embeddings: embeddings! };
}

/** Mean of database image vectors; subtracted before cosine similarity so shared biases cancel. */
let meanCache: number[] | null = null;
export function dbMean(): number[] {
  if (meanCache) return meanCache;
  const { embeddings } = loadDb();
  const vs = [...Object.values(embeddings.image), ...Object.values(embeddings.prompt)];
  if (!vs.length) return (meanCache = []);
  const m = new Array(vs[0].length).fill(0);
  for (const v of vs) v.forEach((x, i) => (m[i] += x / vs.length));
  return (meanCache = m);
}
