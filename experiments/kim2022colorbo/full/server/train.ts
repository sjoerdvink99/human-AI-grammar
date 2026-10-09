// Process 1 — [model train]: training_palettes_1 -> color_embedding_1
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildVocabulary, hexToRgb, HEX_RE, nearestVocab } from '../shared/color';
import type { ColorEmbedding, Palette } from '../shared/types';
import { callModel } from './model';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PALETTES_PATH = resolve(ROOT, 'data/training_palettes.csv');
export const EMBEDDING_PATH = resolve(ROOT, 'data/color_embedding.json');
export const DIMS = 6;

export function loadTrainingPalettes(path = PALETTES_PATH): Palette[] {
  const lines = readFileSync(path, 'utf8').trim().split(/\r?\n/).slice(1);
  return lines
    .map((l) => l.split(',').map((s) => s.trim()))
    .map(([name, ...colors]) => ({ name, colors: colors.filter((c) => HEX_RE.test(c)) }))
    .filter((p) => p.colors.length >= 2);
}

export function loadEmbedding(): ColorEmbedding | null {
  if (!existsSync(EMBEDDING_PATH)) return null;
  return JSON.parse(readFileSync(EMBEDDING_PATH, 'utf8'));
}

const cos = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
const normalize = (v: number[]) => {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
};

/** Validates and normalises the model's vectors; throws if any vocabulary colour is missing. */
export function validateVectors(raw: unknown, ids: string[], dims: number): number[][] {
  const vectors = (raw as { vectors?: Record<string, unknown> })?.vectors;
  if (!vectors || typeof vectors !== 'object') throw new Error('Model output has no "vectors" object');
  return ids.map((id) => {
    const v = (vectors as Record<string, unknown>)[id];
    if (!Array.isArray(v) || v.length !== dims || !v.every((x) => typeof x === 'number' && Number.isFinite(x)))
      throw new Error(`Invalid vector for "${id}"`);
    return normalize(v as number[]);
  });
}

export function embeddingQuality(paletteIdx: number[][], vectors: number[][]) {
  let co = 0, coN = 0, rnd = 0, rndN = 0;
  for (const p of paletteIdx)
    for (let i = 0; i < p.length; i++)
      for (let j = i + 1; j < p.length; j++) if (p[i] !== p[j]) { co += cos(vectors[p[i]], vectors[p[j]]); coN++; }
  for (let i = 0; i < vectors.length; i++) for (let j = i + 1; j < vectors.length; j++) { rnd += cos(vectors[i], vectors[j]); rndN++; }
  return { coOccurringSimilarity: co / Math.max(1, coN), randomSimilarity: rnd / Math.max(1, rndN) };
}

export async function trainColorEmbedding(palettes = loadTrainingPalettes()): Promise<ColorEmbedding> {
  const vocab = buildVocabulary();
  const paletteIdx = palettes.map((p) => p.colors.map((c) => nearestVocab(hexToRgb(c), vocab)));
  const system =
    'You are a colour embedding model being trained. You learn from a collection of human-made colour palettes ' +
    'which colours are combined harmoniously, and output a vector space in which colours that go well together lie close. ' +
    'Reply with a single JSON object and nothing else.';
  const prompt = [
    `Vocabulary (${vocab.length} colours, id = hex):`,
    ...vocab.map((v) => `${v.id} = ${v.hex}`),
    '',
    `Training palettes (${palettes.length} rows; each colour mapped to its nearest vocabulary id):`,
    ...paletteIdx.map((p, i) => `${palettes[i].name}: ${[...new Set(p)].map((k) => vocab[k].id).join(' ')}`),
    '',
    `Learn a ${DIMS}-dimensional embedding. Colours that co-occur in the palettes, or would fit in such palettes, ` +
      'must have high cosine similarity; clashing colours must have low or negative similarity. ' +
      'Use the palettes as your evidence and colour-harmony knowledge only to fill gaps for colours that are rare in the data.',
    `Return {"vectors": {"<id>": [${DIMS} numbers between -1 and 1], ...}} with an entry for every one of the ${vocab.length} ids.`,
  ].join('\n');

  const raw = await callModel({ system, prompt, timeoutMs: 600_000 });
  const vectors = validateVectors(raw, vocab.map((v) => v.id), DIMS);
  const embedding: ColorEmbedding = {
    vocab, vectors, dims: DIMS, trainedAt: new Date().toISOString(),
    trainingPaletteCount: palettes.length, quality: embeddingQuality(paletteIdx, vectors),
  };
  mkdirSync(dirname(EMBEDDING_PATH), { recursive: true });
  writeFileSync(EMBEDDING_PATH, JSON.stringify(embedding, null, 1));
  return embedding;
}

// `npm run train` — offline training before interaction.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log('Training colour embedding from', PALETTES_PATH, '…');
  trainColorEmbedding()
    .then((e) => console.log(`Saved ${e.vocab.length}×${e.dims} embedding to ${EMBEDDING_PATH}`, e.quality))
    .catch((e) => { console.error(e); process.exit(1); });
}
