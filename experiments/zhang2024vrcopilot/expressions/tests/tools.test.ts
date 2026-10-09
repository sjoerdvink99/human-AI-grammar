import { describe, expect, it } from 'vitest';
import { validateFurnitureAttributes, validateObjectRequest, validateZoneSpec } from '../shared/schemas';
import { areaToZone, confirmationText, placeAt, zonesToConstraints, attributesToLayout } from '../src/tools';
import { reducer, initialState, activeWorkspace } from '../src/store';

const room = { width: 400, depth: 300 };

describe('validators', () => {
  it('rejects unknown categories and clamps into the room', () => {
    expect(validateObjectRequest({ category: 'spaceship' })).toBeNull();
    const a = validateFurnitureAttributes({ name: 'x', category: 'sofa', width: 200, depth: 90, color: 'red', style: '', shape: 'rect', x: 1000, y: -50, rotation: 95 }, room)!;
    expect(a.rotation).toBe(90);
    expect(a.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(a.x + 45).toBeLessThanOrEqual(400);
    expect(a.y - 100).toBeGreaterThanOrEqual(0);
  });
  it('keeps zones inside the room', () => {
    const z = validateZoneSpec({ type: 'dining', x: 350, y: 0, width: 300, depth: 100 }, room)!;
    expect(z.x + z.width).toBeLessThanOrEqual(400);
    expect(validateZoneSpec({ type: 'garage', x: 0, y: 0, width: 1, depth: 1 }, room)).toBeNull();
  });
});

describe('tools', () => {
  it('placeAt composes a choice at a location', () => {
    const i = placeAt({ name: 'a', category: 'armchair', width: 80, depth: 80, color: '#aa0000', style: 's', shape: 'rect' }, { x: 100, y: 120 }, room);
    expect([i.x, i.y]).toEqual([100, 120]);
    expect(i.id).toBeTruthy();
  });
  it('area + type → zone, zones → constraints', () => {
    const z = areaToZone({ x: 10, y: 20, width: 100, depth: 80 }, { type: 'reading', label: 'nook' });
    const c = zonesToConstraints([z], 'full', room);
    expect(c[0]).toMatchObject({ zoneId: z.id, zoneType: 'reading', density: 'full', bounds: { x: 10, y: 20, width: 100, depth: 80 } });
  });
  it('confirmation text', () => {
    expect(confirmationText({ category: 'armchair', color: 'red', style: null, size: 'small', material: null, notes: '' })).toBe('Okay, looking for a small red armchair.');
  });
});

describe('store', () => {
  it('copies furniture into another workspace', () => {
    globalThis.localStorage = { getItem: () => null, setItem: () => {} } as any;
    let s = initialState();
    const items = attributesToLayout([{ name: 'bed', category: 'bed', width: 160, depth: 200, color: '#ffffff', style: 'x', shape: 'rect', x: 100, y: 120, rotation: 0 }], room);
    s = reducer(s, { type: 'addItems', key: 'manualLayout', items });
    s = reducer(s, { type: 'copy' });
    s = reducer(s, { type: 'addWorkspace' });
    expect(activeWorkspace(s).manualLayout).toHaveLength(0);
    s = reducer(s, { type: 'paste' });
    expect(activeWorkspace(s).manualLayout).toHaveLength(1);
    expect(activeWorkspace(s).manualLayout[0].id).not.toBe(items[0].id);
  });
  it('keeps earlier scaffold rounds', () => {
    let s = initialState();
    const l = attributesToLayout([{ name: 'd', category: 'desk', width: 100, depth: 60, color: '#ffffff', style: 'x', shape: 'rect', x: 100, y: 100, rotation: 0 }], room);
    s = reducer(s, { type: 'commitScaffold', layout: l });
    s = reducer(s, { type: 'commitScaffold', layout: [] });
    expect(activeWorkspace(s).scaffoldHistory).toHaveLength(1);
  });
});
