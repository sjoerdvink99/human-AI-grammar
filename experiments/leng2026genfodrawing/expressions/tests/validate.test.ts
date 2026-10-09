import { describe, expect, it } from 'vitest';
import { sanitizeSvg, validateAssociations, validateLayout, validatePolygon, validateSelection } from '../server/validate';

describe('generative output validation', () => {
  it('polygon must contain the click', () => {
    const poly = [{ x: 10, y: 10 }, { x: 50, y: 10 }, { x: 50, y: 50 }, { x: 10, y: 50 }];
    expect(validatePolygon({ polygon: poly, label: 'cup' }, 100, 100, { x: 20, y: 20 }).bbox).toEqual({ x: 10, y: 10, w: 40, h: 40 });
    expect(() => validatePolygon({ polygon: poly }, 100, 100, { x: 90, y: 90 })).toThrow(/clicked/);
  });
  it('associations respect basis setting and are deduplicated', () => {
    const raw = { associations: [
      { concept: 'Moon', basis: 'shape' as const, rationale: 'round' },
      { concept: 'moon', basis: 'shape' as const, rationale: 'dup' },
      { concept: 'Boat', basis: 'function' as const, rationale: 'floats' },
    ] };
    expect(validateAssociations(raw, { basis: 'shape' }, 'c', 1).map((a) => a.concept)).toEqual(['Moon']);
    expect(() => validateAssociations(raw, { basis: 'meaning' }, 'c', 1)).toThrow();
  });
  it('selection keeps only known ids', () => {
    const items = [{ id: 'c1', concept: 'a', basis: 'shape' as const, rationale: '' }];
    expect(validateSelection({ keep: [{ id: 'x' }, { id: 'c1', score: 12 }] }, items, 3)[0].score).toBe(10);
  });
  it('layout clamps boxes and keeps the object box', () => {
    const obj = { id: 'object', label: 'cup', isObject: true, x: 100, y: 100, w: 100, h: 100 };
    const l = validateLayout({ boxes: [{ label: 'Sun', x: 600, y: -5, w: 50, h: 50 }] }, ['sun'], obj);
    expect(l[0]).toBe(obj);
    expect(l[1]).toMatchObject({ label: 'sun', x: 462, y: 0 });
  });
  it('svg is sanitised', () => {
    const svg = sanitizeSvg('```<svg onload="x()"><script>alert(1)</script><rect/><circle/><path d="M0 0"/><image href="http://x"/></svg>```');
    expect(svg).not.toMatch(/script|onload|http:\/\/x/);
    expect(svg).toMatch(/viewBox="0 0 512 512"/);
    expect(() => sanitizeSvg('<svg><rect/></svg>')).toThrow();
  });
});
