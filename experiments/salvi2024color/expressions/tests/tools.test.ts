import { describe, expect, it } from 'vitest';
import { deltaE2000, gamutMap, hexToLab, inGamut, labToHex, rgbToLab } from '../src/color/convert';
import { curveToColormap } from '../src/color/colormap';
import { sampleCurve } from '../src/color/curve';
import { generateColorOptions } from '../src/tools/colorOptions';
import { evaluate } from '../src/tools/evaluate';
import { exportControlPoints, formatExport } from '../src/tools/export';
import { generateCandidates } from '../src/tools/generate';
import { generatePrefCurve, normalizePreferences } from '../src/tools/preferences';
import { applyPreferences, colorToPreference, curveToPreferences, rebuildFromPreferences } from '../src/tools/refine';
import { SAMPLE_FIELDS, parseFieldCsv } from '../src/tools/sampleField';
import type { Settings } from '../src/types';

const settings: Settings = {
  kind: 'sequential',
  lightnessMin: 20,
  lightnessMax: 95,
  direction: 'dark-to-light',
  monotonicLightness: true,
  cvdSafe: true,
  numControlPoints: 7,
  numCandidates: 4,
  seed: 3,
};

describe('colour conversions', () => {
  it('round-trips hex through Lab', () => {
    for (const hex of ['#000000', '#ffffff', '#2a6fdb', '#ff8800']) expect(labToHex(hexToLab(hex))).toBe(hex);
  });
  it('matches CIEDE2000 reference pair (Sharma et al. #1)', () => {
    expect(deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 3);
  });
  it('gamut-maps out-of-gamut colours', () => {
    expect(inGamut([50, 120, 0])).toBe(false);
    expect(inGamut(gamutMap([50, 120, 0]))).toBe(true);
  });
});

describe('process 1–2: preferences', () => {
  it('normalises and interpolates through preferences', () => {
    const prefs = normalizePreferences([
      { id: 'b', position: 1.2, lab: hexToLab('#ffffcc'), hex: '#ffffcc' },
      { id: 'a', position: 0, lab: hexToLab('#08306b'), hex: '#08306b' },
    ]);
    expect(prefs.map((p) => p.id)).toEqual(['a', 'b']);
    expect(prefs[1].position).toBe(1);
    const curve = generatePrefCurve(settings, prefs)!;
    const cm = curveToColormap(curve);
    expect(cm.colors).toHaveLength(256);
    expect(labToHex(rgbToLab(cm.colors[0]))).toBe('#08306b');
  });
  it('extends a single preference across the lightness range', () => {
    const curve = generatePrefCurve(settings, [{ id: 'x', position: 0.5, lab: hexToLab('#cc3333'), hex: '#cc3333' }])!;
    expect(curve.points).toHaveLength(3);
  });
});

describe('process 3: candidates', () => {
  const cands = generateCandidates(settings);
  it('generates the requested number of in-gamut, monotonic candidates', () => {
    expect(cands).toHaveLength(4);
    for (const c of cands) {
      const L = sampleCurve(c, 50).map((l) => l[0]);
      for (let i = 1; i < L.length; i++) expect(L[i]).toBeGreaterThanOrEqual(L[i - 1] - 0.5);
      expect(c.points.every((p) => inGamut([p.L, p.a, p.b]))).toBe(true);
    }
  });
  it('is deterministic for a seed', () => {
    expect(generateCandidates(settings)[0].points).toEqual(cands[0].points);
  });
  it('supports diverging maps', () => {
    const d = generateCandidates({ ...settings, kind: 'diverging', numCandidates: 2 });
    expect(d).toHaveLength(2);
    const L = sampleCurve(d[0], 11).map((l) => l[0]);
    expect(L[5]).toBeGreaterThan(L[0]);
    expect(L[5]).toBeGreaterThan(L[10]);
  });
});

describe('process 4–5: refinement', () => {
  const curve = generateCandidates(settings)[0];
  it('pins a chosen colour and passes through it', () => {
    const opts = generateColorOptions(curve, 0.4);
    expect(opts.length).toBeGreaterThan(10);
    const prefs = colorToPreference([], 0.4, opts[0]);
    const curve2 = applyPreferences(settings, curve, prefs);
    const pt = curve2.points.find((p) => Math.abs(p.t - 0.4) < 1e-9)!;
    expect(deltaE2000([pt.L, pt.a, pt.b], opts[0].lab)).toBeLessThan(0.5);
  });
  it('re-applies monotonic lightness around a dragged point', () => {
    const edited = { ...curve, points: curve.points.map((p, i) => (i === 3 ? { ...p, L: 10 } : p)) };
    const prefs4 = curveToPreferences(edited, [], 3);
    const curve4 = rebuildFromPreferences(settings, prefs4);
    const L = curve4.points.map((p) => p.L);
    expect(L[3]).toBeCloseTo(10, 0);
    for (let i = 1; i < L.length; i++) expect(L[i]).toBeGreaterThanOrEqual(L[i - 1] - 1e-6);
  });
});

describe('process 6: evaluation and export', () => {
  const curve = generateCandidates(settings)[0];
  const cm = curveToColormap(curve);
  it('computes metrics on a sample field', () => {
    const m = evaluate(settings, curve, cm, SAMPLE_FIELDS['Gaussian peaks']());
    expect(m.uniformity).toBeGreaterThan(0.5);
    expect(m.lightnessMonotonicity).toBeGreaterThan(0.95);
    expect(m.fieldFaithfulness).toBeGreaterThan(0.5);
    expect(m.stepDeltaE).toHaveLength(63);
  });
  it('exports RGB control points', () => {
    const pts = exportControlPoints(curve, { format: 'csv', count: 5, range: '0-255', name: 'x' });
    expect(pts).toHaveLength(5);
    expect(pts[4].t).toBe(1);
    const f = formatExport(pts, { format: 'csv', count: 5, range: '0-255', name: 'x' });
    expect(f.text.split('\n')[0]).toBe('t,r,g,b');
  });
  it('parses an uploaded CSV field', () => {
    const f = parseFieldCsv('f', '1,2,3\n4,5,6\n');
    expect(f.width).toBe(3);
    expect(f.values[5]).toBe(1);
  });
});
