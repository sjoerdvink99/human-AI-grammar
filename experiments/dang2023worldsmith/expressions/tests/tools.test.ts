import { describe, expect, it } from 'vitest';
import { sanitizeSvg, namespaceIds, parseSvg } from '../src/shared/svg.ts';
import {
  assetBorderMask,
  clipOverlay,
  composeHistory,
  expandHistory,
  extractFromNode,
  layoutToBlendMask,
  regionsToMasks,
  strokesToSvg,
} from '../src/shared/tools.ts';

const SVG = '<svg viewBox="0 0 512 512"><defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="512" height="512"/></svg>';

describe('svg validation', () => {
  it('extracts and sanitizes model output', () => {
    const out = sanitizeSvg('Here you go:\n```svg\n<svg><script>alert(1)</script><rect onclick="x()" width="5" height="5"/><image href="https://evil/x.png"/></svg>\n```');
    expect(out).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(out).toContain('viewBox="0 0 512 512"');
    expect(out).not.toMatch(/script|onclick|https:/);
  });
  it('rejects non-svg text', () => {
    expect(() => sanitizeSvg('sorry, I cannot')).toThrow();
  });
  it('namespaces ids and references', () => {
    const out = namespaceIds(SVG, 'p-');
    expect(out).toContain('id="p-g"');
    expect(out).toContain('url(#p-g)');
  });
  it('parses viewBox', () => {
    expect(parseSvg(SVG).viewBox).toEqual([0, 0, 512, 512]);
  });
});

describe('tool translate', () => {
  it('regions → masks, skipping undescribed or unselected regions', () => {
    const masks = regionsToMasks([
      { description: 'bridge', rect: { x: 10, y: 10, w: 100, h: 50 } },
      { description: '', rect: { x: 0, y: 0, w: 50, h: 50 } },
      { description: 'tree', rect: null },
      { description: 'cut off', rect: { x: 500, y: 500, w: 100, h: 100 } },
    ]);
    expect(masks).toHaveLength(2);
    expect(masks[0].rects[0]).toMatchObject({ x: 10, y: 10, w: 100, h: 50, label: 'bridge' });
    expect(masks[1].rects[0]).toMatchObject({ w: 12, h: 12 });
  });
  it('layout → blend mask bands on shared edges only', () => {
    const m = layoutToBlendMask(
      [
        { tileId: 'a', col: 1, row: 1 },
        { tileId: 'b', col: 2, row: 1 },
        { tileId: 'c', col: 1, row: 2 },
      ],
      100,
    );
    expect(m.width).toBe(1024);
    expect(m.height).toBe(1024);
    expect(m.rects).toHaveLength(2);
    expect(m.rects[0]).toMatchObject({ x: 462, y: 0, w: 100, h: 512 });
    expect(m.rects[1]).toMatchObject({ x: 0, y: 462, w: 512, h: 100 });
  });
  it('asset border is a ring', () => {
    const m = assetBorderMask({ assetId: 'x', x: 100, y: 100, size: 100 }, 10);
    expect(m.rects).toHaveLength(4);
    const area = m.rects.reduce((s, q) => s + q.w * q.h, 0);
    expect(area).toBe(120 * 120 - 80 * 80);
  });
  it('clipOverlay nests base and clipped overlay', () => {
    const out = clipOverlay(SVG, SVG, regionsToMasks([{ description: 'x', rect: { x: 0, y: 0, w: 10, h: 10 } }])[0]);
    expect(out.match(/<clipPath/g)).toHaveLength(1);
    expect(out.match(/<linearGradient/g)).toHaveLength(2);
  });
  it('strokes → svg paths', () => {
    expect(strokesToSvg([{ color: '#f00', width: 4, points: [[0, 0], [1, 1], [50, 50]] }])).toContain('d="M0 0L50 50"');
  });
});

describe('history compose / expand / extract', () => {
  it('builds and expands the graph', () => {
    let h = composeHistory({ nodes: [] }, 'forest', [SVG, SVG]);
    expect(h.nodes).toHaveLength(3);
    const img = h.nodes.find((n) => n.kind === 'image')!;
    h = expandHistory(h, img.id, 'snowy forest', [SVG], 'image');
    h = expandHistory(h, img.id, 'a cabin', [SVG], 'asset');
    expect(h.nodes).toHaveLength(7);
    expect(h.nodes.filter((n) => n.parentId === img.id).map((n) => n.kind)).toEqual(['prompt', 'asset-prompt']);
    expect(extractFromNode(h, img.id)).toEqual({ prompt: 'forest', svg: SVG });
    const root = h.nodes[0];
    expect(extractFromNode(h, root.id).svg).toBe(SVG);
  });
});
