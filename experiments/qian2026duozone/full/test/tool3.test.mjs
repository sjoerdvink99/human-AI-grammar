import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCostMatrix, composeAssignmentPrompt, repairAssignments, optimizeZones, listCells } from '../src/tool3.mjs';
import { ZONE_TEMPLATES, DEFAULT_CONSTRAINTS, clone, intersects, cellRect } from '../public/js/catalog.js';

const mk = (id, tpl, x, y) => {
  const t = ZONE_TEMPLATES.find((z) => z.id === tpl);
  return { id, kind: 'recommendation', templateId: tpl, x, y, w: t.w, h: t.h, cells: clone(t.cells) };
};
const zones = [mk('za', 'mainSide', 95, 45), mk('zb', 'columns2', 10, 20)];
const apps = ['code', 'terminal', 'browser', 'chat', 'music', 'email'];
const relevance = [0.95, 0.8, 0.7, 0.5, 0.2, 0.1];
const logs = [{ app: 'code', launches: 10, minutes: 300, lastCell: 'center' }];

test('cost matrix has one row per app and one column per cell', () => {
  const cm = computeCostMatrix({ zones, apps, relevance, logs });
  assert.equal(cm.rows.length, apps.length);
  assert.equal(cm.cells.length, 5);
  assert.ok(cm.rows.flat().every((v) => Number.isFinite(v) && v >= 0));
});

test('central cells are cheaper for relevant apps', () => {
  const cm = computeCostMatrix({ zones, apps, relevance, logs });
  const central = cm.cells.indexOf('za/c1');
  const far = cm.cells.indexOf('zb/c1');
  assert.ok(cm.rows[0][central] < cm.rows[0][far]);
});

test('assignment prompt contains cells, apps and costs', () => {
  const cm = computeCostMatrix({ zones, apps, relevance, logs });
  const p = composeAssignmentPrompt({ zones, apps, relevance, costMatrix: cm });
  for (const c of cm.cells) assert.ok(p.includes(c));
  for (const a of apps) assert.ok(p.includes(a));
});

test('repair drops invalid model output and fills empty cells', () => {
  const cm = computeCostMatrix({ zones, apps, relevance, logs });
  const cells = listCells(zones).map((c) => c.key);
  const raw = { assignments: [
    { cell: 'za/c1', app: 'code' }, { cell: 'za/c1', app: 'browser' }, { cell: 'nope', app: 'chat' },
    { cell: 'za/c2', app: 'photo' }, { cell: 'zb/c1', app: 'code' },
  ] };
  const { assignments, issues } = repairAssignments(raw, { cells, apps, costMatrix: cm });
  assert.equal(assignments['za/c1'], 'code');
  assert.equal(Object.keys(assignments).length, 5);
  assert.equal(new Set(Object.values(assignments)).size, 5);
  assert.ok(Object.values(assignments).every((a) => apps.includes(a)));
  assert.ok(issues.length >= 4);
});

test('optimizer keeps zones in space, non-overlapping, and cells above minimum size', () => {
  const overlapping = [mk('za', 'mainSide', 90, 40), mk('zb', 'columns2', 100, 50)];
  const assignments = { 'za/c1': 'code', 'za/c2': 'terminal', 'za/c3': 'chat', 'zb/c1': 'browser', 'zb/c2': 'music' };
  const out = optimizeZones({ zones: overlapping, assignments, apps, relevance, constraints: DEFAULT_CONSTRAINTS });
  assert.equal(out.length, 2);
  assert.ok(!intersects(out[0], out[1]));
  for (const z of out) {
    assert.ok(z.x >= 0 && z.y >= 0 && z.x + z.w <= 320 && z.y + z.h <= 170);
    for (const c of z.cells) {
      const r = cellRect(z, c);
      assert.ok(r.w >= DEFAULT_CONSTRAINTS.minCellW - 3, `cell w ${r.w}`);
      assert.ok(r.h >= DEFAULT_CONSTRAINTS.minCellH - 3, `cell h ${r.h}`);
    }
    const sumW = z.cells.filter((c) => c.ry === 0).reduce((s, c) => s + c.rw, 0);
    assert.ok(Math.abs(sumW - 1) < 0.01);
  }
  // most relevant app gets the larger cell
  const za = out.find((z) => z.id === 'za');
  assert.ok(za.cells[0].rw > 0.5);
});

test('optimizer keeps proposals clear of obstacles (arrangement zones, clear areas)', () => {
  const z = [mk('za', 'columns2', 100, 50)];
  const obstacles = [{ x: 120, y: 60, w: 60, h: 40 }];
  const out = optimizeZones({ zones: z, assignments: { 'za/c1': 'code', 'za/c2': 'chat' }, apps, relevance, obstacles });
  assert.ok(!intersects(out[0], obstacles[0]));
});

test('no-overlap wins over reach when both cannot hold', () => {
  const z = [mk('za', 'mainSide', 85, 75)];
  const obstacles = [{ x: 45, y: 43, w: 110, h: 55 }, { x: 70, y: 0, w: 25, h: 40 }];
  const out = optimizeZones({ zones: z, assignments: { 'za/c1': 'docs', 'za/c2': 'browser', 'za/c3': 'email' }, apps: ['docs', 'browser', 'email'], relevance: [1, 0.9, 0.8], obstacles });
  for (const o of obstacles) assert.ok(!intersects(out[0], o));
});
