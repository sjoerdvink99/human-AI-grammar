// model_2 (speech recognition) and model_3 (sentence embedding), run locally with transformers.js.
import { pipeline } from '@huggingface/transformers';

const ASR_MODEL = process.env.MODEL_2 || 'Xenova/whisper-base.en';
const EMBED_MODEL = process.env.MODEL_3 || 'Xenova/all-MiniLM-L6-v2';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let asrP: Promise<any> | null = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let embedP: Promise<any> | null = null;

/** [model_2 translate] voice_request (16 kHz mono PCM) -> request (text). */
export async function transcribe(samples: Float32Array): Promise<string> {
  asrP ??= pipeline('automatic-speech-recognition', ASR_MODEL);
  const asr = await asrP;
  const out = await asr(samples, { chunk_length_s: 30 });
  const text = (Array.isArray(out) ? out.map((o) => o.text).join(' ') : out.text) as string;
  return text.replace(/\[.*?\]|\(.*?\)/g, '').trim();
}

const cache = new Map<string, Float32Array>();

/** model_3: unit-normalised sentence embeddings. */
export async function embed(texts: string[]): Promise<Float32Array[]> {
  embedP ??= pipeline('feature-extraction', EMBED_MODEL);
  const missing = [...new Set(texts.filter((t) => !cache.has(t)))];
  if (missing.length) {
    const ex = await embedP;
    const out = await ex(missing, { pooling: 'mean', normalize: true });
    const dim = out.dims[1] as number;
    const data = out.data as Float32Array;
    missing.forEach((t, i) => cache.set(t, data.slice(i * dim, (i + 1) * dim)));
  }
  return texts.map((t) => cache.get(t)!);
}

export function cosine(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** Warm both models in the background so the first request is fast. */
export function warmLocalModels() {
  embed(['warm up']).catch((e) => console.warn('embedding model failed to load:', e.message));
  asrP ??= pipeline('automatic-speech-recognition', ASR_MODEL);
  asrP.catch((e: Error) => console.warn('speech model failed to load:', e.message));
}
