// model_4 translate: text → embedding vectors (local MiniLM sentence embeddings).
import { pipeline } from '@huggingface/transformers';

const EMBED_MODEL = process.env.EMBED_MODEL || 'Xenova/all-MiniLM-L6-v2';
let extractor: Promise<any> | null = null;

export const embeddingEngine = EMBED_MODEL;

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (!texts.length) return [];
  extractor ??= pipeline('feature-extraction', EMBED_MODEL);
  const ex = await extractor;
  const out = await ex(texts, { pooling: 'mean', normalize: true });
  return out.tolist() as number[][];
}

/** keyword_embedding: mean of the normalized keyword embeddings. */
export function meanVector(vectors: number[][]): number[] {
  const dim = vectors[0]?.length ?? 0;
  const m = new Array(dim).fill(0);
  for (const v of vectors) for (let i = 0; i < dim; i++) m[i] += v[i] / vectors.length;
  return m;
}
