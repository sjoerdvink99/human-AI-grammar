/**
 * Process 3 — [tool_2 extract]: color_region_1 -> colors_1* (six-color palette).
 * tool_2 = color palette extraction package: `quantize` (MMCQ, the algorithm used by color-thief).
 */
import quantize from 'quantize';
import type { Region } from '../types';
import { makeCanvas } from '../canvas/images';
import { bbox } from './extract';

export const PALETTE_SIZE = 6;

const hex = (rgb: number[]) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

export function extractPalette(img: HTMLImageElement, region: Region): string[] {
  const b = bbox(region);
  if (b.w < 2 || b.h < 2) throw new Error('Select a larger area');
  const [, ctx] = makeCanvas(b.w, b.h);
  ctx.beginPath();
  region.forEach((p, i) => (i ? ctx.lineTo(p.x - b.x, p.y - b.y) : ctx.moveTo(p.x - b.x, p.y - b.y)));
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(img, -b.x, -b.y);
  const data = ctx.getImageData(0, 0, b.w, b.h).data;
  const pixels: [number, number, number][] = [];
  const step = Math.max(1, Math.floor((b.w * b.h) / 20000));
  for (let i = 0; i < data.length; i += 4 * step) {
    if (data[i + 3] < 200) continue;
    pixels.push([data[i], data[i + 1], data[i + 2]]);
  }
  if (pixels.length === 0) throw new Error('No pixels in selection');
  return toSix(pixels);
}

/** Enforce the representation: exactly six colours. */
export function toSix(pixels: [number, number, number][]): string[] {
  let colors: string[] = [];
  for (const n of [PALETTE_SIZE, PALETTE_SIZE + 1, PALETTE_SIZE + 3]) {
    const cmap = quantize(pixels, n);
    colors = cmap ? [...new Set(cmap.palette().map(hex))] : [];
    if (colors.length >= PALETTE_SIZE) break;
  }
  if (colors.length === 0) colors = [hex(pixels[0])];
  // Uniform areas yield fewer distinct colours: pad with tints/shades of the dominant colour.
  const base = colors[0];
  const rgb = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16));
  const variants = [0.25, -0.25, 0.5, -0.5, 0.75].map((f) =>
    hex(rgb.map((v) => (f > 0 ? v + (255 - v) * f : v * (1 + f)))),
  );
  for (const v of variants) {
    if (colors.length >= PALETTE_SIZE) break;
    if (!colors.includes(v)) colors.push(v);
  }
  while (colors.length < PALETTE_SIZE) colors.push(base);
  return colors.slice(0, PALETTE_SIZE);
}
