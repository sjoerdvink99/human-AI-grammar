// P3 — [tool_1 extract]: audio_streams_1* -> speech_activity_1 (tabular)
// Energy-based voice activity detection per lapel-mic stream.
import { readWav } from './wav.js';

export const VAD_DEFAULTS = {
  frameMs: 30,
  /** threshold = noiseFloor * ratio (in linear RMS), with an absolute minimum */
  ratio: 4,
  minRms: 0.01,
  /** gaps shorter than this are bridged */
  hangoverMs: 400,
  /** segments shorter than this are dropped */
  minSpeechMs: 250,
};

/** Segment one stream. Returns [{start,end}] in seconds. */
export function detectSpeech(samples, sampleRate, opts = {}) {
  const o = { ...VAD_DEFAULTS, ...opts };
  const frameLen = Math.max(1, Math.round((sampleRate * o.frameMs) / 1000));
  const nFrames = Math.floor(samples.length / frameLen);
  const rms = new Float32Array(nFrames);
  for (let f = 0; f < nFrames; f++) {
    let s = 0;
    for (let i = f * frameLen; i < (f + 1) * frameLen; i++) s += samples[i] * samples[i];
    rms[f] = Math.sqrt(s / frameLen);
  }
  if (nFrames === 0) return [];
  // noise floor = 10th percentile of frame energy
  const sorted = Array.from(rms).sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)];
  const thr = Math.max(o.minRms, floor * o.ratio);
  const frameSec = frameLen / sampleRate;
  const hang = Math.round(o.hangoverMs / 1000 / frameSec);
  const segs = [];
  let start = -1, lastActive = -1;
  for (let f = 0; f < nFrames; f++) {
    if (rms[f] >= thr) {
      if (start < 0) start = f;
      lastActive = f;
    } else if (start >= 0 && f - lastActive > hang) {
      segs.push([start, lastActive + 1]);
      start = -1;
    }
  }
  if (start >= 0) segs.push([start, lastActive + 1]);
  return segs
    .map(([a, b]) => ({ start: +(a * frameSec).toFixed(2), end: +(b * frameSec).toFixed(2) }))
    .filter((s) => (s.end - s.start) * 1000 >= o.minSpeechMs);
}

/**
 * @param {{nurse:string, buffer:Buffer}[]} audioStreams
 * @returns {{nurse:string,start:number,end:number}[]} speech_activity table, sorted by start
 */
export function extractSpeechActivity(audioStreams, opts) {
  const rows = [];
  for (const { nurse, buffer } of audioStreams) {
    const { samples, sampleRate } = readWav(buffer);
    for (const s of detectSpeech(samples, sampleRate, opts)) rows.push({ nurse, ...s });
  }
  return rows.sort((a, b) => a.start - b.start || a.nurse.localeCompare(b.nurse));
}
