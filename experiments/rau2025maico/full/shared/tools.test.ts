import { describe, expect, it } from 'vitest';
import type { MonoSample, Note } from './types.ts';
import { applyConstraints } from './constraints.ts';
import { melodyMetrics } from './metrics.ts';
import { melodyDistance, similarityMatrix } from './similarity.ts';
import { mdsLayout } from './layout.ts';
import { clusterSamples, summarizeClusters } from './cluster.ts';
import { composePolyphonic, polyMetrics, sharedVoiceLinks } from './polyphony.ts';
import { melodyFromMidi, midiFromVoices } from './midi.ts';
import { validateSamples } from '../server/generate.ts';
import { extractJson } from '../server/llm.ts';

const n = (pitch: number, start: number, duration = 2): Note => ({ pitch, start, duration });
const mel = (base: number, id: string, model: MonoSample['model'] = 'variation'): MonoSample => ({
  id,
  session: 1,
  model,
  temperature: 1,
  notes: [n(base, 0), n(base + 2, 2), n(base + 4, 4), n(base + 5, 6), n(base + 7, 8, 8)],
  length: 16,
  version: 2,
  movedNotes: 0,
});

describe('tool modify (constraints)', () => {
  it('moves out-of-range and out-of-scale notes to the nearest allowed pitch', () => {
    const r = applyConstraints([n(61, 0), n(90, 2), n(40, 4), n(64, 6)], { minPitch: 48, maxPitch: 72, allowedPitchClasses: [0, 2, 4, 5, 7, 9, 11] });
    expect(r.notes.map((x) => x.pitch)).toEqual([60, 72, 48, 64]);
    expect(r.moved).toBe(3);
  });
});

describe('tool extract / match / translate', () => {
  it('computes metrics', () => {
    const m = melodyMetrics(mel(60, 'a').notes, 16);
    expect(m.noteCount).toBe(5);
    expect(m.density).toBeCloseTo(5 / 4);
    expect(m.pitchRange).toBe(7);
    expect(m.scaleFit).toBeCloseTo(1);
  });
  it('distance is 0 for identical and larger for different melodies', () => {
    const a = mel(60, 'a');
    expect(melodyDistance(a, a)).toBe(0);
    expect(melodyDistance(a, mel(61, 'b'))).toBeLessThan(melodyDistance(a, mel(70, 'c')));
  });
  it('MDS keeps near things near', () => {
    const items = [mel(60, 'a'), mel(60.5 as number, 'a2'), mel(72, 'b'), mel(73, 'b2')].map((s, i) => ({ ...s, notes: i === 1 ? mel(60, 'x').notes.map((x) => ({ ...x, duration: 1 })) : s.notes }));
    const d = similarityMatrix(items, melodyDistance);
    const xy = mdsLayout(d);
    const dd = (i: number, j: number) => Math.hypot(xy[i].x - xy[j].x, xy[i].y - xy[j].y);
    expect(dd(2, 3)).toBeLessThan(dd(0, 2));
  });
});

describe('tool assign (clustering)', () => {
  it('separates two obvious groups', () => {
    const s = [mel(60, 'a'), mel(61, 'b'), mel(84, 'c'), mel(85, 'd')];
    const labels = clusterSamples(similarityMatrix(s, melodyDistance), { linkage: 'average', k: 2 });
    expect(labels[0]).toBe(labels[1]);
    expect(labels[2]).toBe(labels[3]);
    expect(labels[0]).not.toBe(labels[2]);
    const sum = summarizeClusters(s, new Map(s.map((x, i) => [x.id, labels[i]])), new Map(s.map((x) => [x.id, melodyMetrics(x.notes, 16)])), [0, 1]);
    expect(sum[0].size + sum[1].size).toBe(4);
  });
});

describe('tool compose (polyphony)', () => {
  it('stacks only melodies with non-overlapping ranges', () => {
    const s = [mel(48, 'low'), mel(60, 'mid'), mel(62, 'mid2'), mel(72, 'high')];
    const ps = composePolyphonic(s, { voiceCounts: [2, 3], maxSnippets: 100, separateRegisters: true });
    for (const p of ps) {
      for (let i = 1; i < p.voices.length; i++) {
        expect(Math.max(...p.voices[i - 1].map((x) => x.pitch))).toBeLessThan(Math.min(...p.voices[i].map((x) => x.pitch)));
      }
    }
    expect(ps.some((p) => p.voices.length === 3)).toBe(true);
    expect(ps.find((p) => p.voiceIds.includes('mid') && p.voiceIds.includes('mid2'))).toBeUndefined();
    const m = polyMetrics(ps[0]);
    expect(m.voices).toBeGreaterThanOrEqual(2);
    expect(sharedVoiceLinks(ps).length).toBeGreaterThan(0);
  });
});

describe('tool compose (default rule)', () => {
  it('rejects melodies that sound the same pitch at the same time', () => {
    const a = mel(60, 'a');
    const b = { ...mel(60, 'b'), notes: mel(60, 'b').notes.map((x) => ({ ...x, pitch: x.pitch + 3 })) };
    const ps = composePolyphonic([a, mel(60, 'a2'), b], { voiceCounts: [2], maxSnippets: 10, separateRegisters: false });
    expect(ps.map((p) => p.voiceIds.sort().join('+')).sort()).toEqual(['a+b', 'a2+b']);
  });
});

describe('MIDI round trip and model output validation', () => {
  it('writes and reads MIDI', () => {
    const notes = mel(60, 'a').notes;
    const back = melodyFromMidi(midiFromVoices([notes], 'x'), 'x');
    expect(back.notes).toEqual(notes);
    expect(back.length).toBe(16);
  });
  it('validates and repairs model output', () => {
    const raw = extractJson('Here:\n```json\n{"samples": [[[60,0,4],[62,2,2],[64,4,2],[65,30,9]], [[1,2]], [[60,0,2],[61,2,2],[62,4,2]]]}\n```');
    const { melodies, dropped } = validateSamples(raw, 32);
    expect(melodies.length).toBe(2);
    expect(dropped).toBe(1);
    expect(melodies[0][0].duration).toBe(2); // overlap cut
    expect(melodies[0][3]).toEqual({ pitch: 65, start: 30, duration: 2 }); // clipped to length
  });
});
