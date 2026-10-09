/**
 * Local embedding models (non-generative).
 * model_2 = sentence embedding model  -> Xenova/all-MiniLM-L6-v2
 * model_4 = multimodal embedding model -> Xenova/clip-vit-base-patch32 (image + text towers)
 */
import {
  pipeline,
  env,
  AutoTokenizer,
  AutoProcessor,
  CLIPTextModelWithProjection,
  CLIPVisionModelWithProjection,
  RawImage,
} from '@huggingface/transformers';
import path from 'node:path';
import { normalize } from '../tools/vector.js';

env.cacheDir = path.resolve('.model-cache');

const SENTENCE_MODEL = 'Xenova/all-MiniLM-L6-v2';
const CLIP_MODEL = 'Xenova/clip-vit-base-patch32';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let sentence: Promise<any> | null = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let clip: Promise<{ tok: any; text: any; proc: any; vision: any }> | null = null;

/** model_2 translate: text -> 384-d normalised sentence vectors. */
export async function embedSentences(texts: string[], batch = 64): Promise<number[][]> {
  sentence ??= pipeline('feature-extraction', SENTENCE_MODEL);
  const fe = await sentence;
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += batch) {
    const t = await fe(texts.slice(i, i + batch), { pooling: 'mean', normalize: true });
    out.push(...(t.tolist() as number[][]));
  }
  return out;
}

function loadClip() {
  clip ??= (async () => ({
    tok: await AutoTokenizer.from_pretrained(CLIP_MODEL),
    text: await CLIPTextModelWithProjection.from_pretrained(CLIP_MODEL),
    proc: await AutoProcessor.from_pretrained(CLIP_MODEL),
    vision: await CLIPVisionModelWithProjection.from_pretrained(CLIP_MODEL),
  }))();
  return clip;
}

/** model_4 (text tower): texts -> 512-d normalised CLIP vectors. */
export async function clipEmbedTexts(texts: string[], batch = 64): Promise<number[][]> {
  const m = await loadClip();
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += batch) {
    const inputs = m.tok(texts.slice(i, i + batch), { padding: true, truncation: true });
    const { text_embeds } = await m.text(inputs);
    out.push(...(text_embeds.tolist() as number[][]).map(normalize));
  }
  return out;
}

/** model_4 (image tower): PNG bytes -> 512-d normalised CLIP vector. */
export async function clipEmbedImage(png: Buffer): Promise<number[]> {
  const m = await loadClip();
  const img = await RawImage.fromBlob(new Blob([new Uint8Array(png)]));
  const { image_embeds } = await m.vision(await m.proc(img));
  return normalize((image_embeds.tolist() as number[][])[0]);
}
