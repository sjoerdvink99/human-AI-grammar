import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeCriteria, recommend, thresholdFor } from '../shared/recommend';
import { DEFAULT_SETTINGS, type MitosisDetection, type Tile, type TileAnalysis } from '../shared/types';
import { confidenceLevel } from '../server/evidence';

const tiles: Tile[] = [];
for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) tiles.push({ id: `c${c}r${r}`, col: c, row: r, x: c * 512, y: r * 512, w: 512, h: 512 });
const analyses: TileAnalysis[] = tiles.map((t, i) => ({ tileId: t.id, cellCount: 100 + i * 10, proliferation: (i % 4) / 4, tissue: t.id !== 'c3r2' }));
const mitosis: MitosisDetection[] = [
  { id: 'a', tileId: 'c0r0', x: 100, y: 100, probability: 0.9 },
  { id: 'b', tileId: 'c0r0', x: 200, y: 200, probability: 0.3 },
  { id: 'c', tileId: 'c2r1', x: 1100, y: 600, probability: 0.8 },
];
const criteria = composeCriteria(tiles, analyses, mitosis);

test('compose builds one criteria row per tile', () => {
  assert.equal(criteria.length, tiles.length);
  assert.deepEqual(criteria.find((c) => c.tileId === 'c0r0')!.mitosisProbabilities, [0.9, 0.3]);
});

test('sensitivity controls which cells are recommended', () => {
  assert.equal(recommend(criteria, tiles, mitosis, DEFAULT_SETTINGS).cells.length, 2);
  assert.equal(recommend(criteria, tiles, mitosis, { ...DEFAULT_SETTINGS, sensitivity: 1 }).cells.length, 3);
  assert.ok(thresholdFor({ ...DEFAULT_SETTINGS, sensitivity: 0 }) > thresholdFor(DEFAULT_SETTINGS));
});

test('local regions do not overlap and ranks are 1..n by score', () => {
  const rec = recommend(criteria, tiles, mitosis, DEFAULT_SETTINGS);
  for (const a of rec.local)
    for (const b of rec.local) if (a !== b) assert.ok(!(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
  assert.deepEqual(rec.hpf.map((h) => h.rank), rec.hpf.map((_, i) => i + 1));
  for (let i = 1; i < rec.hpf.length; i++) assert.ok(rec.hpf[i - 1].score >= rec.hpf[i].score);
  assert.ok(rec.hpf.every((h) => h.explanation.length > 0));
  assert.ok(!rec.hpf.some((h) => h.tileIds[0] === 'c3r2'), 'non-tissue tile excluded');
});

test('weights change the ranking', () => {
  const mit = recommend(criteria, tiles, mitosis, { wCells: 0, wProlif: 0, wMitosis: 1, sensitivity: 0.5 });
  const cells = recommend(criteria, tiles, mitosis, { wCells: 1, wProlif: 0, wMitosis: 0, sensitivity: 0.5 });
  assert.equal(mit.hpf[0].tileIds[0], 'c0r0');
  assert.equal(cells.hpf[0].tileIds[0], 'c2r2');
});

test('confidence level', () => {
  assert.equal(confidenceLevel(0.95), 'high');
  assert.equal(confidenceLevel(0.25), 'medium');
  assert.equal(confidenceLevel(0.55), 'low');
});
