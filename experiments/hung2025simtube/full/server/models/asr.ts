// model_1 (speech recognition): Whisper via transformers.js, run locally on 16 kHz mono PCM.
import { env, pipeline } from '@huggingface/transformers';
import path from 'node:path';
import type { TranscriptSegment } from '../../shared/types.ts';

env.cacheDir = path.resolve('.cache/transformers');
const ASR_MODEL = process.env.ASR_MODEL || 'Xenova/whisper-tiny';

type Chunk = { timestamp: [number, number | null]; text: string };
type Asr = (audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string; chunks?: Chunk[] }>;
let asrPromise: Promise<Asr> | null = null;

/** model_1 translate: audio -> time-stamped transcript */
export async function transcribe(pcm: Float32Array, durationSec: number): Promise<TranscriptSegment[]> {
  if (pcm.length < 16000 * 0.5) return [];
  asrPromise ??= pipeline('automatic-speech-recognition', ASR_MODEL) as unknown as Promise<Asr>;
  const asr = await asrPromise;
  const out = await asr(pcm, { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5 });
  const chunks = out.chunks ?? [{ timestamp: [0, durationSec], text: out.text }];
  return chunks
    .map((c) => ({ start: c.timestamp[0] ?? 0, end: c.timestamp[1] ?? durationSec, text: c.text.trim() }))
    .filter((s) => s.text && !/^\[.*\]$|^\(.*\)$/.test(s.text));
}
