import fs from 'node:fs';
import type { SpeechSegment } from './types.ts';

/** Minimal PCM WAV reader (16-bit integer or 32-bit float, any channel count → mono). */
export function readWav(buf: Buffer): { sampleRate: number; samples: Float32Array } {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Not a RIFF/WAVE file');
  }
  let off = 12;
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'fmt ') {
      fmt = {
        format: buf.readUInt16LE(body),
        channels: buf.readUInt16LE(body + 2),
        rate: buf.readUInt32LE(body + 4),
        bits: buf.readUInt16LE(body + 14),
      };
    } else if (id === 'data') {
      if (!fmt) throw new Error('WAV data before fmt chunk');
      const bytes = fmt.bits / 8;
      const frames = Math.floor(Math.min(size, buf.length - body) / (bytes * fmt.channels));
      const out = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let s = 0;
        for (let c = 0; c < fmt.channels; c++) {
          const p = body + (i * fmt.channels + c) * bytes;
          if (fmt.bits === 16) s += buf.readInt16LE(p) / 32768;
          else if (fmt.bits === 32 && fmt.format === 3) s += buf.readFloatLE(p);
          else if (fmt.bits === 32) s += buf.readInt32LE(p) / 2147483648;
          else if (fmt.bits === 8) s += (buf.readUInt8(p) - 128) / 128;
          else throw new Error(`Unsupported WAV bit depth ${fmt.bits}`);
        }
        out[i] = s / fmt.channels;
      }
      return { sampleRate: fmt.rate, samples: out };
    }
    off = body + size + (size % 2);
  }
  throw new Error('WAV has no data chunk');
}

export interface VadOptions {
  frameMs: number;
  /** frame is speech when its energy exceeds noiseFloor * ratio (in dB: +ratioDb) */
  ratioDb: number;
  /** absolute minimum energy in dBFS for speech */
  minDb: number;
  minSpeechMs: number;
  /** gaps shorter than this are bridged */
  maxGapMs: number;
  /** padding added to both ends of a segment */
  padMs: number;
}

export const DEFAULT_VAD: VadOptions = {
  frameMs: 30,
  ratioDb: 15,
  minDb: -45,
  minSpeechMs: 250,
  maxGapMs: 400,
  padMs: 60,
};

/**
 * tool_1 [extract]: energy-based voice activity detection on one microphone stream.
 * Adaptive noise floor (10th percentile frame energy) + hysteresis via gap bridging.
 * Because each student wears their own microphone, a high ratio above the floor also rejects
 * cross-talk from teammates picked up at lower level.
 */
export function detectSpeech(samples: Float32Array, sampleRate: number, opt: VadOptions = DEFAULT_VAD): Array<{ start: number; end: number }> {
  const frameLen = Math.max(1, Math.round((sampleRate * opt.frameMs) / 1000));
  const nFrames = Math.floor(samples.length / frameLen);
  if (nFrames === 0) return [];
  const db = new Float32Array(nFrames);
  for (let f = 0; f < nFrames; f++) {
    let sum = 0;
    for (let i = f * frameLen; i < (f + 1) * frameLen; i++) sum += samples[i] * samples[i];
    db[f] = 10 * Math.log10(sum / frameLen + 1e-12);
  }
  const sorted = Array.from(db).sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)];
  // Use the louder of: floor + ratio, absolute minimum, and 20 dB below the stream's own speech peak
  // level (99.5th percentile) — the last one rejects cross-talk bleed from teammates' voices.
  const peak = sorted[Math.floor(sorted.length * 0.995)];
  const threshold = Math.max(floor + opt.ratioDb, opt.minDb, peak - 20);
  const frameSec = frameLen / sampleRate;

  const raw: Array<{ start: number; end: number }> = [];
  let cur: { start: number; end: number } | null = null;
  for (let f = 0; f < nFrames; f++) {
    if (db[f] > threshold) {
      const t = f * frameSec;
      if (cur && t - cur.end <= opt.maxGapMs / 1000) cur.end = t + frameSec;
      else {
        if (cur) raw.push(cur);
        cur = { start: t, end: t + frameSec };
      }
    }
  }
  if (cur) raw.push(cur);
  const dur = samples.length / sampleRate;
  const pad = opt.padMs / 1000;
  return raw
    .filter((s) => (s.end - s.start) * 1000 >= opt.minSpeechMs)
    .map((s) => ({ start: round(Math.max(0, s.start - pad)), end: round(Math.min(dur, s.end + pad)) }));
}

/** tool_1 [extract]: audio_streams_1* → speech_activity_1 */
export function detectSpeechActivity(streams: Array<{ student: string; path: string }>): SpeechSegment[] {
  const out: SpeechSegment[] = [];
  for (const s of streams) {
    const { samples, sampleRate } = readWav(fs.readFileSync(s.path));
    for (const seg of detectSpeech(samples, sampleRate)) out.push({ student: s.student, ...seg });
  }
  return out.sort((a, b) => a.start - b.start);
}

const round = (x: number) => Math.round(x * 100) / 100;
