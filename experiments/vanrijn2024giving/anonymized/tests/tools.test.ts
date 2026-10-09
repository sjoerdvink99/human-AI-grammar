import { describe, expect, it } from 'vitest';
import { aggregateRatings, applyReviews, composeSelections, consolidateLabels } from '../server/tools/tool2.ts';
import { extractProfile, matchByProfile, matchByRecord } from '../server/tools/tool3.ts';
import { processAudio } from '../server/tools/tool1_modify.ts';
import { validateScore } from '../server/processes/p1_sonify.ts';
import { renderScore } from '../server/audio/synth.ts';
import { decodeWav, encodeWav } from '../server/audio/wav.ts';
import { featuresFromPixels } from '../src/tools/tool1_translate.ts';
import type { Item, RatingSession } from '../shared/types.ts';

const item = (id: string, kw: string[], year: number): Item => ({
  id, image: '', caption: '', soundIds: [],
  record: { title: id, creator: 'x', year, medium: 'oil', style: 'abstract', keywords: kw },
});

describe('tool_2', () => {
  it('compose attaches kept and removes discarded sounds', () => {
    const items = [{ ...item('a', [], 1950), soundIds: ['s0'] }];
    const out = composeSelections(items, [
      { itemId: 'a', soundId: 's1', decision: 'keep' },
      { itemId: 'a', soundId: 's0', decision: 'discard' },
    ]);
    expect(out[0].soundIds).toEqual(['s1']);
  });
  it('applies reviews and consolidates labels', () => {
    const draft = applyReviews([{ targetId: 'a', labels: ['Sunny', 'warm', 'junk'] }], [
      { label: 'sunny', action: 'rename', renameTo: 'bright', note: '' },
      { label: 'junk', action: 'drop', renameTo: '', note: '' },
    ]);
    expect(draft[0].labels).toEqual(['bright', 'warm']);
    expect(consolidateLabels([{ targetId: 'a', labels: [' Warm ', 'warm', 'Bright'] }])[0].labels).toEqual(['bright', 'warm']);
  });
  it('aggregates ratings', () => {
    const s: RatingSession[] = [
      { id: '1', modality: 'image', rater: 'a', createdAt: '', rows: [{ targetId: 'a', descriptor: 'warm', value: 2 }] },
      { id: '2', modality: 'image', rater: 'b', createdAt: '', rows: [{ targetId: 'a', descriptor: 'warm', value: 4 }] },
    ];
    const t = aggregateRatings(s, 'image', ['warm']);
    expect(t.rows[0]).toMatchObject({ mean: 3, sd: 1, n: 2 });
  });
});

describe('tool_3', () => {
  const items = [item('a', ['sea', 'night'], 1950), item('b', ['sea', 'night'], 1955), item('c', ['fire'], 2000)];
  it('matches by record', () => {
    const r = matchByRecord('a', items);
    expect(r[0].itemId).toBe('b');
    expect(r[0].score).toBeGreaterThan(r[1].score);
  });
  it('extracts profile and matches by target', () => {
    const table = { modality: 'image' as const, composedAt: '', sessions: 1, rows: [
      { targetId: 'a', descriptor: 'warm', mean: 2, sd: 0, n: 1 },
      { targetId: 'b', descriptor: 'warm', mean: 4, sd: 0, n: 1 },
      { targetId: 'c', descriptor: 'warm', mean: 7, sd: 0, n: 1 },
    ] };
    const p = extractProfile(table);
    expect(p.descriptors[0]).toMatchObject({ min: 2, max: 7 });
    expect(matchByProfile({ warm: 6.5 }, p, table, items)[0].itemId).toBe('c');
  });
});

describe('tool_1 and audio', () => {
  it('measures pixels in 0..1', () => {
    const px = new Uint8ClampedArray(4 * 4 * 4).map((_, i) => (i % 4 === 0 ? 255 : i % 4 === 3 ? 255 : 0));
    const f = featuresFromPixels('x', px, 4, 4);
    expect(f.warmth).toBe(1);
    expect(f.saturation).toBe(1);
  });
  it('validates a score, renders and processes audio', () => {
    expect(() => validateScore({ notes: [] })).toThrow();
    const s = validateScore({ tempo: 120, durationSec: 4, lead: 'pad', notes: Array.from({ length: 8 }, (_, i) => ({ pitch: 60 + i, start: i, dur: 1, vel: 0.8 })) });
    const raw = renderScore(s);
    const { samples, sampleRate } = decodeWav(encodeWav(raw));
    const p = processAudio(samples, sampleRate);
    const peak = Math.max(...Array.from(p.samples, Math.abs));
    expect(peak).toBeGreaterThan(0.85);
    expect(peak).toBeLessThan(0.9);
    expect(p.durationSec).toBeGreaterThan(3);
  });
});
