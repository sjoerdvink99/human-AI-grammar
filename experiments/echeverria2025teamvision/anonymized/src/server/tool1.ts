// tool_1 — P3: (r4: artifact audio)* -> [tool_1 extract] -> (r5: artifact tabular)
import type { AudioFeatureRow } from '../shared/types.ts';

export const WINDOW = 0.5; // seconds per feature window

export interface PcmAudio {
  sampleRate: number;
  samples: Float32Array; // mono, -1..1
}

/** Parse a PCM WAV file (8/16/24/32-bit int or 32-bit float, any channel count) into mono floats. */
export function parseWav(buf: Buffer): PcmAudio {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Not a RIFF/WAVE file');
  }
  let off = 12;
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  let data: Buffer | null = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = buf.subarray(off + 8, Math.min(buf.length, off + 8 + size));
    if (id === 'fmt ') {
      let format = body.readUInt16LE(0);
      if (format === 0xfffe && body.length >= 26) format = body.readUInt16LE(24); // WAVE_FORMAT_EXTENSIBLE
      fmt = { format, channels: body.readUInt16LE(2), rate: body.readUInt32LE(4), bits: body.readUInt16LE(14) };
    } else if (id === 'data') {
      data = body;
    }
    off += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('WAV missing fmt or data chunk');
  const { format, channels, rate, bits } = fmt;
  const bytes = bits / 8;
  const frames = Math.floor(data.length / (bytes * channels));
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      const p = (i * channels + c) * bytes;
      let v: number;
      if (format === 3 && bits === 32) v = data.readFloatLE(p);
      else if (bits === 16) v = data.readInt16LE(p) / 32768;
      else if (bits === 24) v = data.readIntLE(p, 3) / 8388608;
      else if (bits === 32) v = data.readInt32LE(p) / 2147483648;
      else if (bits === 8) v = (data.readUInt8(p) - 128) / 128;
      else throw new Error(`Unsupported WAV bit depth ${bits}`);
      sum += v;
    }
    out[i] = sum / channels;
  }
  return { sampleRate: rate, samples: out };
}

/** Windowed RMS energy and an energy-based voice-activity flag. */
export function extractAudioFeatures(participant: string, audio: PcmAudio): AudioFeatureRow[] {
  const win = Math.max(1, Math.round(audio.sampleRate * WINDOW));
  const rms: number[] = [];
  for (let s = 0; s < audio.samples.length; s += win) {
    let acc = 0;
    const end = Math.min(audio.samples.length, s + win);
    for (let i = s; i < end; i++) acc += audio.samples[i] * audio.samples[i];
    rms.push(Math.sqrt(acc / Math.max(1, end - s)));
  }
  const sorted = [...rms].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  const floor = sorted[Math.floor(sorted.length * 0.1)] ?? 0;
  const threshold = Math.max(0.005, floor * 3, p95 * 0.12);
  const raw = rms.map((r) => r > threshold);
  // close one-window gaps (hangover) so a pause between words does not split speech
  const speaking = raw.map((v, i) => v || (raw[i - 1] === true && raw[i + 1] === true));
  const peak = Math.max(1e-9, sorted[sorted.length - 1] ?? 0);
  return rms.map((r, i) => ({
    t: +(i * WINDOW).toFixed(3),
    participant,
    rms: +(r / peak).toFixed(4),
    speaking: speaking[i],
  }));
}
