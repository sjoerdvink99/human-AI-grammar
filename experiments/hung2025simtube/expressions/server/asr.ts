// model_1 translate: audio → transcript (local Whisper via transformers.js).
import fs from 'node:fs';
import wavefile from 'wavefile';
import { pipeline } from '@huggingface/transformers';
import type { Transcript } from './types.ts';

const ASR_MODEL = process.env.ASR_MODEL || 'Xenova/whisper-base';
let asrPromise: Promise<any> | null = null;

function getAsr() {
  asrPromise ??= pipeline('automatic-speech-recognition', ASR_MODEL);
  return asrPromise;
}

function readWav(file: string): Float32Array {
  const wav = new (wavefile as any).WaveFile(fs.readFileSync(file));
  wav.toBitDepth('32f');
  wav.toSampleRate(16000);
  let samples = wav.getSamples();
  if (Array.isArray(samples)) samples = samples[0];
  return samples as Float32Array;
}

export async function transcribe(audioFile: string | null): Promise<Transcript> {
  if (!audioFile) return { text: '', segments: [], engine: 'none', note: 'The video has no audio track.' };
  const samples = readWav(audioFile);
  const asr = await getAsr();
  const out = await asr(samples, { chunk_length_s: 30, stride_length_s: 5, return_timestamps: true });
  const chunks: { timestamp: [number, number | null]; text: string }[] = out.chunks ?? [];
  const duration = samples.length / 16000;
  const segments = chunks
    .map((c) => ({ start: c.timestamp[0] ?? 0, end: c.timestamp[1] ?? duration, text: c.text.trim() }))
    .filter((s) => s.text && !/^\[.*\]$|^\(.*\)$/.test(s.text));
  return { text: segments.map((s) => s.text).join(' '), segments, engine: ASR_MODEL };
}
