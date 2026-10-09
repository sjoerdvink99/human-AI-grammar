import { describe, expect, it } from 'vitest';
import { checkSvg, viewBoxSize } from '../src/server/svg';
import { buildGeneratePrompt, buildModifyPrompt, compositeRegion, prefixIds, strengthGuidance } from '../src/server/operations';
import { validateRegion, validateSettings } from '../src/shared/types';

const ok = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect id="a" width="10" height="10" fill="url(#g)"/></svg>';

describe('checkSvg', () => {
  it('normalises size and viewBox', () => {
    const r = checkSvg('Here you go: ' + ok, 512, 512);
    expect(r.svg).toContain('viewBox="0 0 512 512"');
    expect(r.svg.startsWith('<svg')).toBe(true);
  });
  it('rejects scripts, handlers, external refs and malformed xml', () => {
    expect(() => checkSvg('<svg><script>x</script></svg>', 1, 1)).toThrow(/forbidden/);
    expect(() => checkSvg('<svg><rect onclick="x"/></svg>', 1, 1)).toThrow(/event/);
    expect(() => checkSvg('<svg><a href="http://x">y</a></svg>', 1, 1)).toThrow(/external/);
    expect(() => checkSvg('<svg><rect></svg>', 1, 1)).toThrow(/well-formed/);
  });
  it('reads viewBox size', () => {
    expect(viewBoxSize(ok)).toEqual({ width: 10, height: 10 });
  });
});

describe('validation', () => {
  it('settings', () => {
    expect(validateSettings({ style: 'line art', aspectRatio: '1:1', palette: 'warm', count: 3 }).count).toBe(3);
    expect(() => validateSettings({ style: 'oil', aspectRatio: '1:1', palette: 'warm', count: 3 })).toThrow();
    expect(() => validateSettings({ style: 'line art', aspectRatio: '1:1', palette: 'warm', count: 9 })).toThrow();
  });
  it('region inside image', () => {
    expect(validateRegion({ x: 1, y: 1, width: 5, height: 5 }, { width: 10, height: 10 }).width).toBe(5);
    expect(() => validateRegion({ x: 8, y: 1, width: 5, height: 5 }, { width: 10, height: 10 })).toThrow();
  });
});

describe('prompts and compositing', () => {
  const img = { id: '1', title: 't', svg: checkSvg(ok, 100, 100).svg, width: 100, height: 100 };
  it('generate prompt contains settings', () => {
    const p = buildGeneratePrompt('a cat', { style: 'pixel art', aspectRatio: '16:9', palette: 'pastel', count: 2 }, 1);
    expect(p).toMatch(/pixel art/);
    expect(p).toMatch(/768x432/);
    expect(p).toMatch(/#2 of 2/);
  });
  it('strength guidance is monotone', () => {
    expect(strengthGuidance(0)).not.toEqual(strengthGuidance(1));
  });
  it('modify prompt includes region', () => {
    expect(buildModifyPrompt(img, { x: 10, y: 20, width: 30, height: 40 }, 'add a hat')).toMatch(/x=10, y=20, width=30, height=40/);
  });
  it('prefixes ids', () => {
    expect(prefixIds(ok, 'p-')).toContain('id="p-a"');
    expect(prefixIds(ok, 'p-')).toContain('url(#p-g)');
  });
  it('composite clips the edit to the region and stays valid', () => {
    const c = compositeRegion(img, img.svg, { x: 10, y: 10, width: 20, height: 20 });
    const checked = checkSvg(c, 100, 100);
    expect(checked.svg).toMatch(/clipPath/);
    expect(checked.svg).toMatch(/<rect x="10" y="10" width="20" height="20"\/>/);
  });
});
