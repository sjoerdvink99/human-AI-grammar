import { describe, expect, it } from 'vitest';
import { trainGazeMapping, predictGaze } from '../src/gaze/ridge';
import { detectFixations, extractRois } from '../src/gaze/rois';
import { densityGrid, colormap } from '../src/gaze/heatmap';
import { extractEyeFeatures } from '../src/gaze/features';
import type { CalibrationSample, GazeSample } from '../src/types';

describe('tool_1 train (ridge gaze mapping)', () => {
  it('recovers a linear mapping from features to screen points', () => {
    const samples: CalibrationSample[] = [];
    for (const x of [0.1, 0.5, 0.9]) for (const y of [0.1, 0.5, 0.9]) for (let k = 0; k < 5; k++) {
      const noise = (k - 2) * 0.001;
      samples.push({ features: [0.4 + 0.2 * x + noise, 0.3 - 0.1 * y, 0.7], target: { x, y }, t: k });
    }
    const m = trainGazeMapping(samples, 'webcam');
    expect(m.trainingError).toBeLessThan(0.02);
    const p = predictGaze(m, [0.4 + 0.2 * 0.3, 0.3 - 0.1 * 0.7, 0.7]);
    expect(p.x).toBeCloseTo(0.3, 1);
    expect(p.y).toBeCloseTo(0.7, 1);
  });
  it('rejects too few samples', () => {
    expect(() => trainGazeMapping([], 'mouse')).toThrow();
  });
});

function dwell(x: number, y: number, from: number, ms: number): GazeSample[] {
  const out: GazeSample[] = [];
  for (let t = 0; t < ms; t += 33) out.push({ t: from + t, x: x + ((t % 3) - 1) * 0.004, y });
  return out;
}

describe('tool_2 extract (rois)', () => {
  const samples = [...dwell(0.2, 0.3, 0, 2000), ...dwell(0.8, 0.7, 2000, 600), ...dwell(0.21, 0.31, 2600, 1000)];
  it('detects fixations', () => {
    expect(detectFixations(samples).length).toBeGreaterThanOrEqual(3);
  });
  it('clusters fixations into ranked regions', () => {
    const rois = extractRois(samples);
    expect(rois.length).toBe(2);
    expect(rois[0].id).toBe(1);
    expect(rois[0].centroid.x).toBeCloseTo(0.2, 1);
    expect(rois[0].share).toBeGreaterThan(rois[1].share);
    expect(rois[0].box.x0).toBeLessThan(0.2);
  });
  it('ignores samples outside the photo', () => {
    expect(extractRois([...dwell(1.5, 0.5, 0, 1000)])).toEqual([]);
  });
});

describe('tool_2 translate (heatmap)', () => {
  it('peaks where the gaze dwelt', () => {
    const g = densityGrid(dwell(0.25, 0.25, 0, 1000), 40, 40);
    let best = 0;
    g.forEach((v, i) => (v > g[best] ? (best = i) : 0));
    expect(Math.abs((best % 40) - 10)).toBeLessThanOrEqual(1);
    expect(Math.abs(Math.floor(best / 40) - 10)).toBeLessThanOrEqual(1);
    expect(g[best]).toBeCloseTo(1);
  });
  it('colormap is transparent at zero and red at one', () => {
    expect(colormap(0)[3]).toBe(0);
    expect(colormap(1).slice(0, 3)).toEqual([255, 0, 0]);
  });
});

describe('tool_1 extract (eye features)', () => {
  it('returns null without iris landmarks and a vector otherwise', () => {
    expect(extractEyeFeatures([])).toBeNull();
    const lm = Array.from({ length: 478 }, (_, i) => ({ x: (i % 20) / 20, y: Math.floor(i / 20) / 24 }));
    const f = extractEyeFeatures(lm)!;
    expect(f).toHaveLength(11);
    expect(f.every(Number.isFinite)).toBe(true);
  });
});
