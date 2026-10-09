import { describe, expect, it } from 'vitest';
import { convexHull, coverageSelect, groupConnected, kmeans1d, maskArea, matchSegmentsToMasks, polygonMask } from './masks';
import { normalizeSvg, sanitizeSvg, extractSvg } from '../../server/svg';

const rect = (x0: number, y0: number, x1: number, y1: number, w = 20, h = 20) =>
  polygonMask([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], w, h);

describe('tool steps', () => {
  it('rasterizes polygons', () => {
    expect(maskArea(rect(0, 0, 10, 10))).toBe(100);
  });
  it('groups connected strokes (stroke_groups)', () => {
    const g = groupConnected([[[0, 0], [1, 0]], [[1.05, 0], [2, 0]], [[10, 10], [11, 10]]], 0.1);
    expect(g.map((x) => x.sort()).sort()).toEqual([[0, 1], [2]]);
  });
  it('matches segments to stroke masks (matched_segments)', () => {
    const masks = [rect(0, 0, 10, 10), rect(10, 10, 20, 20)];
    const segs = [rect(1, 1, 9, 9), rect(12, 12, 18, 18), rect(0, 12, 6, 18)];
    expect(matchSegmentsToMasks(segs, masks)).toEqual([0, 1, -1]);
  });
  it('selects segments covered by region (chosen_segments)', () => {
    const region = rect(0, 0, 10, 20);
    expect(coverageSelect([rect(0, 0, 8, 8), rect(5, 0, 15, 10), rect(12, 0, 20, 10)], region)).toEqual([0, 1]);
  });
  it('clusters depths near→far (image_layers)', () => {
    expect(kmeans1d([0.1, 0.12, 0.5, 0.52, 0.9, 0.95], 3)).toEqual([0, 0, 1, 1, 2, 2]);
  });
  it('convex hull', () => {
    expect(convexHull([[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5]]).length).toBe(4);
  });
  it('validates generated svg', () => {
    const raw = 'Here you go:\n```svg\n<svg viewBox="0 0 10 10" onload="x()"><script>bad()</script><rect width="10" height="10"/></svg>\n```';
    const s = normalizeSvg(sanitizeSvg(extractSvg(raw)), 1024, 768);
    expect(s).not.toMatch(/script|onload/);
    expect(s).toMatch(/width="1024"/);
    expect(s).toMatch(/viewBox="0 0 10 10"/);
  });
});
