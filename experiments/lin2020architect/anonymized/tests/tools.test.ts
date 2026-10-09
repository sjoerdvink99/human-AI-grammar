import { describe, expect, it } from 'vitest';
import { CATALOG, assetById } from '../src/catalog';
import { SAMPLE_ASSETS, SAMPLE_LAYOUT } from '../src/sample';
import { extractFootprints, projectPoint, screenToFloor, translateTargets } from '../src/tools/geometry';
import { matchCandidates } from '../src/tools/match';
import { moveItem, placeAsset, removeItem } from '../src/tools/modify';
import { compose, defaultCamera, executeCameraPath, parseRoomSize, parseWallPrefs, sceneRecord } from '../src/tools/runtime';
import { validateStyle, validateTargets, parseJson } from '../server/model';
import { extractFootprints as ef } from '../src/tools/geometry';
import { overlaps } from '../src/tools/geometry';

describe('tool_1 extract', () => {
  it('gives one footprint per item with rotated bbox', () => {
    const fps = extractFootprints(SAMPLE_LAYOUT, SAMPLE_ASSETS);
    expect(fps).toHaveLength(SAMPLE_LAYOUT.items.length);
    const arm = fps.find((f) => f.itemId === 's-arm')!;
    const a = assetById('scandinavian-armchair')!;
    expect(Math.round(arm.bbox.w)).toBe(a.depth); // rotated 270
  });
});

describe('tool_2 match', () => {
  it('returns only the labelled style, missing categories that fit first', () => {
    const c = matchCandidates(extractFootprints(SAMPLE_LAYOUT, SAMPLE_ASSETS), SAMPLE_LAYOUT, 'industrial', CATALOG);
    expect(c.every((x) => x.asset.style === 'industrial')).toBe(true);
    expect(c[0].score).toBeGreaterThanOrEqual(c[c.length - 1].score);
  });
});

describe('tool_3 modify', () => {
  it('places, moves (clamped) and removes', () => {
    const lamp = assetById('modern-lamp')!;
    const r1 = placeAsset(SAMPLE_LAYOUT, SAMPLE_ASSETS, lamp, { x: 100, y: 100, rotation: 0 });
    expect(r1.assets.some((a) => a.id === lamp.id)).toBe(true);
    const id = r1.layout.items[r1.layout.items.length - 1].id;
    const r2 = moveItem(r1.layout, r1.assets, id, { x: -500, y: 9999, rotation: 450 });
    const it = r2.layout.items.find((i) => i.id === id)!;
    expect(it.x).toBe(lamp.width / 2);
    expect(it.y).toBe(SAMPLE_LAYOUT.room.depth - lamp.depth / 2);
    expect(it.rotation).toBe(90);
    const r3 = removeItem(r2.layout, r2.assets, id);
    expect(r3.assets.some((a) => a.id === lamp.id)).toBe(false);
  });
});

describe('camera geometry', () => {
  it('screenToFloor inverts projectPoint', () => {
    const cam = defaultCamera(SAMPLE_LAYOUT);
    const view = { width: 760, height: 470 };
    const p = projectPoint(cam, view, [200, 0, 150])!;
    const back = screenToFloor(cam, view, p.x, p.y)!;
    expect(back.x).toBeCloseTo(200, 3);
    expect(back.y).toBeCloseTo(150, 3);
  });
  it('tool_1 translate clamps into the room', () => {
    const cam = defaultCamera(SAMPLE_LAYOUT);
    const t = translateTargets([{ x: 380, y: 300, kind: 'waypoint' }], cam, { width: 760, height: 470 }, SAMPLE_LAYOUT);
    expect(t[0].x).toBeGreaterThanOrEqual(30);
    expect(t[0].y).toBeLessThanOrEqual(SAMPLE_LAYOUT.room.depth - 30);
  });
  it('tool_4 execute ends at the last waypoint facing the look target', () => {
    const cam = defaultCamera(SAMPLE_LAYOUT);
    const { frames } = executeCameraPath(cam, [{ x: 100, y: 200, kind: 'waypoint' }, { x: 100, y: 0, kind: 'look' }]);
    const last = frames[frames.length - 1];
    expect(last.x).toBeCloseTo(100); expect(last.y).toBeCloseTo(200);
    expect(last.yaw).toBeCloseTo(-Math.PI / 2, 2);
  });
  it('tool_4 translate records visible objects', () => {
    const rec = sceneRecord(SAMPLE_LAYOUT, SAMPLE_ASSETS, defaultCamera(SAMPLE_LAYOUT), { width: 760, height: 470 });
    expect(rec.objects.some((o) => o.screenBox)).toBe(true);
  });
});

describe('tool_4 compose', () => {
  it('parses sizes and walls', () => {
    expect(parseRoomSize('a 5 x 4 m studio')).toEqual({ width: 500, depth: 400 });
    expect(parseRoomSize('450 by 380 cm')).toEqual({ width: 450, depth: 380 });
    expect(parseWallPrefs('bed against the north wall, desk on the left wall', ['bed', 'desk'])).toEqual({ bed: 'north', desk: 'west' });
  });
  it('lays out picks inside the room without overlaps', () => {
    const ids = ['modern-bed', 'modern-desk', 'modern-chair', 'modern-wardrobe', 'modern-dining-table', 'modern-chair', 'modern-chair', 'modern-plant'];
    const picks = ids.map((i) => assetById(i)!);
    const zones = ['sleeping', 'work', 'work', 'storage', 'dining', 'dining', 'dining', 'decor'] as const;
    const r = compose(picks, [...zones], 'A 6 x 5 m room, bed on the north wall');
    expect(r.layout.room).toEqual({ width: 600, depth: 500 });
    const fps = ef(r.layout, r.assets);
    for (const f of fps) {
      expect(f.bbox.x).toBeGreaterThanOrEqual(-0.01);
      expect(f.bbox.x + f.bbox.w).toBeLessThanOrEqual(600.01);
    }
    for (let i = 0; i < fps.length; i++) for (let j = i + 1; j < fps.length; j++) expect(overlaps(fps[i].bbox, fps[j].bbox)).toBe(false);
    const bed = r.layout.items.find((i) => i.assetId === 'modern-bed')!;
    expect(bed.y).toBeLessThan(150);
  });
});

describe('model output validation', () => {
  it('accepts only known style labels', () => {
    expect(validateStyle(parseJson('```json\n{"style":"Bohemian","reason":"x"}\n```')).style).toBe('bohemian');
    expect(() => validateStyle({ style: 'art deco' })).toThrow();
  });
  it('clamps targets and drops unknown objects', () => {
    const rec = sceneRecord(SAMPLE_LAYOUT, SAMPLE_ASSETS, defaultCamera(SAMPLE_LAYOUT), { width: 760, height: 470 });
    const v = validateTargets({ targets: [{ x: 9000, y: 10, kind: 'look', objectId: 'nope' }, { x: 'a' }] }, rec);
    expect(v.targets).toEqual([{ x: 760, y: 10, kind: 'look', objectId: undefined }]);
  });
});
