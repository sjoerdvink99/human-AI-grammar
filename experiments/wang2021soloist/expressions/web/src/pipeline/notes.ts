import type { Note, PitchFrame } from '../types';
import { hzToMidi } from '../dsp/fft';

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

/**
 * tool_1 translate: pitch frames → notes.
 * Consecutive voiced frames are grouped while they stay within 0.7 semitone of the running note
 * median; short blips are dropped. `quantize` rounds to the nearest semitone (reference notes);
 * performed notes keep their mean pitch.
 */
export function pitchToNotes(frames: PitchFrame[], opts: { quantize: boolean; minDur?: number } = { quantize: true }): Note[] {
  const minDur = opts.minDur ?? 0.1;
  const step = frames.length > 1 ? frames[1].t - frames[0].t : 0.04;
  const notes: Note[] = [];
  let cur: { start: number; end: number; m: number[] } | null = null;
  let strikes = 0;
  const flush = () => {
    if (cur && cur.end - cur.start >= minDur) {
      const m = median(cur.m);
      notes.push({ start: cur.start, end: cur.end, midi: opts.quantize ? Math.round(m) : m });
    }
    cur = null;
    strikes = 0;
  };
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const gap = i > 0 && f.t - frames[i - 1].t > step * 2.5;
    if (gap) flush();
    if (f.f0 <= 0) { flush(); continue; }
    const m = hzToMidi(f.f0);
    if (!cur) { cur = { start: f.t - step / 2, end: f.t + step / 2, m: [m] }; continue; }
    const c: { start: number; end: number; m: number[] } = cur;
    if (Math.abs(m - median(c.m)) > 0.7) {
      strikes++;
      if (strikes >= 2) {
        // the previous frame started the new note
        const prev = hzToMidi(frames[i - 1].f0 || f.f0);
        c.end = frames[i - 1].t - step / 2;
        flush();
        cur = { start: frames[i - 1].t - step / 2, end: f.t + step / 2, m: [prev, m] };
      }
      continue;
    }
    strikes = 0;
    c.m.push(m);
    c.end = f.t + step / 2;
  }
  flush();
  fixOctaveOutliers(notes);
  // merge adjacent quantised notes of the same pitch
  if (!opts.quantize) return notes;
  const merged: Note[] = [];
  for (const n of notes) {
    const last = merged[merged.length - 1];
    if (last && last.midi === n.midi && n.start - last.end < 0.06) last.end = n.end;
    else merged.push({ ...n });
  }
  return merged;
}

/** A note ≥ 9 semitones away from both neighbours, which lands within 5 of them after an octave shift, is an octave error. */
export function fixOctaveOutliers(notes: Note[]): void {
  for (let i = 0; i < notes.length; i++) {
    const cur = notes[i];
    const nb = [notes[i - 1], notes[i + 1]].filter(
      (n): n is Note => !!n && Math.max(n.start - cur.end, cur.start - n.end) < 1.5,
    );
    if (nb.length === 0) continue;
    const far = (m: number) => nb.every((n) => Math.abs(n.midi - m) >= 9);
    const near = (m: number) => nb.every((n) => Math.abs(n.midi - m) <= 5);
    if (!far(notes[i].midi)) continue;
    for (const shift of [12, -12]) {
      if (near(notes[i].midi + shift)) { notes[i] = { ...notes[i], midi: notes[i].midi + shift }; break; }
    }
  }
}
