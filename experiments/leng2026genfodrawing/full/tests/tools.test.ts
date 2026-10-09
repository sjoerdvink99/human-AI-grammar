import { describe, expect, it } from 'vitest';
import { embedText, cosine } from '../server/embed.ts';
import { filterDescriptions, filterImages, checkImage } from '../server/filter.ts';
import { validateLayout } from '../server/models.ts';
import { cropMask, emptyMask, fillHoles, growRegion, largestComponent, maskBBox } from '../src/lib/segment.ts';
import { contourToStrokes, extractContour } from '../src/lib/contour.ts';
import { pencilPixels, DEFAULT_PENCIL } from '../src/lib/pencil.ts';
import type { Box, Layout } from '../src/types.ts';

const objBox: Box = { id: 'object', label: 'found object', kind: 'object', x: 0.4, y: 0.3, w: 0.2, h: 0.3 };

describe('model_3 stand-in + tool_1 description filter', () => {
  it('embeds similar texts closer than different ones', () => {
    const a = embedText('A cheerful owl perched on a branch under the moon');
    const b = embedText('A cheerful owl perched on a branch beneath the moon');
    const c = embedText('A racing car speeding along a coastal road at noon');
    expect(cosine(a, b)).toBeGreaterThan(cosine(a, c));
  });
  it('drops near-duplicates and too-short texts', () => {
    const texts = [
      'The bottle cap becomes the round belly of a sleepy owl perched on a mossy branch at night.',
      'The bottle cap becomes the round belly of a sleepy owl perched on a mossy branch at night time.',
      'Too short.',
      'A tiny robot uses the cap as its shiny head while it waters a flower pot on a windowsill.',
    ];
    const { kept, dropped } = filterDescriptions(texts, texts.map(embedText));
    expect(kept).toEqual([0, 3]);
    expect(dropped.map((d) => d.index).sort()).toEqual([1, 2]);
  });
});

describe('tool_1 image filter', () => {
  const layout: Layout = [objBox, { id: 'e1', label: 'head', kind: 'element', x: 0.4, y: 0.1, w: 0.2, h: 0.2 }];
  const good = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="#fff"/><g id="el-e1"><circle cx="400" cy="120" r="50"/><circle cx="380" cy="110" r="5"/><circle cx="420" cy="110" r="5"/><path d="M380 140 Q400 160 420 140"/></g><g id="found-object"><ellipse cx="400" cy="270" rx="80" ry="90"/></g></svg>`;
  it('accepts a valid, layout-following SVG', () => {
    expect(checkImage(good, layout).ok).toBe(true);
  });
  it('rejects unsafe, malformed and layout-ignoring SVGs and duplicates', () => {
    const unsafe = good.replace('<rect', '<script>alert(1)</script><rect');
    const noGroups = good.replace('id="el-e1"', 'id="x"');
    const { kept, dropped } = filterImages([good, unsafe, '<svg>oops', noGroups, good], layout);
    expect(kept).toEqual([good]);
    expect(dropped).toHaveLength(4);
  });
});

describe('layout validation', () => {
  it('keeps object box and gives every element an in-canvas box', () => {
    const l = validateLayout(objBox, ['head', 'tail'], [{ label: 'Head', x: 0.95, y: -0.2, w: 0.2, h: 0.2 }]);
    expect(l[0]).toMatchObject({ kind: 'object', x: 0.4 });
    expect(l).toHaveLength(3);
    for (const b of l) {
      expect(b.x + b.w).toBeLessThanOrEqual(1);
      expect(b.y).toBeGreaterThanOrEqual(0);
    }
  });
});

function disc(W: number, H: number, cx: number, cy: number, r: number): ImageData {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const inside = (x - cx) ** 2 + (y - cy) ** 2 < r * r;
      data[i] = inside ? 200 : 240;
      data[i + 1] = inside ? 40 : 240;
      data[i + 2] = inside ? 40 : 240;
      data[i + 3] = 255;
    }
  return { width: W, height: H, data, colorSpace: 'srgb' } as ImageData;
}

describe('model_1 stand-in segmentation and tool_2 contour', () => {
  it('segments a disc from a click', () => {
    const m = growRegion(disc(60, 60, 30, 30, 15), 30, 30, 40);
    const bb = maskBBox(largestComponent(fillHoles(m)))!;
    expect(bb.w).toBeGreaterThan(26);
    expect(bb.w).toBeLessThan(33);
  });
  it('traces a closed contour and splits a partial selection into strokes', () => {
    const m = growRegion(disc(60, 60, 30, 30, 15), 30, 30, 40);
    const crop = cropMask(m, maskBBox(m)!);
    const c = extractContour(crop, 40);
    expect(c).toHaveLength(40);
    for (const p of c) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(1);
    }
    const region = c.map((_, i) => i < 10 || (i >= 20 && i < 30));
    expect(contourToStrokes(c, region, objBox)).toHaveLength(2);
    expect(contourToStrokes(c, c.map(() => true), objBox)).toHaveLength(1);
    expect(contourToStrokes(c, c.map(() => false), objBox)).toHaveLength(0);
  });
  it('empty mask yields empty contour', () => {
    expect(extractContour(emptyMask(5, 5))).toEqual([]);
  });
});

describe('model_5 stand-in pencil pixels', () => {
  it('turns flat white into near-white and edges into dark lines', () => {
    const W = 10, H = 10;
    const src = new Uint8ClampedArray(W * H * 4).fill(255);
    for (let y = 0; y < H; y++) for (let x = 5; x < W; x++) src.set([0, 0, 0, 255], (y * W + x) * 4);
    const inv = new Uint8ClampedArray(W * H * 4).fill(0);
    const out = pencilPixels(src, inv, W, H, { ...DEFAULT_PENCIL, grain: 0 }, () => 0.5);
    expect(out[(5 * W + 1) * 4]).toBeGreaterThan(240);
    expect(out[(5 * W + 5) * 4]).toBeLessThan(100);
  });
});
