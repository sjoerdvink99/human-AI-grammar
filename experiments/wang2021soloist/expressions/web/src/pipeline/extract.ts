import type { StereoAudio, Track, Region, PitchFrame, ProgressFn } from '../types';
import { pitchCandidates } from '../dsp/pitch';
import { callModel } from '../model/provider';

export const ANALYSIS_SR = 22050;
export const PITCH_HOP = 0.04;

/** P1 tool_1 extract: video_1 → audio_1 (decode the video's audio track, resampled to 22.05 kHz). */
export async function extractAudio(file: File): Promise<StereoAudio> {
  const bytes = await file.arrayBuffer();
  const probe = new OfflineAudioContext(2, 1, ANALYSIS_SR);
  let decoded: AudioBuffer;
  try {
    decoded = await probe.decodeAudioData(bytes);
  } catch {
    throw new Error('This browser could not decode the audio track of this file. Try an MP4 (AAC) or WebM video.');
  }
  // decodeAudioData on an OfflineAudioContext resamples to its sampleRate
  const left = decoded.getChannelData(0).slice();
  const right = decoded.numberOfChannels > 1 ? decoded.getChannelData(1).slice() : left.slice();
  return { left, right, sampleRate: decoded.sampleRate };
}

/** P1 tool_1 extract: voice_track_1 → regions_1 (sung phrases, by voice energy and silences). */
export function extractRegions(voice: Track): Region[] {
  const { samples, sampleRate: sr } = voice;
  const hop = Math.round(sr * 0.05);
  const db: number[] = [];
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let e = 0;
    for (let j = 0; j < hop; j++) e += samples[i + j] * samples[i + j];
    db.push(10 * Math.log10(e / hop + 1e-12));
  }
  if (db.length === 0) return [];
  const sorted = [...db].sort((a, b) => a - b);
  const p10 = sorted[Math.floor(sorted.length * 0.1)];
  const p95 = sorted[Math.floor(sorted.length * 0.95)];
  const thr = Math.max(p10 + 0.4 * (p95 - p10), p95 - 30);
  const fs = 0.05;
  let segs: [number, number][] = [];
  let s = -1;
  db.forEach((v, i) => {
    if (v >= thr && s < 0) s = i;
    if (v < thr && s >= 0) { segs.push([s, i]); s = -1; }
  });
  if (s >= 0) segs.push([s, db.length]);
  // close short gaps (< 0.4 s)
  const merged: [number, number][] = [];
  for (const seg of segs) {
    const last = merged[merged.length - 1];
    if (last && (seg[0] - last[1]) * fs < 0.4) last[1] = seg[1];
    else merged.push([...seg]);
  }
  segs = merged.filter(([a, b]) => (b - a) * fs >= 0.8);
  // split long phrases (> 12 s) at their quietest point
  const out: [number, number][] = [];
  const split = (a: number, b: number) => {
    if ((b - a) * fs <= 12) { out.push([a, b]); return; }
    const lo = a + Math.round(3 / fs), hi = b - Math.round(3 / fs);
    let m = lo;
    for (let i = lo; i < hi; i++) if (db[i] < db[m]) m = i;
    split(a, m);
    split(m, b);
  };
  segs.forEach(([a, b]) => split(a, b));
  const dur = samples.length / sr;
  return out.map(([a, b], i) => ({
    id: `r${i + 1}-${Math.random().toString(36).slice(2, 7)}`,
    name: `Phrase ${i + 1}`,
    start: Math.max(0, a * fs - 0.1),
    end: Math.min(dur, b * fs + 0.1),
  }));
}

/**
 * model_2 extract: a span of a voice signal → pitch frames.
 * Candidate computation is deterministic; choosing the contour is the model step.
 */
export async function extractPitchSpan(track: Track, start: number, end: number, t0 = start) {
  const sr = track.sampleRate;
  const from = Math.max(0, Math.floor(start * sr));
  const to = Math.min(track.samples.length, Math.ceil(end * sr));
  const frames = pitchCandidates(track.samples, sr, from, to, PITCH_HOP, t0);
  return callModel('extractPitch', { frames });
}

/** P1 model_2 extract over all regions: voice_track_1 + regions_1 → pitch_estimates_1. */
export async function extractPitchEstimates(voice: Track, regions: Region[], onProgress?: ProgressFn): Promise<PitchFrame[]> {
  const results: PitchFrame[][] = new Array(regions.length);
  let done = 0;
  let next = 0;
  const worker = async () => {
    while (next < regions.length) {
      const i = next++;
      const r = regions[i];
      results[i] = (await extractPitchSpan(voice, r.start, r.end)).pitch;
      done++;
      onProgress?.(`Extracting pitch (${done}/${regions.length} phrases)`, done / regions.length);
    }
  };
  onProgress?.(`Extracting pitch (0/${regions.length} phrases)`, 0);
  await Promise.all([worker(), worker(), worker(), worker()]);
  return results.flat().sort((a, b) => a.t - b.t);
}
