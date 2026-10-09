import fs from 'node:fs/promises';
import wavefile from 'wavefile';

/**
 * Process 3: (audio_recording_1) -> [tool translate] -> (transcript_1)
 * Deterministic speech-to-text: local Whisper (tiny.en) through transformers.js, greedy decoding.
 * The browser uploads 16 kHz mono WAV (see web/src/wav.ts).
 */
type Asr = (audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string } | { text: string }[]>;
let asrPromise: Promise<Asr> | null = null;

function getAsr(): Promise<Asr> {
  if (!asrPromise) {
    asrPromise = (async () => {
      const { pipeline } = await import('@xenova/transformers');
      return (await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en')) as unknown as Asr;
    })();
    asrPromise.catch(() => (asrPromise = null));
  }
  return asrPromise;
}

export function decodeWav(buf: Buffer): { samples: Float32Array; durationSec: number } {
  const wav = new wavefile.WaveFile(buf);
  wav.toBitDepth('32f');
  wav.toSampleRate(16000);
  let s = wav.getSamples() as unknown;
  if (Array.isArray(s)) {
    // multi-channel: average channels into mono
    const chans = s as Float64Array[];
    const mono = new Float32Array(chans[0].length);
    for (let i = 0; i < mono.length; i++) {
      let sum = 0;
      for (const c of chans) sum += c[i];
      mono[i] = sum / chans.length;
    }
    return { samples: mono, durationSec: mono.length / 16000 };
  }
  const samples = new Float32Array(s as Float64Array);
  return { samples, durationSec: samples.length / 16000 };
}

export async function transcribe(wavPath: string): Promise<string> {
  const { samples } = decodeWav(await fs.readFile(wavPath));
  const asr = await getAsr();
  const out = await asr(samples, { chunk_length_s: 30, stride_length_s: 5, do_sample: false });
  const text = (Array.isArray(out) ? out.map((o) => o.text).join(' ') : out.text).trim();
  return text;
}

/** Load the model in the background at startup so the first transcription is quick. */
export function warmUpTranscriber(): void {
  getAsr().catch((e) => console.warn('[transcribe] warm-up failed:', e.message));
}
