import { describe, expect, it } from 'vitest';
import { blendMask, cellsToRects, clipToMask, composeWorldSvg, inputsKey, maskArea, prefixIds, strokesToMask } from './tools';
import { extractFragment, extractSvg } from '../server/svg';
import { buildPrompt } from '../server/prompts';

describe('tool translate: strokes → binary mask', () => {
  it('covers painted area only', () => {
    const m = strokesToMask([{ points: [{ x: 100, y: 100 }, { x: 200, y: 100 }], width: 20, color: '#f00' }]);
    expect(m.rects.length).toBeGreaterThan(0);
    for (const r of m.rects) {
      expect(r.x).toBeGreaterThanOrEqual(80);
      expect(r.x + r.w).toBeLessThanOrEqual(224);
      expect(r.y).toBeGreaterThanOrEqual(80);
      expect(r.y + r.h).toBeLessThanOrEqual(120);
    }
  });
  it('merges cells into rectangles', () => {
    const rects = cellsToRects([[true, true], [true, true]], 8);
    expect(rects).toEqual([{ x: 0, y: 0, w: 16, h: 16 }]);
  });
});

describe('tool translate: layout → blend mask', () => {
  it('marks empty space between tiles', () => {
    const full = blendMask({}, 100, 100, 10);
    expect(maskArea(full)).toBe(10000);
    const half = blendMask({ a: { x: 0, y: 0, w: 50, h: 100 } }, 100, 100, 10);
    expect(maskArea(half)).toBe(5000);
  });
});

describe('svg composition', () => {
  it('prefixes ids and references', () => {
    const out = prefixIds('<linearGradient id="g"/><rect fill="url(#g)"/><use href="#g"/>', 'p_');
    expect(out).toContain('id="p_g"');
    expect(out).toContain('url(#p_g)');
    expect(out).toContain('href="#p_g"');
  });
  it('clips fragments to the mask', () => {
    const svg = clipToMask('<svg viewBox="0 0 512 512"><rect width="512" height="512"/></svg>', '<g><circle r="5"/></g>',
      { width: 512, height: 512, cell: 8, rects: [{ x: 0, y: 0, w: 8, h: 8 }] });
    expect(svg).toMatch(/<mask id="m\w+"/);
    expect(svg).toContain('<circle r="5"/>');
  });
  it('composes a world', () => {
    const w = composeWorldSvg('<svg viewBox="0 0 1600 900"></svg>', [{ svg: '<svg viewBox="0 0 512 512"></svg>', rect: { x: 10, y: 10, w: 300, h: 300 } }]);
    expect(w.startsWith('<svg')).toBe(true);
    expect(w).toContain('width="1600"');
  });
  it('dedupes unchanged inputs', () => {
    expect(inputsKey({ kind: 'text', prompt: 'a' })).toBe(inputsKey({ kind: 'text', prompt: 'a' }));
    expect(inputsKey({ kind: 'text', prompt: 'a' })).not.toBe(inputsKey({ kind: 'text', prompt: 'b' }));
  });
});

describe('model output validation', () => {
  it('extracts and sanitises svg', () => {
    const s = extractSvg('Here:\n```svg\n<svg width="10"><script>x</script><rect onclick="x()" width="5"/><image href="http://evil"/></svg>\n```', 512, 512);
    expect(s).toContain('viewBox="0 0 512 512"');
    expect(s).not.toContain('script');
    expect(s).not.toContain('onclick');
    expect(s).not.toContain('http://evil');
  });
  it('rejects malformed output', () => {
    expect(() => extractSvg('no image here', 512, 512)).toThrow();
    expect(() => extractFragment('<g><rect></g>')).toThrow();
  });
  it('builds one prompt per op', () => {
    const p = buildPrompt({ op: 'generate-tile', scenePrompt: 'a lagoon', variation: 1, of: 3 });
    expect(p.prompt).toContain('a lagoon');
    expect(p.prompt).toContain('candidate 2 of 3');
  });
});
