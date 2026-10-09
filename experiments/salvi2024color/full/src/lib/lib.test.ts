import { describe, expect, it } from 'vitest';
import { deltaE2000, hexToLab, labToHex, rgbToLab, labToRgb, simulateCvd } from './color';
import { renderColormap } from './colormap';
import { generateFromPreferences, ideate, reoptimize } from './optimizer';
import { evaluate } from './metrics';
import { colorOptions, editsToPreferences, optionToPreference } from './adjust';
import { serialise, toRgbControlPoints } from './export';
import { parseFieldCsv } from './fields';
import { DEFAULT_SETTINGS, type Preference } from '../types';

const settings = { ...DEFAULT_SETTINGS, iterations: 1500, suggestions: 3 };

describe('color', () => {
  it('round-trips sRGB through Lab', () => {
    for (const hex of ['#000000', '#ffffff', '#3366cc', '#e0a020']) expect(labToHex(hexToLab(hex))).toBe(hex);
  });
  it('matches CIEDE2000 reference pair (Sharma et al. #1)', () => {
    expect(deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 3);
  });
  it('keeps grays gray under CVD simulation', () => {
    const g = simulateCvd([0.5, 0.5, 0.5], 'deutan');
    expect(Math.abs(rgbToLab(g)[1])).toBeLessThan(2);
    expect(labToRgb([50, 0, 0])[0]).toBeGreaterThan(0.4);
  });
});

describe('optimizer', () => {
  const prefs: Preference[] = [
    { id: 'a', color: '#1b3a8c', position: 0.15, extent: 0.2 },
    { id: 'b', color: '#f2d45c', position: 0.85, extent: 0.2 },
  ];
  it('P1 generate follows preferences and lightness profile', () => {
    const curve = generateFromPreferences({ settings, preferences: prefs, seed: 1 });
    expect(curve.points).toHaveLength(settings.controlPoints);
    const cm = renderColormap(curve);
    expect(cm.hex).toHaveLength(256);
    const m = evaluate(curve);
    expect(m.lightnessMonotonicity).toBeGreaterThan(0.9);
    expect(deltaE2000(hexToLab(cm.hex[38]), hexToLab(prefs[0].color))).toBeLessThan(20);
    expect(deltaE2000(hexToLab(cm.hex[217]), hexToLab(prefs[1].color))).toBeLessThan(20);
  });
  it('P2 modify stays close to the previous curve', () => {
    const prev = generateFromPreferences({ settings, preferences: prefs, seed: 2 });
    const next = reoptimize({ settings, preferences: prefs, seed: 3, previous: prev, preserveWeight: 0.6 });
    const d = prev.points.reduce((s, p, i) => s + deltaE2000([p.L, p.a, p.b], [next.points[i].L, next.points[i].a, next.points[i].b]), 0) / prev.points.length;
    expect(d).toBeLessThan(15);
  });
  it('P3 ideate gives distinct candidates', () => {
    const cands = ideate({ settings, seed: 5 });
    expect(cands).toHaveLength(3);
    const mids = cands.map((c) => renderColormap(c).hex[128]);
    expect(new Set(mids).size).toBe(3);
  });
});

describe('adjust / export / fields', () => {
  const curve = generateFromPreferences({ settings, preferences: [], seed: 9 });
  it('P4 options and translation', () => {
    const opts = colorOptions(curve, 0.5);
    expect(opts).toHaveLength(6);
    const shelf = optionToPreference(opts[0], 0.5, []);
    expect(shelf[0].position).toBe(0.5);
    expect(optionToPreference(opts[1], 0.52, shelf)).toHaveLength(1);
  });
  it('P5 edits become preferences', () => {
    expect(editsToPreferences(curve, [0, 3], [])).toHaveLength(2);
  });
  it('P6 export', () => {
    const rows = toRgbControlPoints(curve, { format: 'csv', points: 'control', range: '0-255' });
    expect(rows).toHaveLength(curve.points.length);
    expect(serialise(rows, { format: 'csv', points: 'control', range: '0-255' }).text.split('\n')[0]).toBe('t,r,g,b');
    expect(toRgbControlPoints(curve, { format: 'json', points: 16, range: '0-1' })).toHaveLength(16);
  });
  it('parses CSV fields', () => {
    const f = parseFieldCsv('x', '1,2,3\n4,5,6');
    expect(f.width).toBe(3);
    expect(f.values[5]).toBe(1);
    expect(() => parseFieldCsv('x', 'a,b')).toThrow();
  });
});
