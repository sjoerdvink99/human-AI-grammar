import { describe, expect, it } from 'vitest';
import type { AudioClip, Box, FrameAnnotation, FrameRef } from '../shared/types';
import {
  GRAY_H, GRAY_W, analyseIntervals, checkConsistency, composeFrameAnnotations, interpolate, iou, predictNextFrame,
  suggestNextKeyframe, trackBox,
} from '../shared/tools/propagate';
import { audioFeatures, fft, pitch } from '../shared/tools/audio';
import { selectSoundingBoxes } from '../shared/tools/select';
import { matchVocabulary, toBox } from '../server/model/validate';
import { adapt } from '../server/model/grounding';

/** Synthetic frames: a bright 8x8 square moving right by `speed` px per frame on a dark background. */
function makeFrames(n: number, speed: number, jumpAt?: number): FrameRef[] {
  return Array.from({ length: n }, (_, i) => {
    const gray = new Array(GRAY_W * GRAY_H).fill(20);
    const x0 = jumpAt !== undefined && i >= jumpAt ? 50 : 4 + i * speed;
    for (let y = 10; y < 18; y++) for (let x = x0; x < x0 + 8; x++) if (x < GRAY_W) gray[y * GRAY_W + x] = 230;
    return { index: i, time: i / 4, url: '', gray };
  });
}
const quietClip = (i: number): AudioClip => ({
  index: i, start: 0, end: 1, spectrogramUrl: '',
  features: { rms: 0.2, zcr: 0.1, centroidHz: 900, bands: { low: 0.3, mid: 0.6, high: 0.1 }, pitchHz: null, onset: 0 },
});
const boxAt = (px: number): Box => ({ x: px / GRAY_W, y: 10 / GRAY_H, w: 8 / GRAY_W, h: 8 / GRAY_H });
const kf = (i: number, box: Box | null, sound = 'dog barking'): FrameAnnotation => ({ frameIndex: i, sound, box, objectType: 'dog', source: 'keyframe', confirmed: true });

describe('geometry', () => {
  it('iou', () => {
    expect(iou({ x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 1, h: 1 })).toBe(1);
    expect(iou({ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 })).toBe(0);
    expect(iou(null, null)).toBe(1);
  });
  it('trackBox follows a moving square', () => {
    const f = makeFrames(2, 3);
    const tracked = trackBox(f[0].gray, f[1].gray, boxAt(4));
    expect(iou(tracked, boxAt(7))).toBeGreaterThan(0.9);
  });
});

describe('process 3: propagation and keyframe recommendation', () => {
  const frames = makeFrames(12, 2);
  const clips = frames.map((f) => quietClip(f.index));

  it('suggests the video ends first', () => {
    expect(suggestNextKeyframe(frames, clips, [], [])).toBe(0);
    expect(suggestNextKeyframe(frames, clips, [kf(0, boxAt(4))], [])).toBe(11);
  });
  it('consistent interval is interpolated and needs no new keyframe', () => {
    const ks = [kf(0, boxAt(4)), kf(11, boxAt(26))];
    const iv = analyseIntervals(frames, ks);
    expect(iv[0].consistency).toBe('consistent');
    expect(suggestNextKeyframe(frames, clips, ks, iv)).toBeNull();
    const fa = composeFrameAnnotations(ks, [], iv);
    expect(fa).toHaveLength(12);
    expect(fa[5].source).toBe('interpolated');
  });
  it('sound change makes the interval inconsistent and bisects it', () => {
    const ks = [kf(0, boxAt(4)), kf(11, boxAt(26), 'car horn')];
    const iv = analyseIntervals(frames, ks);
    expect(iv[0].consistency).toBe('inconsistent');
    expect(suggestNextKeyframe(frames, clips, ks, iv)).toBe(5);
    expect(composeFrameAnnotations(ks, [], iv)).toHaveLength(2);
  });
  it('a visual jump is chosen as next keyframe over bisection', () => {
    const jf = makeFrames(12, 0, 8);
    const ks = [kf(0, boxAt(4)), kf(11, boxAt(50), 'car horn')];
    const iv = analyseIntervals(jf, ks);
    expect(suggestNextKeyframe(jf, clips, ks, iv)).toBe(8);
  });
  it('review edits win over keyframes and interpolation', () => {
    const ks = [kf(0, boxAt(4)), kf(11, boxAt(26))];
    const edit: FrameAnnotation = { ...kf(3, boxAt(10), 'speech'), source: 'edited' };
    const fa = composeFrameAnnotations(ks, [edit], analyseIntervals(frames, ks));
    expect(fa.find((a) => a.frameIndex === 3)?.sound).toBe('speech');
  });
  it('checkConsistency', () => {
    expect(checkConsistency(kf(1, boxAt(4)), kf(1, boxAt(5)))).toBe('consistent');
    expect(checkConsistency(kf(1, boxAt(4)), kf(1, boxAt(30)))).toBe('inconsistent');
  });
  it('interpolate is linear', () => {
    const r = interpolate(kf(0, boxAt(0)), kf(4, boxAt(40)));
    expect(r).toHaveLength(3);
    expect(r[1].box!.x).toBeCloseTo(20 / GRAY_W);
  });
});

describe('process 4: next frame', () => {
  it('tracks and warns on silence', () => {
    const frames = makeFrames(3, 2);
    const clips = frames.map((f) => quietClip(f.index));
    clips[1].features.rms = 0;
    const r = predictNextFrame(kf(0, boxAt(4)), frames, clips)!;
    expect(r.annotation.frameIndex).toBe(1);
    expect(iou(r.annotation.box, boxAt(6))).toBeGreaterThan(0.6);
    expect(r.warning).toMatch(/silent/);
    expect(predictNextFrame(kf(2, boxAt(4)), frames, clips)).toBeNull();
  });
});

describe('audio features', () => {
  it('fft of a pure tone peaks at its bin', () => {
    const n = 64;
    const re = new Float64Array(n).map((_, i) => Math.cos((2 * Math.PI * 5 * i) / n));
    const im = new Float64Array(n);
    fft(re, im);
    const mags = Array.from(re, (r, k) => Math.hypot(r, im[k]));
    expect(mags.indexOf(Math.max(...mags.slice(0, 32)))).toBe(5);
  });
  it('pitch and bands of a 440 Hz tone', () => {
    const sr = 16000;
    const s = new Float32Array(sr).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / sr));
    expect(pitch(s, sr)).toBeGreaterThan(430);
    const f = audioFeatures(s, sr, 0, 0.3);
    expect(f.bands.low).toBeGreaterThan(0.9);
    expect(f.onset).toBeGreaterThan(0.5);
  });
});

describe('model output validation', () => {
  it('toBox accepts arrays, percentages and rejects junk', () => {
    expect(toBox([0.1, 0.1, 0.2, 0.2])).toEqual({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 });
    expect(toBox({ x: 10, y: 10, w: 20, h: 20 })!.w).toBeCloseTo(0.2);
    expect(toBox('nope')).toBeNull();
    expect(toBox([0.9, 0.9, 0.5, 0.5])!.w).toBeCloseTo(0.1);
  });
  it('vocabulary is enforced', () => {
    const v = ['dog barking', 'car horn'];
    expect(matchVocabulary('Dog Barking', v)).toBe('dog barking');
    expect(matchVocabulary('barking', v)).toBe('dog barking');
    expect(matchVocabulary('explosion', v)).toBeNull();
  });
  it('tool select keeps sounding boxes above threshold', () => {
    const d = [
      { id: 'a', box: boxAt(1), objectType: 'dog', confidence: 1 },
      { id: 'b', box: boxAt(2), objectType: 'chair', confidence: 1 },
    ];
    const r = selectSoundingBoxes(d, [{ detectionId: 'a', score: 0.9, likelySound: 'dog barking' }, { detectionId: 'b', score: 0.1, likelySound: null }]);
    expect(r.map((x) => x.id)).toEqual(['a']);
  });
  it('grounding adaptation raises scores for learned pairs', () => {
    const d = { id: 'a', box: boxAt(1), objectType: 'dog', confidence: 1 };
    const params = { version: 1, trainedOn: 1, pairWeights: { dog: { 'dog barking': 1 } }, soundRegions: {}, notes: '' };
    expect(adapt(0.3, d, [{ sound: 'dog barking', probability: 0.9 }], params)).toBeGreaterThan(0.3);
    expect(adapt(0.3, d, [], null)).toBe(0.3);
  });
});

describe('pitch on low-passed engine-like signal', () => {
  it('finds ~70 Hz, not the search bound', () => {
    const sr = 16000;
    const s = new Float32Array(sr).map((_, i) => Math.sin((2 * Math.PI * 70 * i) / sr) + 0.3 * Math.sin((2 * Math.PI * 140 * i) / sr));
    const p = pitch(s, sr)!;
    expect(p).toBeGreaterThan(60);
    expect(p).toBeLessThan(80);
  });
});
