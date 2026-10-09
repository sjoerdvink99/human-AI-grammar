// tool_1 modify (process 1): r5 raw audio -> r6 processed sound.
// Deterministic: trim leading/trailing silence, cap length, fade in/out, peak-normalise to -1 dBFS.
export interface ProcessOptions {
  maxSec: number;
  fadeSec: number;
  targetPeakDb: number;
}
export const DEFAULT_PROCESS: ProcessOptions = { maxSec: 20, fadeSec: 0.3, targetPeakDb: -1 };

export function processAudio(input: Float32Array, sampleRate: number, opts: ProcessOptions = DEFAULT_PROCESS) {
  const thr = 0.002;
  let a = 0;
  while (a < input.length && Math.abs(input[a]) < thr) a++;
  let b = input.length - 1;
  while (b > a && Math.abs(input[b]) < thr) b--;
  let s = input.slice(a, Math.min(b + 1, a + Math.floor(opts.maxSec * sampleRate)));
  if (s.length === 0) s = new Float32Array(sampleRate);

  // gentle one-pole low-pass to tame aliasing of square/saw voices
  const out = new Float32Array(s.length);
  let prev = 0;
  for (let i = 0; i < s.length; i++) {
    prev = prev + 0.6 * (s[i] - prev);
    out[i] = prev;
  }
  const fade = Math.min(Math.floor(opts.fadeSec * sampleRate), Math.floor(out.length / 4));
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    out[i] *= g;
    out[out.length - 1 - i] *= g;
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const target = Math.pow(10, opts.targetPeakDb / 20);
  const gain = peak > 0 ? target / peak : 1;
  for (let i = 0; i < out.length; i++) out[i] *= gain;
  return { samples: out, durationSec: out.length / sampleRate, peakDb: opts.targetPeakDb };
}
