import { describe, expect, it } from 'vitest';
import * as S from '../shared/sanitize.ts';
import { addRegion, arrange, composeIntoScene, composeRegionInstructions, describeObjectRequest, requestToRegion, sceneToLayout } from '../src/tools.ts';
import type { SceneObject } from '../shared/types.ts';

describe('sanitize (validation of generative output)', () => {
  it('rejects unsafe colors and paths', () => {
    expect(S.color('url(javascript:alert(1))')).toBe('#888888');
    expect(S.color('#ABCDEF')).toBe('#abcdef');
    expect(S.pathData('M0 0 L10 10 Z')).toBe('M0 0 L10 10 Z');
    expect(S.pathData('<script>')).toBeNull();
  });
  it('drops invalid shapes and objects without shapes', () => {
    expect(S.objectRecord({ name: 'x', shapes: [{ type: 'foo' }] })).toBeNull();
    const o = S.objectRecord({ name: 'cat', category: 'animal', shapes: [{ type: 'circle', cx: 50, cy: 50, r: 9999, fill: 'red' }] });
    expect(o?.shapes[0]).toMatchObject({ type: 'circle', r: 150 });
  });
  it('forces layout labels into the fixed set', () => {
    expect(S.label('Sky')).toBe('sky');
    expect(S.label('spaceship')).toBe('object');
    expect(S.requests.region({ label: 'lava', description: 'hot' }).label).toBe('object');
  });
  it('clamps candidate count', () => {
    expect(S.requests.object({ subject: 'tree', count: 50 }).count).toBe(6);
  });
});

const obj = (id: string, x: number, y: number, w = 10, h = 10): SceneObject => ({ id, name: id, category: 'o', shapes: [], x, y, w, h });

describe('tools', () => {
  it('composes a visual into a region', () => {
    const s = composeIntoScene([], { id: 'v', name: 'tree', category: 'plant', shapes: [] }, { x: 1, y: 2, w: 3, h: 4 });
    expect(s[0]).toMatchObject({ name: 'tree', x: 1, y: 2, w: 3, h: 4 });
  });
  it('arranges objects', () => {
    const s = [obj('a', 0, 0), obj('b', 50, 20), obj('c', 100, 40)];
    expect(arrange(s, 'align-top', ['a', 'b', 'c']).map((o) => o.y)).toEqual([0, 0, 0]);
    expect(arrange([obj('a', 0, 0), obj('b', 10, 0), obj('c', 100, 0)], 'distribute-horizontal', ['a', 'b', 'c']).map((o) => o.x)).toEqual([0, 50, 100]);
    expect(arrange(s, 'bring-to-front', ['a']).map((o) => o.id)).toEqual(['b', 'c', 'a']);
    expect(arrange(s, 'align-left', [])).toBe(s);
  });
  it('round-trips layout → instructions → scene → layout', () => {
    const r = requestToRegion({ x: 10, y: 10, w: 100, h: 50 }, { label: 'water', description: 'lake' });
    const layout = addRegion([], r);
    const ins = composeRegionInstructions(layout, 'night');
    expect(ins[0]).toMatchObject({ regionId: r.id, label: 'water', style: 'night' });
    const scene: SceneObject[] = [{ ...obj('o', 200, 200, 30, 30), regionId: r.id }];
    expect(sceneToLayout(scene, layout)[0]).toMatchObject({ x: 200, y: 200, w: 30, label: 'water' });
  });
  it('describes a request for read-back', () => {
    expect(describeObjectRequest({ subject: 'cat', attributes: ['orange'], style: 'flat', count: 3 })).toBe('Drawing 3 options of cat, orange, in a flat style.');
  });
});
