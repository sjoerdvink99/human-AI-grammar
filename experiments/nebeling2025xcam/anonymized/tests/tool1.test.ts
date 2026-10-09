import { describe, expect, it } from 'vitest';
import { initialViewSpec, makeBookmarks, makeFeatures, makeReadings, makeTerrain } from '../src/data/terrain';
import {
  applyCommand, applySettings, assignScores, executeNavigation, extractCommand, extractContours,
  focusRegion, modifyRegistration, queryBookmarks, refineBookmarks, selectBest, selectReading,
  selectRegionAt, zoomToSelection, highestCell,
} from '../src/tools/tool1';

const t = makeTerrain();
const spec = initialViewSpec(t);

describe('P1 applySettings', () => {
  it('copies form values and clamps zoom', () => {
    const s = applySettings(spec, { zoom: 99, colormap: 'viridis', hillshade: false, contours: true, showSites: false, exaggeration: 3 });
    expect(s.zoom).toBe(16);
    expect(s.colormap).toBe('viridis');
    expect(s.contours).toBe(true);
  });
});

describe('P2 zoomToSelection', () => {
  it('centres on the brushed rect', () => {
    const s = zoomToSelection(t, spec, { x0: 100, y0: 50, x1: 40, y1: 10 });
    expect(s.cx).toBe(70);
    expect(s.cy).toBe(30);
    expect(s.zoom).toBeGreaterThan(1);
    expect(s.highlight?.bbox.x0).toBe(40);
  });
});

describe('P3 selectRegionAt', () => {
  it('grows a peak region from the highest cell containing only that cell level', () => {
    const h = highestCell(t);
    const r = selectRegionAt(t, h)!;
    expect(r.kind).toBe('peak');
    expect(r.cells).toBe(1);
  });
  it('returns null outside the terrain', () => {
    expect(selectRegionAt(t, { x: -5, y: 3 })).toBeNull();
  });
  it('region cells all satisfy the threshold', () => {
    const r = selectRegionAt(t, { x: 60, y: 60 })!;
    for (let i = 0; i < r.mask.length; i++) if (r.mask[i]) {
      if (r.kind === 'peak') expect(t.elevation[i]).toBeGreaterThanOrEqual(r.seedElev);
      else expect(t.elevation[i]).toBeLessThanOrEqual(r.seedElev);
    }
    const s = focusRegion(t, spec, r);
    expect(s.highlight?.mask).toBe(r.mask);
  });
});

describe('P4 extractCommand / applyCommand', () => {
  it.each([
    ['zoom in please', 'zoom-in'],
    ['Zoom out three times', 'zoom-out'],
    ['pan north', 'pan'],
    ['go to Harrow', 'go-to-site'],
    ['show me the highest peak', 'go-to-highest'],
    ['use viridis colours', 'set-colormap'],
    ['hide the contours', 'toggle-layer'],
    ['reset', 'reset'],
  ])('%s → %s', (text, action) => {
    expect(extractCommand(text, t)?.action).toBe(action);
  });
  it('returns null on gibberish', () => {
    expect(extractCommand('banana', t)).toBeNull();
  });
  it('applies zoom amounts', () => {
    const c = extractCommand('zoom in 3', t)!;
    expect(applyCommand(t, spec, c, spec).zoom).toBe(3);
    const off = extractCommand('turn off hillshade', t)!;
    expect(applyCommand(t, spec, off, spec).hillshade).toBe(false);
  });
});

describe('P5 executeNavigation', () => {
  it('keeps the wheel anchor fixed', () => {
    const s = executeNavigation(t, spec, { dx: 0, dy: 0, zoomFactor: 2, anchorX: 50, anchorY: 50 });
    expect(s.zoom).toBe(2);
    // anchor offset from centre halves
    expect(s.cx).toBeCloseTo(50 + (spec.cx - 50) / 2);
  });
});

describe('P6 selectReading', () => {
  it('picks the max', () => {
    const r = makeReadings(t);
    const sel = selectReading(r, 'max')!;
    expect(sel.value).toBe(Math.max(...r.map((x) => x.value)));
  });
});

describe('P7 assign/select/refine', () => {
  it('scores, refines and keeps all bookmarks', () => {
    const b = makeBookmarks(t);
    const f = makeFeatures(t);
    const scores = assignScores(t, b, f);
    expect(scores).toHaveLength(b.length);
    const best = selectBest(scores, 'x')!;
    const b2 = refineBookmarks(t, b, best, scores, f);
    expect(b2).toHaveLength(b.length);
    expect(b2.find((x) => x.id === best.bookmarkId)?.refined).toBe(true);
    expect(b2.every((x) => typeof x.score === 'number')).toBe(true);
  });
});

describe('P9 queryBookmarks', () => {
  it('filters by name and zoom', () => {
    const b = makeBookmarks(t);
    expect(queryBookmarks(t, b, { text: 'north', mustContainSiteId: '', minZoom: 0 })?.bookmarkId).toMatch(/b2|b3/);
    expect(queryBookmarks(t, b, { text: 'zzz', mustContainSiteId: '', minZoom: 0 })).toBeNull();
    expect(queryBookmarks(t, b, { text: '', mustContainSiteId: '', minZoom: 3 })?.bookmarkId).toBe('b6');
  });
});

describe('P11 extractContours', () => {
  it('produces segments at each level', () => {
    const c = extractContours(t, 200);
    expect(c.levels.length).toBeGreaterThan(5);
    expect(c.segments.length).toBeGreaterThan(100);
  });
});

describe('P12 modifyRegistration', () => {
  it('recovers a known affine transform', () => {
    const f = (u: number, v: number) => ({ x: 0.5 * u - 0.2 * v + 10, y: 0.3 * u + 0.8 * v - 5 });
    const pts = [[0, 0], [100, 0], [0, 100], [50, 70]].map(([u, v]) => ({ img: { x: u, y: v }, terrain: f(u, v) }));
    const r = modifyRegistration(pts)!;
    expect(r.a).toBeCloseTo(0.5);
    expect(r.b).toBeCloseTo(-0.2);
    expect(r.c).toBeCloseTo(10);
    expect(r.e).toBeCloseTo(0.8);
    expect(r.residual).toBeLessThan(1e-6);
  });
  it('needs three points', () => {
    expect(modifyRegistration([])).toBeNull();
  });
});
