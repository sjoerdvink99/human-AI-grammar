import { describe, expect, it } from 'vitest';
import type { Board, ImageElement } from './types.ts';
import {
  composeBoxPrompts, composeGenerateRequest, composeSketchEditRequests, composeSketchPrompt, cutoutsFromRects,
  extractBoxMetrics, extractPalette, extractSceneGraph, layoutTree, recolorBoard, renderCollageSvg, renderRegionSvg,
  replaceImageVersion, translateImageEdit,
} from './tools.ts';
import { sanitizeSvg, SvgValidationError } from './svg.ts';

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><g id="sky"><rect width="200" height="100" fill="#3366ff"/></g><circle cx="50" cy="50" r="20" fill="#ff0000"/></svg>';
const img = (over: Partial<ImageElement> = {}): ImageElement => ({ id: 'a', kind: 'image', origin: 'p3-layout', format: 'svg', versions: [svg], current: 0, x: 100, y: 100, w: 400, h: 200, ...over });
const board = (): Board => ({ width: 1200, height: 800, background: '#ffffff', elements: [
  { id: 't', kind: 'text', text: 'Coffee shop logo', color: '#111111', fontSize: 30, x: 700, y: 100, w: 200, h: 40 },
  img(),
] });

describe('process 2', () => {
  it('uses text inside the region as the subject (r6)', () => {
    const r = composeGenerateRequest(board(), { x: 690, y: 90, w: 300, h: 100 }, 'icon');
    expect(r.prompt).toContain('Coffee shop logo');
    expect(r.kind).toBe('icon');
    expect(r.width).toBe(300);
  });
});

describe('process 3', () => {
  it('extracts metrics and composes one prompt per box', () => {
    const m = extractBoxMetrics(board(), [{ x: 0, y: 0, w: 900, h: 300 }, { x: 1000, y: 600, w: 100, h: 180 }]);
    expect(m[0].aspect).toBe(3);
    expect(m[1].position).toBe('bottom-right');
    const p = composeBoxPrompts(m, ['a cat', 'a dog'], ['watercolor']);
    expect(p).toHaveLength(2);
    expect(p[0]).toMatch(/a cat.*panoramic.*watercolor/);
    expect(p[1]).toMatch(/a dog.*tall/);
    expect(() => composeBoxPrompts(m, [], [])).toThrow();
  });
});

describe('processes 4–6 translate to local coordinates', () => {
  it('sketch edit only targets touched images, in viewBox units', () => {
    const reqs = composeSketchEditRequests(board(), { x: 100, y: 100, w: 200, h: 100 }, [[{ x: 120, y: 120 }, { x: 200, y: 180 }]], ['x'], []);
    expect(reqs).toHaveLength(1);
    expect(reqs[0].request.region).toEqual({ x: 0, y: 0, w: 100, h: 50 });
    expect(reqs[0].request.strokes![0][0]).toEqual({ x: 10, y: 10 });
  });
  it('move target is translated', () => {
    const reqs = translateImageEdit(board(), { x: 100, y: 100, w: 100, h: 100 }, { x: 300, y: 150, w: 100, h: 100 }, 'move');
    expect(reqs[0].request.target).toEqual({ x: 100, y: 25, w: 50, h: 50 });
  });
  it('ignores uploads for move/resize', () => {
    const b = board(); b.elements[1] = img({ origin: 'upload' });
    expect(translateImageEdit(b, { x: 100, y: 100, w: 50, h: 50 }, { x: 120, y: 120, w: 50, h: 50 }, 'resize')).toHaveLength(0);
  });
});

describe('process 7', () => {
  it('places the image at the sketch bounds', () => {
    const plan = composeSketchPrompt(board(), [[{ x: 100, y: 100 }, { x: 300, y: 260 }]], ['a tree'], ['ink']);
    expect(plan.rect.x).toBe(88);
    expect(plan.request.sketch!.strokes[0][0]).toEqual({ x: 12, y: 12 });
    expect(plan.prompt).toBe('a tree. Style: ink');
  });
});

describe('processes 8 and 9 render SVG', () => {
  it('renders a region and a collage', () => {
    const r = renderRegionSvg(board(), { x: 0, y: 0, w: 1200, h: 800 });
    expect(r).toContain('Coffee shop logo');
    expect(r).toContain('<circle');
    const cuts = cutoutsFromRects(board(), [{ x: 100, y: 100, w: 50, h: 50 }]);
    expect(cuts).toHaveLength(1);
    const c = renderCollageSvg(board(), [{ cutout: cuts[0], x: 10, y: 10, w: 50, h: 50 }], 300, 200);
    expect(c).toContain('viewBox="0 0 25 25"');
  });
});

describe('process 10 versions', () => {
  it('keeps earlier versions', () => {
    const b = replaceImageVersion(board(), 'a', '<svg/>');
    const el = b.elements[1] as ImageElement;
    expect(el.versions).toHaveLength(2);
    expect(el.current).toBe(1);
  });
});

describe('process 11 palette', () => {
  it('extracts and recolours to nearest kept colour', () => {
    const p = extractPalette(board());
    expect(p.map((x) => x.color)).toEqual(expect.arrayContaining(['#3366ff', '#ff0000', '#111111', '#ffffff']));
    const b = recolorBoard(board(), ['#000000', '#ffffff', '#0000ff']);
    const el = b.elements[1] as ImageElement;
    expect(el.versions[el.current]).toContain('#0000ff');
    expect(el.versions[el.current]).not.toContain('#3366ff');
  });
});

describe('process 12 scene graph', () => {
  it('builds a tree of elements and SVG nodes', () => {
    const g = extractSceneGraph(board(), { x: 0, y: 0, w: 600, h: 400 });
    expect(g.children).toHaveLength(1);
    expect(g.children[0].children.map((c) => c.label)).toEqual(['g #sky', 'circle fill #ff0000']);
    expect(layoutTree(g).length).toBe(5);
  });
});

describe('SVG validation of model output', () => {
  it('extracts and sanitises', () => {
    const out = sanitizeSvg('Here you go:\n```svg\n<svg><script>alert(1)</script><rect onclick="x()" width="10" height="10"/><circle r="3"/></svg>\n```', 100, 80);
    expect(out).toMatch(/^<svg width="100" height="80"/);
    expect(out).toContain('viewBox="0 0 100 80"');
    expect(out).not.toContain('script');
    expect(out).not.toContain('onclick');
  });
  it('does not duplicate root attributes', () => {
    const out = sanitizeSvg('<svg width="5" preserveAspectRatio="xMidYMid" viewBox="0 0 5 5"><rect/><rect/><rect/></svg>' + ' '.repeat(10), 50, 50);
    expect(out.match(/preserveAspectRatio/g)).toHaveLength(1);
    expect(out.match(/\swidth=/g)).toHaveLength(1);
  });
  it('namespaces ids when nesting SVGs', () => {
    const r = renderRegionSvg(board(), { x: 0, y: 0, w: 1200, h: 800 });
    expect(r).toContain('id="a-sky"');
  });
  it('rejects non-SVG', () => {
    expect(() => sanitizeSvg('sorry, I cannot', 10, 10)).toThrow(SvgValidationError);
  });
});
