import { describe, expect, it } from 'vitest';
import type { Annotation, AudioClip, Frame, Proposal } from '../shared/types';
import {
  boxAt, buildTrainingExamples, calibrate, checkConsistency, expandTracks, filterByThreshold, intervalsToSegments,
  iou, propagateAnnotation, selectNextKeyframe, selectValidIntervals, splitSegment, trainScorer, validateSegment,
} from '../shared/tools';
import { DEFAULT_SCORER } from '../shared/types';

const frames: Frame[] = Array.from({ length: 10 }, (_, i) => ({
  index: i, time: i, url: '', signature: Array(144).fill(i < 6 ? 50 : 200), // shot change at frame 6
}));
const clips: AudioClip[] = frames.map((f) => ({ index: f.index, start: f.time, end: f.time + 1, url: '',
  features: { rms: 0.1, zcr: 0.1, peak: 0.5, speechLikely: f.index !== 3 } }));
const ann = (id: string, trackId: string, i: number, x: number, label = 'person speaking'): Annotation =>
  ({ id, trackId, frameIndex: i, time: i, box: { x, y: 0.1, w: 0.2, h: 0.3 }, label, source: 'manual', createdAt: '' });

describe('process 1 tool steps', () => {
  it('filters proposals by threshold (r10)', () => {
    const ps = [0.2, 0.9, 0.6].map((s, i) => ({ id: String(i), frameIndex: 0, box: { x: 0, y: 0, w: 1, h: 1 }, detectorClass: 'person', score: s })) as Proposal[];
    expect(filterByThreshold(ps, 0.5).map((p) => p.score)).toEqual([0.9, 0.6]);
  });
  it('selects the next keyframe at shot changes or every n frames', () => {
    expect(selectNextKeyframe(frames, [], 0, 100)).toBe(6);
    expect(selectNextKeyframe(frames, [], 0, 3)).toBe(3);
    expect(selectNextKeyframe(frames, [ann('a', 't', 3, 0)], 0, 3)).toBe(6);
  });
});

describe('process 3', () => {
  const anns = [ann('a', 't1', 0, 0.1), ann('b', 't1', 4, 0.3), ann('c', 't2', 2, 0.5, 'animal')];
  it('interpolates between keyframes (r17)', () => {
    const e = expandTracks(anns, frames, 5).filter((x) => x.trackId === 't1');
    expect(e).toHaveLength(5);
    expect(e[2].box.x).toBeCloseTo(0.2);
    expect(e[2].interpolated).toBe(true);
  });
  it('flags label conflicts and gaps (r18) and selects valid intervals (r19)', () => {
    const bad = [...anns, ann('d', 't1', 9, 0.3, 'animal')];
    const r = checkConsistency(bad, 3);
    expect(r.verdict).toBe('conflict');
    const kinds = r.issues.map((i) => i.kind);
    expect(kinds).toContain('label-conflict');
    expect(kinds).toContain('gap');
    const ok = checkConsistency(anns, 5);
    expect(ok.verdict).toBe('ok');
    const iv = selectValidIntervals(anns, ok, 1);
    expect(iv.find((i) => i.trackId === 't1')).toMatchObject({ start: 0, end: 5 });
    const segs = intervalsToSegments(iv, anns, 10);
    expect(segs).toHaveLength(2);
    expect(segs[0].keyframes.length).toBeGreaterThan(0);
  });
});

describe('process 4', () => {
  it('propagates until the shot change', () => {
    const s = propagateAnnotation(ann('a', 't', 1, 0.1), frames, clips, 1, { shotThreshold: 0.1, stopAtSilence: false, maxSeconds: 60 });
    expect([s.start, s.end]).toEqual([0, 6]);
  });
  it('optionally stops at silence', () => {
    const s = propagateAnnotation(ann('a', 't', 1, 0.1), frames, clips, 1, { shotThreshold: 0.1, stopAtSilence: true, maxSeconds: 60 });
    expect([s.start, s.end]).toEqual([0, 3]);
  });
});

describe('processes 5/6 edits', () => {
  const seg = { id: 's', trackId: 't', label: 'animal', start: 0, end: 4, keyframes: [{ time: 0, box: { x: 0, y: 0, w: 0.2, h: 0.2 } }, { time: 4, box: { x: 0.4, y: 0, w: 0.2, h: 0.2 } }], source: 'tracks' as const };
  it('interpolates boxes and splits', () => {
    expect(boxAt(seg, 2)!.x).toBeCloseTo(0.2);
    const [l, r] = splitSegment(seg, 2)!;
    expect([l.end, r.start]).toEqual([2, 2]);
    expect(r.keyframes[0].time).toBe(2);
  });
  it('validates segments', () => {
    expect(validateSegment({ ...seg, end: -1 }, 10, ['animal'])).toBeTruthy();
    expect(validateSegment(seg, 10, ['person'])).toMatch(/schema/);
    expect(validateSegment(seg, 10, ['animal'])).toBeNull();
  });
});

describe('process 7', () => {
  it('trains a calibration that separates accepted from rejected proposals', () => {
    const proposals: Record<number, Proposal[]> = {};
    const anns: Annotation[] = [];
    for (let i = 0; i < 10; i++) {
      proposals[i] = [
        { id: `g${i}`, frameIndex: i, box: { x: 0.1, y: 0.1, w: 0.2, h: 0.3 }, detectorClass: 'person', label: 'person speaking', rawScore: 0.6 },
        { id: `b${i}`, frameIndex: i, box: { x: 0.7, y: 0.6, w: 0.2, h: 0.2 }, detectorClass: 'object', label: 'other object', rawScore: 0.6 },
      ];
      anns.push(ann(`a${i}`, 't', i, 0.1));
    }
    const ex = buildTrainingExamples(proposals, anns);
    expect(ex.filter((e) => e.y)).toHaveLength(10);
    const w = trainScorer(ex);
    expect(calibrate(0.6, 'person speaking', w)).toBeGreaterThan(calibrate(0.6, 'person speaking', DEFAULT_SCORER));
    expect(calibrate(0.6, 'other object', w)).toBeLessThan(0.6);
    expect(iou({ x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 1, h: 1 })).toBe(1);
  });
});
