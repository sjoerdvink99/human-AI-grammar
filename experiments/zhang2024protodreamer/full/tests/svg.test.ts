import { describe, expect, it } from 'vitest';
import { Resvg } from '@resvg/resvg-js';
import { compositeMasked, normalizeSvg } from '../server/svg';

const solid = (c: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="${c}"/></svg>`;
// 40x40 PNG mask: left half opaque white. Built with resvg so no browser is needed.
const maskPng = 'data:image/png;base64,' + new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="20" height="40" fill="white"/></svg>').render().asPng().toString('base64');

describe('svg handling', () => {
  it('normalizes model output and strips scripts', () => {
    const out = normalizeSvg('Here: <svg viewBox="0 0 40 40" onload="x()"><script>alert(1)</script><rect width="5" height="5"/></svg> done', 40, 40);
    expect(out).not.toMatch(/script|onload/);
    expect(out).toMatch(/width="40" height="40"/);
  });

  it('rejects output without svg', () => {
    expect(() => normalizeSvg('sorry', 40, 40)).toThrow();
  });

  it('keeps everything outside the mask unchanged', () => {
    const svg = compositeMasked(solid('blue'), 40, 40, [{ svg: solid('red'), maskPng }]);
    const px = new Resvg(svg).render().pixels;
    const at = (x: number, y: number) => [...px.slice((y * 40 + x) * 4, (y * 40 + x) * 4 + 3)];
    const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 3);
    expect(near(at(10, 20), [255, 0, 0])).toBe(true);
    expect(at(35, 20)).toEqual([0, 0, 255]);
  });
});
