// tool_1 extract (transcript) and tool_3 translate (spoken instruction → text).
// Whisper (tiny.en) running locally through transformers.js. Input: 16 kHz mono Float32 PCM.
import path from 'node:path';
import { DATA_DIR } from './store';
import type { TranscriptChunk } from '../shared/types';

type Asr = (audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string; chunks?: { timestamp: [number, number | null]; text: string }[] }>;
let asrPromise: Promise<Asr> | null = null;

async function getAsr(): Promise<Asr> {
  if (!asrPromise) {
    asrPromise = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.cacheDir = path.join(DATA_DIR, 'models');
      const model = process.env.ASR_MODEL ?? 'Xenova/whisper-base.en';
      console.log(`[asr] loading ${model}`);
      return (await pipeline('automatic-speech-recognition', model)) as unknown as Asr;
    })();
    asrPromise.catch(() => (asrPromise = null));
  }
  return asrPromise;
}

export function warmAsr() {
  getAsr().catch((e) => console.warn('[asr] warm-up failed:', e.message));
}

export function pcmFromBuffer(buf: Buffer): Float32Array {
  const copy = new Uint8Array(buf.byteLength - (buf.byteLength % 4));
  copy.set(buf.subarray(0, copy.byteLength));
  return new Float32Array(copy.buffer);
}

/** Whisper hallucinates on silence; drop typical artefacts. */
function clean(text: string) {
  const t = text.replace(/\[(?:BLANK_AUDIO|MUSIC|Music|music|NO SPEECH)\]|\((?:music|upbeat music|silence)\)/g, '').trim();
  return t;
}

/** tool_1 extract: timestamped transcript of the whole recipe audio */
export async function transcribeRecipe(pcm: Float32Array): Promise<TranscriptChunk[]> {
  const asr = await getAsr();
  const out = await asr(pcm, { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5 });
  const duration = pcm.length / 16000;
  const chunks = (out.chunks ?? [{ timestamp: [0, duration] as [number, number], text: out.text }])
    .map((c) => ({ start: c.timestamp[0] ?? 0, end: c.timestamp[1] ?? duration, text: clean(c.text) }))
    .filter((c) => c.text.length > 0);
  return chunks;
}

/** tool_3 translate: one spoken instruction to text */
export async function transcribeUtterance(pcm: Float32Array): Promise<string> {
  if (pcm.length < 16000 * 0.3) return '';
  const asr = await getAsr();
  const out = await asr(pcm, { chunk_length_s: 30 });
  return clean(out.text);
}
