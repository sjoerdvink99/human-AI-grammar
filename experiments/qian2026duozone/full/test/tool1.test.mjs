import test from 'node:test';
import assert from 'node:assert/strict';
import { intersects, cellRect } from '../public/js/catalog.js';

// tool1_spatial.js imports state.js, which reads localStorage at import time.
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const T1 = await import('../public/js/tool1_spatial.js');
const { makeWindow } = await import('../public/js/state.js');

test('a dropped window snaps into the cell under the pointer and moves with its zone', () => {
  const z = T1.zoneFromTemplate('columns2', 'arrangement', 160, 80);
  const w = makeWindow('code');
  const scene = { zones: [z], windows: [w], occlusion: [] };
  const r = cellRect(z, z.cells[1]);
  T1.snapWindow(scene, w, { x: r.x + 5, y: r.y + 5 }, { ...w });
  assert.equal(w.cellId, 'c2');
  assert.equal(w.w, r.w);
  T1.moveZone(scene, z, z.x + 10, z.y + 5);
  assert.equal(w.x, cellRect(z, z.cells[1]).x);
});

test('dropping on an occupied cell swaps the windows', () => {
  const z = T1.zoneFromTemplate('columns2', 'arrangement', 160, 80);
  const a = makeWindow('code');
  const b = makeWindow('browser');
  const scene = { zones: [z], windows: [a, b], occlusion: [] };
  const r1 = cellRect(z, z.cells[0]);
  const r2 = cellRect(z, z.cells[1]);
  T1.snapWindow(scene, a, { x: r1.x + 1, y: r1.y + 1 }, { ...a });
  T1.snapWindow(scene, b, { x: r2.x + 1, y: r2.y + 1 }, { ...b });
  const prev = { ...a };
  T1.snapWindow(scene, a, { x: r2.x + 1, y: r2.y + 1 }, prev);
  assert.equal(a.cellId, 'c2');
  assert.equal(b.cellId, 'c1');
});

test('intruders are moved out of occlusion-free areas', () => {
  const w = makeWindow('code', { x: 100, y: 60, w: 50, h: 30 });
  const occ = { id: 'o1', x: 110, y: 50, w: 40, h: 50 };
  const scene = { zones: [], windows: [w], occlusion: [occ] };
  assert.equal(T1.findOcclusionOverlaps(scene, w).length, 1);
  assert.ok(T1.pushAside(scene, w));
  assert.ok(!intersects(w, occ));
});

test('commit applies keep / swap / remove decisions', () => {
  const z = T1.zoneFromTemplate('grid2x2', 'recommendation', 160, 80);
  const live = { zones: [z], windows: [], occlusion: [] };
  const ws = T1.translateToWorkspace([z], { [`${z.id}/c1`]: 'code', [`${z.id}/c2`]: 'chat', [`${z.id}/c3`]: 'music' });
  const [w1, w2, w3] = ws.windows;
  const res = T1.commitWorkspace(live, ws, { [w1.id]: 'keep', [w2.id]: { swap: 'email' }, [w3.id]: 'remove' });
  assert.deepEqual(res.windows.map((w) => w.app).sort(), ['code', 'email']);
  assert.ok(live.windows.every((w) => w.zoneId === z.id));
});
