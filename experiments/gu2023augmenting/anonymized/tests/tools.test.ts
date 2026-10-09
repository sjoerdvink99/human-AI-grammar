import { describe, expect, it } from 'vitest';
import { allWindows, composeTable, describeRegions, rankRegions, regionBBox, selectRegions } from '../shared/tools.ts';
import { DEFAULT_CRITERIA, FEATURE_NAMES, Tile } from '../shared/types.ts';
import { extractJson } from '../server/model.ts';

const grid = 4;
const tiles: Tile[] = [];
for (let r = 0; r < grid; r++) for (let c = 0; c < grid; c++) tiles.push({ id: `t_${r}_${c}`, row: r, col: c, bbox: { x: 0, y: 0, w: 1, h: 1 }, url: '' });
const feats = tiles.map((t) => ({ tileId: t.id, values: Object.fromEntries(FEATURE_NAMES.map((f) => [f, t.row === 0 ? 0.9 : 0.1])) as any }));
const scores = tiles.map((t) => ({ tileId: t.id, interest: 0.5, reason: 'r' }));
// hot spot in the top-right corner
const prios = tiles.map((t) => ({ tileId: t.id, priority: t.row <= 1 && t.col >= 2 ? 0.9 : 0.1 }));
const table = composeTable(tiles, feats, scores, prios);

describe('tool steps', () => {
  it('composes one row per tile', () => {
    expect(table).toHaveLength(16);
    expect(table[0].features.irregularity).toBe(0.9);
  });
  it('enumerates windows per level', () => {
    expect(allWindows('coarse', 4)).toHaveLength(4);
    expect(allWindows('medium', 4)).toHaveLength(9);
    expect(allWindows('fine', 4)).toHaveLength(16);
  });
  it('selects a nested hierarchy and ranks it', () => {
    const set = selectRegions(table, grid, DEFAULT_CRITERIA, 1);
    expect(set.coarse.length).toBeGreaterThan(0);
    expect(set.medium[0].id).toBe('medium_0_2');
    for (const m of set.medium) expect(set.coarse.some((c) => c.id === m.parentId)).toBe(true);
    for (const f of set.fine) expect(set.medium.some((m) => m.id === f.parentId)).toBe(true);
    const ranks = rankRegions(set);
    expect(ranks.find((r) => r.regionId === 'medium_0_2')?.rank).toBe(1);
  });
  it('honours the human criteria (r21)', () => {
    const strict = selectRegions(table, grid, { minScore: 0.95, topK: 1, minFeature: null }, 2);
    expect(strict.coarse).toHaveLength(1); // best window kept as fallback
    expect(strict.coarse[0].id).toBe('coarse_0_1');
    const feat = selectRegions(table, grid, { minScore: 0, topK: 4, minFeature: { feature: 'irregularity', value: 0.8 } }, 2);
    for (const c of feat.coarse) expect(c.row).toBe(0);
  });
  it('describes every window', () => {
    const d = describeRegions(table, grid);
    expect(d).toHaveLength(4 + 9 + 16);
    expect(d.find((x) => x.regionId === 'fine_0_3')!.text).toMatch(/top-right/);
  });
  it('computes pixel boxes', () => {
    expect(regionBBox({ row: 1, col: 1, span: 2 }, 4, 400, 200)).toEqual({ x: 100, y: 50, w: 200, h: 100 });
  });
  it('extracts JSON from model text', () => {
    expect(extractJson('Here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});
