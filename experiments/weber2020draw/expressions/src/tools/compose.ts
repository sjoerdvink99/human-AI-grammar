import type { Mask, PaintLayer, PaintedImage, Restoration } from '../state/types';

/** Loss weights for training: 1 where the target pixel is trusted. */
export function weightsOutsideMask(mask: Mask): Float32Array {
  const w = new Float32Array(mask.data.length);
  for (let i = 0; i < w.length; i++) w[i] = mask.data[i] ? 0 : 1;
  return w;
}

/**
 * [tool compose] — process 2.
 * Alpha-composites the paint layer over the restoration. Painted pixels become
 * trusted training targets (weight = paint alpha), as do pixels outside the mask.
 */
export function composePaintedImage(
  restoration: Restoration,
  paint: PaintLayer,
  mask: Mask,
): PaintedImage {
  const { width, height } = restoration;
  const out = new Uint8ClampedArray(restoration.data);
  const weights = weightsOutsideMask(mask);
  for (let p = 0; p < width * height; p++) {
    const a = paint.data[p * 4 + 3] / 255;
    if (a <= 0) continue;
    for (let c = 0; c < 3; c++) {
      const i = p * 4 + c;
      out[i] = Math.round(paint.data[i] * a + restoration.data[i] * (1 - a));
    }
    weights[p] = Math.max(weights[p], a);
  }
  return { image: makeImageData(out, width, height), weights };
}

export function paintPixelCount(paint: PaintLayer): number {
  let n = 0;
  for (let i = 3; i < paint.data.length; i += 4) if (paint.data[i] > 0) n++;
  return n;
}

/** ImageData constructor that also works in non-DOM test environments. */
export function makeImageData(data: Uint8ClampedArray, width: number, height: number): ImageData {
  if (typeof ImageData !== 'undefined') return new ImageData(new Uint8ClampedArray(data), width, height);
  return { data: new Uint8ClampedArray(data), width, height, colorSpace: 'srgb' } as ImageData;
}

export function blankImage(width: number, height: number): ImageData {
  return makeImageData(new Uint8ClampedArray(width * height * 4), width, height);
}
