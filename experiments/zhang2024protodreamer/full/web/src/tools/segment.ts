// tool_3 (part 1): HSV color segmentation and morphological dilation. Pure functions on RGBA arrays.
import { PART_COLORS, type PartColor } from '../design/colors';

export interface Mask {
  width: number;
  height: number;
  bits: Uint8Array; // 1 = inside
  area: number;
  bbox: { x: number; y: number; w: number; h: number };
}

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6);
    else if (max === gn) h = 60 * ((bn - rn) / d + 2);
    else h = 60 * ((rn - gn) / d + 4);
  }
  if (h < 0) h += 360;
  return [h, max === 0 ? 0 : d / max, max];
}

export function inHueRange(h: number, [lo, hi]: [number, number]): boolean {
  return lo <= hi ? h >= lo && h < hi : h >= lo || h < hi;
}

export const MIN_SATURATION = 0.35;
export const MIN_VALUE = 0.25;

export function segmentColor(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, color: PartColor): Mask {
  const range = PART_COLORS[color].hue;
  const bits = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const [h, s, v] = rgbToHsv(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    if (rgba[i * 4 + 3] > 0 && s >= MIN_SATURATION && v >= MIN_VALUE && inHueRange(h, range)) bits[i] = 1;
  }
  return finalize(bits, width, height);
}

/** Morphological dilation with a square structuring element (separable: rows then columns). */
export function dilate(mask: Mask, radius: number): Mask {
  const { width, height } = mask;
  if (radius <= 0) return mask;
  const tmp = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    let last = -Infinity;
    // forward pass marks pixels within radius after a set pixel, backward pass before.
    for (let x = 0; x < width; x++) {
      if (mask.bits[y * width + x]) last = x;
      if (x - last <= radius) tmp[y * width + x] = 1;
    }
    last = Infinity;
    for (let x = width - 1; x >= 0; x--) {
      if (mask.bits[y * width + x]) last = x;
      if (last - x <= radius) tmp[y * width + x] = 1;
    }
  }
  const out = new Uint8Array(width * height);
  for (let x = 0; x < width; x++) {
    let last = -Infinity;
    for (let y = 0; y < height; y++) {
      if (tmp[y * width + x]) last = y;
      if (y - last <= radius) out[y * width + x] = 1;
    }
    last = Infinity;
    for (let y = height - 1; y >= 0; y--) {
      if (tmp[y * width + x]) last = y;
      if (last - y <= radius) out[y * width + x] = 1;
    }
  }
  return finalize(out, width, height);
}

export function finalize(bits: Uint8Array, width: number, height: number): Mask {
  let area = 0, x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (bits[y * width + x]) {
        area++;
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
  const bbox = area ? { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } : { x: 0, y: 0, w: 0, h: 0 };
  return { width, height, bits, area, bbox };
}

/** Minimum share of the image a colored part must cover to count as present. */
export const MIN_AREA_FRACTION = 0.002;

export function dilationRadius(width: number, height: number): number {
  return Math.max(2, Math.round(Math.max(width, height) * 0.015));
}
