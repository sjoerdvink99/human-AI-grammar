import { createHash } from 'node:crypto';
import { callModel } from './llm.ts';
import { tokenize } from '../shared/similarity.ts';

/**
 * model_2 translate: an embedding model turning texts into vectors.
 *
 * Only the Claude CLI is available (no embedding endpoint), so the default model_2 provider is a
 * separate Claude configuration that projects each text onto a fixed list of semantic axes
 * (here: the rubric's guiding questions, or retrieval query snippets), returning one 0–1 value per
 * axis. Set EMBED_PROVIDER=lexical to use a local hashed TF-IDF embedder instead.
 */
const PROVIDER = process.env.EMBED_PROVIDER || 'model';
const cache = new Map<string, number[]>();

export async function embedTexts(texts: string[], axes: string[]): Promise<number[][]> {
  if (PROVIDER === 'lexical' || axes.length === 0) return lexicalEmbed(texts);
  const axesKey = hash(axes.join('\u0001'));
  const result: (number[] | null)[] = texts.map((t) => cache.get(axesKey + hash(t)) ?? null);
  const missing = texts.map((t, i) => (result[i] ? -1 : i)).filter((i) => i >= 0);
  const BATCH = 6;
  const batches: number[][] = [];
  for (let i = 0; i < missing.length; i += BATCH) batches.push(missing.slice(i, i + BATCH));
  await Promise.all(
    batches.map(async (idx) => {
      const vectors = await modelEmbedBatch(idx.map((i) => texts[i]), axes);
      idx.forEach((i, k) => {
        result[i] = vectors[k];
        cache.set(axesKey + hash(texts[i]), vectors[k]);
      });
    }),
  );
  return result as number[][];
}

async function modelEmbedBatch(texts: string[], axes: string[]): Promise<number[][]> {
  const axisList = axes.map((a, i) => `A${i}: ${a}`).join('\n');
  const textList = texts.map((t, i) => `<text id="T${i}">\n${t.slice(0, 6000)}\n</text>`).join('\n');
  const out = await callModel<{ vectors: { id: string; values: number[] }[] }>({
    role: 'model_2 translate (embed)',
    system:
      'You are an embedding function. For each text, output a vector with exactly one number per axis, in axis order. ' +
      'Each number in [0,1] is how strongly and substantively the text addresses that axis (0 = not at all, 1 = fully and well). ' +
      'Be consistent across texts so vectors are comparable. Output only the JSON.',
    prompt: `AXES (${axes.length}):\n${axisList}\n\nTEXTS (${texts.length}):\n${textList}`,
    schema: {
      type: 'object',
      properties: {
        vectors: {
          type: 'array',
          items: {
            type: 'object',
            properties: { id: { type: 'string' }, values: { type: 'array', items: { type: 'number' } } },
            required: ['id', 'values'],
          },
        },
      },
      required: ['vectors'],
    },
  });
  // Validate: one vector per text, exact dimension, clamped values.
  return texts.map((_, i) => {
    const v = out.vectors?.find((x) => x.id === `T${i}`)?.values ?? out.vectors?.[i]?.values ?? [];
    return axes.map((_, k) => Math.min(1, Math.max(0, Number(v[k]) || 0)));
  });
}

const DIM = 512;
function lexicalEmbed(texts: string[]): number[][] {
  const docs = texts.map((t) => tokenize(t).filter((w) => w.length > 2));
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  return docs.map((d) => {
    const v = new Array(DIM).fill(0);
    for (const w of d) {
      const idf = Math.log(1 + docs.length / (df.get(w) ?? 1));
      v[parseInt(hash(w).slice(0, 8), 16) % DIM] += idf;
    }
    return v;
  });
}

function hash(s: string) {
  return createHash('sha1').update(s).digest('hex');
}
