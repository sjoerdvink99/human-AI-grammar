import { describe, expect, it } from 'vitest';
import { cosineDistance, farthestPointSelect, tool1SelectDiverse, tool1SelectImages } from '../src/tools/tool1';
import { contourRuns, fitObjectBox, selectContourRegion, simplify, traceContour } from '../src/tools/tool2';

describe('tool_1 select', () => {
  it('picks the most different items first', () => {
    const v = [[1, 0], [0.99, 0.01], [0, 1], [0.7, 0.7]];
    expect(farthestPointSelect(v, 2)).toEqual([0, 2]);
    expect(tool1SelectDiverse(['a', 'b', 'c', 'd'], v, 3)).toEqual(['a', 'c', 'd']);
  });
  it('handles zero vectors and k > n', () => {
    expect(cosineDistance([0, 0], [1, 0])).toBe(1);
    expect(farthestPointSelect([[1, 0]], 5)).toEqual([0]);
  });
  it('drops blank or failed image renders', () => {
    const blank = new Array(16).fill(1);
    const a = blank.map((_, i) => (i < 8 ? 0 : 1));
    const b = blank.map((_, i) => (i % 2 ? 0 : 1));
    expect(tool1SelectImages(['blank', 'a', 'fail', 'b'], [blank, a, null, b], 3)).toEqual(['a', 'b']);
  });
});

describe('tool_2', () => {
  const w = 10, h = 8;
  const mask = new Uint8Array(w * h);
  for (let y = 2; y < 6; y++) for (let x = 3; x < 8; x++) mask[y * w + x] = 1;
  it('traces a closed contour around a rectangle', () => {
    const c = traceContour(mask, w, h);
    expect(c.length).toBe(14); // perimeter pixels of a 5x4 block
    expect(c[0]).toEqual({ x: 3, y: 2 });
    for (const p of c) expect(mask[p.y * w + p.x]).toBe(1);
    expect(simplify([...c, c[0]], 0.5).length).toBeLessThanOrEqual(6);
  });
  it('selects contour points in a rectangle and groups runs with wrap-around', () => {
    const pts = [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }];
    expect(selectContourRegion(pts, { x: 6, y: -1, w: -7, h: 2 })).toEqual([0, 1]);
    expect(contourRuns([0, 3, 1], 4)).toEqual([[3, 0, 1]]);
  });
  it('fits the object box centred', () => {
    const r = fitObjectBox(200, 100, 512, 0.5);
    expect(r.w).toBe(256); expect(r.h).toBe(128); expect(r.x).toBe(128);
  });
});
