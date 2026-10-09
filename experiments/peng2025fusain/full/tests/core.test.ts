import { describe, expect, it } from 'vitest';
import { extractSvg } from '../server/model';
import { toSix } from '../src/tools/palette';
import { edgeMap, softEdgeMap, type Pixels } from '../src/tools/decompose';

describe('extractSvg (validation of generated_image)', () => {
  it('extracts, sizes and sanitises an SVG', () => {
    const svg = extractSvg('Here:\n```svg\n<svg viewBox="0 0 512 512" width="100"><script>alert(1)</script><rect onclick="x()" width="512" height="512" fill="red"/><image href="http://evil/x.png"/></svg>\n```');
    expect(svg).toContain('width="512"');
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('onclick');
    expect(svg).not.toContain('evil');
  });
  it('rejects outputs without svg', () => {
    expect(() => extractSvg('sorry')).toThrow();
  });
});

describe('toSix (colors_1 must have six colours)', () => {
  it('returns six for a uniform region', () => {
    const px = Array.from({ length: 500 }, () => [200, 40, 40] as [number, number, number]);
    const c = toSix(px);
    expect(c).toHaveLength(6);
    expect(new Set(c).size).toBe(6);
  });
  it('returns six for a varied region', () => {
    const px = Array.from({ length: 2000 }, (_, i) => [(i * 37) % 256, (i * 91) % 256, (i * 13) % 256] as [number, number, number]);
    expect(toSix(px)).toHaveLength(6);
  });
});

describe('edge controls', () => {
  const w = 20, h = 20;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = x < 10 ? 0 : 255; const i = (y * w + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  const px: Pixels = { data, width: w, height: h };
  it('edge map marks the boundary', () => {
    const e = edgeMap(px);
    expect(e.data[(10 * w + 10) * 4]).toBe(255);
    expect(e.data[(10 * w + 3) * 4]).toBe(0);
  });
  it('soft edge map is graded', () => {
    const s = softEdgeMap(px);
    expect(s.data[(10 * w + 10) * 4]).toBeGreaterThan(s.data[(10 * w + 2) * 4]);
  });
});
