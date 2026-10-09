import { describe, expect, it } from 'vitest';
import { tool1Compose, tool1ComposeQuery, tool3Compose, parseQuery } from '../shared/tools';
import { tool4Fetch, tool4Search, LIBRARY } from '../server/library';
import { sanitizeSvg } from '../server/svg';
import { normalizeModel } from '../server/models';
import { Model3DSchema, type Scene } from '../shared/types';

const empty: Scene = { objects: [] };

describe('tool_1 compose', () => {
  it('builds a generation prompt from utterance, category and scene', () => {
    const p = tool1Compose('  a  red armchair ', 'furniture', empty);
    expect(p).toContain('"a red armchair"');
    expect(p).toContain('furniture');
    expect(p).toContain('empty room');
  });
  it('builds a library query', () => {
    const q = tool1ComposeQuery('Please add a tall green plant', 'plant', empty);
    expect(q).toBe('category: plant | terms: tall green plant');
    expect(parseQuery(q)).toEqual({ category: 'plant', terms: ['tall', 'green', 'plant'] });
  });
});

describe('tool_4 execute', () => {
  it('library assets are valid models', () => {
    for (const a of LIBRARY) expect(Model3DSchema.safeParse(a.model).success, a.id).toBe(true);
  });
  it('search ranks matching assets first', () => {
    const hits = tool4Search('category: furniture | terms: sofa');
    expect(hits[0].id).toBe('sofa');
  });
  it('fetch returns a copy', () => {
    const m = tool4Fetch('cat')!;
    m.parts.length = 0;
    expect(tool4Fetch('cat')!.parts.length).toBeGreaterThan(0);
    expect(tool4Fetch('nope')).toBeNull();
  });
});

describe('tool_3 compose', () => {
  it('places objects without overlapping', () => {
    const m = tool4Fetch('chair-wood')!;
    const a = tool3Compose(empty, m, { source: 'library', category: 'furniture' });
    const b = tool3Compose(a.scene, m, { source: 'library', category: 'furniture' });
    expect(b.scene.objects).toHaveLength(2);
    const [p, q] = b.scene.objects.map((o) => o.position);
    expect(Math.hypot(p[0] - q[0], p[2] - q[2])).toBeGreaterThan(0.4);
  });
});

describe('model output validation', () => {
  it('sanitises SVG', () => {
    const r = sanitizeSvg('here: <svg onload="x()"><script>bad()</script><g id="object"><image href="http://x"/></g></svg> trailing');
    expect(r.ok).toBe(true);
    expect(r.svg).not.toMatch(/script|onload|http:\/\/x/);
    expect(r.svg).toContain('viewBox');
  });
  it('rejects SVG without an object group', () => {
    expect(sanitizeSvg('<svg viewBox="0 0 1 1"></svg>').ok).toBe(false);
  });
  it('normalises generated models onto the floor', () => {
    const m = normalizeModel({ name: 'x', parts: [{ shape: 'box', position: [0, -1, 0], rotation: [0, 0, 0], size: [1, 1, -1], color: '#ffffff' }] });
    expect(m.parts[0].position[1]).toBeCloseTo(0.5);
    expect(m.parts[0].size[2]).toBe(1);
  });
});
