import { describe, expect, it } from 'vitest';
import { assignLayers, chooseSegments, groupMasks, groupStrokes, iou, matchSegments } from '../src/tools/strokes';
import { billboardAt, canvasInFront, placeStrokes, renderCanvasSvg, renderViewSvg, uvToWorld } from '../src/tools/geometry';
import { buildCameraPath } from '../src/tools/camera';
import { extractJson, extractSvg, sanitizeSvg, validateDepths, validateSegments } from '../server/validate';
import type { CameraView, PlacedStroke, Scene } from '../src/state/types';

const stroke = (id: string, pts: [number, number][]): PlacedStroke => ({ id, canvasId: 'c', points: pts, color: '#000', width: 4 });
const view: CameraView = { id: 'v', name: 'v', position: [0, 1, 6], target: [0, 1, 0], fov: 50 };

describe('P7 tools', () => {
  const strokes = [
    stroke('a', [[0.1, 0.1], [0.2, 0.2]]), stroke('b', [[0.21, 0.21], [0.25, 0.3]]), // touching
    stroke('c', [[0.7, 0.7], [0.9, 0.9]]),
  ];
  it('decompose groups nearby strokes', () => {
    const g = groupStrokes(strokes);
    expect(g.map((x) => x.map((s) => s.id).sort()).sort()).toEqual([['a', 'b'], ['c']]);
  });
  it('masks are padded boxes in image coordinates', () => {
    const m = groupMasks([[strokes[2]]], 512, 0);
    expect(m[0]).toEqual({ x: 0.7 * 512, y: 0.7 * 512, w: expect.closeTo(0.2 * 512, 5), h: expect.closeTo(0.2 * 512, 5) });
  });
  it('match is one-to-one by IoU', () => {
    const masks = [{ x: 0, y: 0, w: 100, h: 100 }, { x: 300, y: 300, w: 100, h: 100 }];
    const segs = [{ box: 1, bbox: { x: 310, y: 300, w: 90, h: 100 } }, { box: 0, bbox: { x: 0, y: 10, w: 100, h: 90 } }];
    const m = matchSegments(masks, segs);
    expect(m.map((x) => [x.mask, x.segment.box])).toEqual([[0, 0], [1, 1]]);
    expect(iou(masks[0], masks[0])).toBe(1);
  });
});

describe('P8/P9/P17 tools', () => {
  it('select keeps segments mostly inside the region', () => {
    const region = { x: 0, y: 0, w: 200, h: 200 };
    const out = chooseSegments(region, [{ bbox: { x: 10, y: 10, w: 50, h: 50 } }, { bbox: { x: 150, y: 150, w: 200, h: 200 } }]);
    expect(out).toHaveLength(1);
  });
  it('assign buckets depths into layers', () => {
    expect(assignLayers([0, 0.2, 0.5, 0.99, 1], 3)).toEqual([[0, 1], [2], [3, 4]]);
  });
});

describe('P1/P3/P4 geometry', () => {
  it('places strokes on a canvas and marks sketch_2', () => {
    const scene: Scene = { canvases: [canvasInFront(view, 'C', 4)], strokes: [], billboards: [] };
    const res = placeStrokes(scene, [{ id: 's1', points: [[0.5, 0.5]], color: '#000', width: 3 }], ['s1'], scene.canvases[0].id);
    expect(res.scene.strokes).toHaveLength(1);
    expect(res.sketch[0].placedOn).toBe(scene.canvases[0].id);
    // canvas centre is 4 units in front of the camera
    const p = uvToWorld(scene.canvases[0], 0.5, 0.5);
    expect(p.z).toBeCloseTo(2);
  });
  it('renders a canvas and a camera view to SVG', () => {
    const c = canvasInFront(view, 'C', 4);
    const scene: Scene = { canvases: [c], strokes: [{ ...stroke('a', [[0.2, 0.2], [0.8, 0.8]]), canvasId: c.id }], billboards: [] };
    expect(renderCanvasSvg(scene, c.id)).toContain('<path');
    const v = renderViewSvg(scene, view, { grid: false });
    expect(v).toMatch(/^<svg/);
    // the diagonal stroke projects through the image centre
    expect(v).toContain('<path');
  });
  it('places billboards standing on a point', () => {
    const b = billboardAt({ point: [1, 0, 0], normal: [0, 1, 0], eye: [1, 1, 5] }, '<svg/>', 'x', 2, 1, 'P6');
    expect(b.position[1]).toBeCloseTo(0.51);
    expect(b.width).toBe(2);
  });
});

describe('P19 path', () => {
  it('interpolates through bookmarks', () => {
    const p = buildCameraPath([view, { ...view, position: [6, 1, 0] }], 10);
    expect(p.positions).toHaveLength(11);
    expect(p.positions[10][0]).toBeCloseTo(6);
    expect(() => buildCameraPath([view])).toThrow();
  });
});

describe('server validation', () => {
  it('extracts and sanitises SVG', () => {
    const svg = extractSvg('here:\n```svg\n<svg viewBox="0 0 1 1"><script>x</script><rect onclick="a()" href="http://e"/></svg>\n```');
    expect(svg).not.toContain('script');
    expect(svg).not.toContain('onclick');
    expect(svg).toContain('xmlns=');
    expect(sanitizeSvg('<image href="data:image/png;base64,AA"/>')).toContain('data:image');
  });
  it('validates segment and depth records', () => {
    const o = extractJson('```json {"segments":[{"box":0,"label":"tree","elements":[1,2,99]},{"box":5,"elements":[1]}]}```');
    expect(validateSegments(o, 1, 3)).toEqual([{ box: 0, label: 'tree', elements: [1, 2] }]);
    expect(validateDepths({ depths: [{ k: 1, depth: 2 }] }, 2)).toEqual([0.5, 1]);
  });
});
