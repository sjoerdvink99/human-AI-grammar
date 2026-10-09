import { describe, expect, it } from 'vitest';
import { extractPlanes, planeAt } from '../src/tools/planes.ts';
import { matchProxies } from '../src/tools/match.ts';
import { boxesToPoses } from '../src/tools/poses.ts';
import { executeTurn, translateScene } from '../src/tools/engine.ts';
import { composeLibrary } from '../src/tools/compose.ts';
import { DEFAULT_PROXY_LIBRARY } from '../src/assets/library.ts';
import { POLY_ASSETS } from '../src/assets/poly.ts';
import { validateBoxes } from '../server/steps.ts';
import { parseJsonObject } from '../server/model.ts';

function image(w: number, h: number, paint: (x: number, y: number) => [number, number, number]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = paint(x, y);
      data.set([r, g, b, 255], (y * w + x) * 4);
    }
  return { data, width: w, height: h };
}

describe('tool_1 extract (planes)', () => {
  it('finds wall, floor and a table top as separate planes', () => {
    const px = image(160, 120, (x, y) => {
      if (y >= 66 && y < 72 && x >= 50 && x < 110) return [160, 110, 60]; // table top
      return y < 72 ? [220, 215, 200] : [140, 110, 80];
    });
    const planes = extractPlanes(px);
    expect(planes.length).toBe(3);
    const table = planeAt(planes, 0.5, 0.575)!;
    expect(table.orientation).toBe('horizontal');
    expect(table.bbox.w).toBeCloseTo(60 / 160, 1);
  });
});

describe('tool_2 match', () => {
  it('recommends proxies whose fits include the class', () => {
    const recs = matchProxies('chair', DEFAULT_PROXY_LIBRARY);
    expect(recs[0].id).toBe('throne');
    expect(recs.every((r) => r.fits.includes('chair') || r.fits.includes('other'))).toBe(true);
  });
});

describe('P3 pipeline', () => {
  it('tracks objects, moves anchored proxies and collects on touch', () => {
    const scene = { version: 1, placements: [{ uid: 'u1', assetId: 'coins', planeId: 'plane_1', x: 0.5, y: 0.5, scale: 0.1, rotation: 0 }] };
    let gs = translateScene(scene, DEFAULT_PROXY_LIBRARY);
    let n = 0;
    const id = () => `obj_${++n}`;
    const poses1 = boxesToPoses([{ label: 'box', x: 0.4, y: 0.4, w: 0.2, h: 0.2 }], gs.tracks, id);
    gs = executeTurn(gs, { x: 0.9, y: 0.9, t: 0 }, poses1, 4 / 3);
    expect(gs.entities[0].anchorTrackId).toBe('obj_1');
    const poses2 = boxesToPoses([{ label: 'box', x: 0.5, y: 0.4, w: 0.2, h: 0.2 }], gs.tracks, id);
    expect(poses2[0].trackId).toBe('obj_1');
    expect(poses2[0].dx).toBeCloseTo(0.1);
    gs = executeTurn(gs, { x: 0.6, y: 0.5, t: 1 }, poses2, 4 / 3);
    expect(gs.score).toBe(10);
    expect(gs.status).toBe('won');
  });
});

describe('tool_4 compose', () => {
  it('builds a themed library and sandbox scene', () => {
    const lib = composeLibrary([POLY_ASSETS[0], POLY_ASSETS[1]], ['floor', 'door'], 'Space station');
    expect(lib.assets.map((a) => a.fits[0])).toEqual(['floor', 'door']);
    expect(lib.assets[1].behaviour).toBe('goal');
    expect(lib.sandbox.scene.placements).toHaveLength(2);
    expect(lib.sandbox.palette.wall).toBe('#1f2340');
  });
});

describe('model output validation', () => {
  it('clamps and drops bad boxes', () => {
    expect(validateBoxes([{ label: 'a', x: 0.9, y: 0.1, w: 0.5, h: 0.2 }, { x: 'q' }, { label: 'tiny', x: 0, y: 0, w: 0.001, h: 0.5 }])).toEqual([
      { label: 'a', x: 0.9, y: 0.1, w: 0.09999999999999998, h: 0.2 },
    ]);
  });
  it('parses fenced JSON', () => {
    expect(parseJsonObject('Here:\n```json\n{"class":"table"}\n```')).toEqual({ class: 'table' });
  });
});
