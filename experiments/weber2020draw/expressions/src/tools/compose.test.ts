import { describe, expect, it } from 'vitest';
import { composePaintedImage, makeImageData, paintPixelCount, weightsOutsideMask } from './compose';
import { exportFileName } from './export';
import { emptyMask, maskCoverage } from '../state/types';

const solid = (w: number, h: number, rgba: number[]) => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set(rgba, i * 4);
  return makeImageData(d, w, h);
};

describe('tool compose (process 2)', () => {
  it('composites paint over the restoration and trusts painted pixels', () => {
    const restoration = solid(2, 2, [0, 0, 0, 255]);
    const paint = solid(2, 2, [0, 0, 0, 0]);
    paint.data.set([255, 0, 0, 255], 0); // pixel 0 painted red
    const mask = emptyMask(2, 2);
    mask.data[0] = 1;
    mask.data[1] = 1;
    const out = composePaintedImage(restoration, paint, mask);
    expect(Array.from(out.image.data.slice(0, 4))).toEqual([255, 0, 0, 255]);
    expect(Array.from(out.weights)).toEqual([1, 0, 1, 1]);
    expect(paintPixelCount(paint)).toBe(1);
  });
});

describe('loss weights', () => {
  it('are zero inside the mask', () => {
    const m = emptyMask(3, 1);
    m.data[1] = 1;
    expect(Array.from(weightsOutsideMask(m))).toEqual([1, 0, 1]);
    expect(maskCoverage(m)).toBeCloseTo(1 / 3);
  });
});

describe('tool execute (process 4)', () => {
  it('names files by export choice', () => {
    expect(exportFileName('photo', 'png-full')).toBe('photo-restored.png');
    expect(exportFileName('photo', 'jpeg-full')).toBe('photo-restored.jpg');
    expect(exportFileName('', 'png-working')).toBe('image-restored-working.png');
  });
});
