import { describe, it, expect } from 'vitest';
import { pitchCandidates, trackPitch } from '../dsp/pitch';
import { separateCentre } from '../dsp/separate';
import { hzToMidi, midiToHz } from '../dsp/fft';
import { pitchToNotes } from '../pipeline/notes';
import { extractRegions } from '../pipeline/extract';
import { evaluatePerformance, selectTargetNotes } from '../pipeline/evaluate';
import { matchRegions } from '../pipeline/match';
import { assignStages } from '../pipeline/stages';
import type { Note, Region } from '../types';

const SR = 22050;
function melody(notes: [number, number][], gap = 0.0, amp = 0.5) {
  const total = notes.reduce((s, [, d]) => s + d + gap, 0);
  const out = new Float32Array(Math.ceil(total * SR));
  let i = 0;
  let phase = 0;
  for (const [midi, d] of notes) {
    const f = midiToHz(midi);
    for (let k = 0; k < d * SR; k++, i++) {
      phase += (2 * Math.PI * f) / SR;
      out[i] = amp * (Math.sin(phase) + 0.4 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase));
    }
    i += Math.round(gap * SR);
  }
  return out;
}

describe('pitch (model_2 local fallback) + translate', () => {
  it('tracks a sung melody and turns it into notes', () => {
    const x = melody([[60, 0.5], [64, 0.5], [67, 0.5]]);
    const frames = pitchCandidates(x, SR, 0, x.length, 0.04, 0);
    const pitch = trackPitch(frames);
    const voiced = pitch.filter((p) => p.f0 > 0);
    expect(voiced.length).toBeGreaterThan(20);
    const notes = pitchToNotes(pitch, { quantize: true });
    expect(notes.map((n) => n.midi)).toEqual([60, 64, 67]);
    expect(Math.abs(hzToMidi(voiced[3].f0) - 60)).toBeLessThan(0.3);
  });
});

describe('model_1 decompose (local stand-in)', () => {
  it('puts centre-panned sound in the voice and side-panned sound in the instruments', async () => {
    const v = melody([[69, 1]]);
    const g = melody([[50, 1]]);
    const left = new Float32Array(v.length), right = new Float32Array(v.length);
    for (let i = 0; i < v.length; i++) { left[i] = v[i] + g[i]; right[i] = v[i] - 0.1 * g[i]; }
    const { voice, instrument } = await separateCentre({ left, right, sampleRate: SR });
    const corr = (a: Float32Array, b: Float32Array) => {
      let ab = 0, aa = 0, bb = 0;
      for (let i = 2000; i < a.length - 2000; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
      return ab / Math.sqrt(aa * bb);
    };
    expect(corr(voice.samples, v)).toBeGreaterThan(corr(voice.samples, g));
    expect(corr(instrument.samples, g)).toBeGreaterThan(corr(instrument.samples, v));
  });
});

describe('regions extract', () => {
  it('splits phrases at silences', () => {
    const a = melody([[60, 1.5]]), b = melody([[62, 2]]);
    const x = new Float32Array(SR * 6);
    x.set(a, SR * 0.5); x.set(b, SR * 3);
    const r = extractRegions({ samples: x, sampleRate: SR });
    expect(r.length).toBe(2);
    expect(r[0].start).toBeLessThan(0.6);
    expect(r[1].start).toBeGreaterThan(2.5);
  });
});

describe('evaluate, match, assign', () => {
  const ref: Note[] = [{ start: 1, end: 1.5, midi: 60 }, { start: 1.5, end: 2, midi: 62 }, { start: 2, end: 3, midi: 64 }];
  const region: Region = { id: 'a', name: 'A', start: 1, end: 3 };
  it('scores in-tune, octave-down and off-key singing', () => {
    const target = selectTargetNotes(region, ref);
    expect(target[0].start).toBe(0);
    const good = evaluatePerformance(target, target.map((n) => ({ ...n, start: n.start + 0.1, end: n.end + 0.1 })));
    expect(good.score).toBeGreaterThan(90);
    expect(Math.abs(good.offset - 0.1)).toBeLessThan(0.03);
    const octave = evaluatePerformance(target, target.map((n) => ({ ...n, midi: n.midi - 12 })));
    expect(octave.score).toBeGreaterThan(90);
    const sharp = evaluatePerformance(target, target.map((n, i) => ({ ...n, midi: n.midi + (i === 2 ? 1 : 0) })));
    expect(sharp.score).toBeLessThan(60);
    expect(sharp.errors.some((e) => e.kind === 'sharp')).toBe(true);
  });
  it('finds transposed repeats of a phrase', () => {
    const notes: Note[] = [...ref, ...ref.map((n) => ({ ...n, start: n.start + 5, end: n.end + 5, midi: n.midi + 2 })),
      { start: 10, end: 11, midi: 70 }, { start: 11, end: 11.3, midi: 55 }, { start: 11.3, end: 12, midi: 72 }];
    const regions: Region[] = [region, { id: 'b', name: 'B', start: 6, end: 8 }, { id: 'c', name: 'C', start: 10, end: 12 }];
    const m = matchRegions(region, regions, notes);
    expect(m[0].regionId).toBe('b');
    expect(m[0].transpose).toBe(2);
    expect(m.find((x) => x.regionId === 'c')?.similarity ?? 0).toBeLessThan(m[0].similarity);
  });
  it('assigns stages from score_1 and from human score_2', () => {
    const regions: Region[] = [region, { id: 'b', name: 'B', start: 5, end: 6 }];
    const att = { id: 'x', regionId: 'a', at: 1, score: 40, errors: [], performed: [], pitchProvider: 'local' };
    expect(assignStages(regions, [att])).toEqual({ a: 'learning', b: 'new' });
    expect(assignStages(regions, [{ ...att, selfScore: 85 }]).a).toBe('mastered');
  });
});

import { fixOctaveOutliers } from '../pipeline/notes';
describe('octave outlier correction', () => {
  it('moves an isolated octave error back', () => {
    const n: Note[] = [{ start: 0, end: 0.5, midi: 62 }, { start: 0.5, end: 1, midi: 64 }, { start: 1, end: 1.5, midi: 54 }, { start: 1.5, end: 2, midi: 64 }];
    fixOctaveOutliers(n);
    expect(n.map((x) => x.midi)).toEqual([62, 64, 66, 64]);
  });
});
