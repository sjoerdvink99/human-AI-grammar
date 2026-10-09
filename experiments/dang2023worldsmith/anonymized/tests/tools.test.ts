import { describe, expect, it } from 'vitest';
import { composeGraph, expandGraph, extractNode, layoutGraph, lineage } from '../src/tools/graph.ts';
import { translateLayout, translateRegions } from '../src/tools/regions.ts';
import { composeOverlay } from '../src/tools/overlay.ts';
import { extractSvg, prefixIds } from '../shared/svg.ts';
import type { Visual } from '../shared/types.ts';

const svg = (c: string): Visual => ({ id: c, kind: 'svg', svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${c}"/></svg>` });

describe('graph tools (P5–P7)', () => {
  it('composes a prompt node with image children, extracts, expands and computes lineage', () => {
    const g = composeGraph({ nodes: [] }, 'a cat', [svg('red'), svg('blue')]);
    expect(g.nodes).toHaveLength(3);
    const img = g.nodes.find((n) => n.type === 'image')!;
    expect(extractNode(g, img.id)).toEqual({ prompt: 'a cat', image: svg('red') });
    const root = g.nodes[0];
    expect(extractNode(g, root.id).image?.id).toBe('red');
    const { graph: g2, added } = expandGraph(g, img.id, 'a cat in snow', 'modify', [svg('white')]);
    expect(g2.nodes).toHaveLength(4);
    expect(lineage(g2, added[0])).toEqual(['a cat', 'a cat in snow']);
    const lay = layoutGraph(g2, 100, 80);
    expect(lay.items).toHaveLength(4);
    expect(lay.width).toBe(300);
  });
});

describe('translate tools (P4, P9)', () => {
  it('normalizes rectangles and pairs them with instructions', () => {
    const r = translateRegions(['sky stormy', 'add a boat', 'ignored'], [{ x: 500, y: 100, w: -500, h: -100 }, { x: 300, y: 380, w: 300, h: 100 }]);
    expect(r).toHaveLength(2);
    expect(r[0].box).toEqual({ x: 0, y: 0, w: 500, h: 100 });
    expect(r[0].location).toMatch(/^upper-center/);
    expect(r[1].box).toEqual({ x: 300, y: 380, w: 212, h: 100 });
    expect(r[1].location).toMatch(/^lower-right/);
  });
  it('translates a layout in stacking order', () => {
    const l = translateLayout([{ elementId: 'a', box: { x: 0, y: 0, w: 512, h: 512 }, note: 'background' }, { elementId: 'b', box: { x: 10, y: 300, w: 100, h: 100 }, note: '' }]);
    expect(l[0].location).toMatch(/^center, about 100%/);
    expect(l[1].instruction).toBe('place element 2 here');
  });
});

describe('svg validation', () => {
  it('extracts and sanitizes model svg', () => {
    const out = extractSvg('Here:\n```svg\n<svg width="100" onload="x()"><script>alert(1)</script><circle r="4" fill="url(http://evil)"/><rect fill="url(#g)"/></svg>\n```');
    expect(out).not.toMatch(/script|onload|evil/);
    expect(out).toMatch(/viewBox="0 0 512 512"/);
    expect(out).toMatch(/url\(#g\)/);
  });
  it('rejects non-svg output', () => {
    expect(() => extractSvg('sorry, I cannot')).toThrow();
  });
  it('prefixes ids for nesting', () => {
    expect(prefixIds('<svg><linearGradient id="g"/><rect fill="url(#g)"/></svg>', 'p_')).toBe('<svg><linearGradient id="p_g"/><rect fill="url(#p_g)"/></svg>');
  });
  it('builds an overlay composite (P8 r19)', () => {
    const c = composeOverlay(svg('red'), svg('blue'), { x: 10, y: 20, w: 100, h: 50 });
    expect(c.kind).toBe('svg');
    if (c.kind === 'svg') expect(c.svg).toMatch(/x="10" y="20" width="100" height="50"/);
  });
});
