import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeStroke, clampToRoom, orientationAt, halfExtents } from '../shared/geometry.ts';
import { sanitizeAttr, fitToConstraint, sanitizeWireframe } from '../server/validate.ts';
import type { RoomSpec } from '../shared/types.ts';

const room: RoomSpec = { width: 6, depth: 5, height: 2.7, room_type: 'living room' };

test('normalizeStroke turns an axis-aligned loop into a rectangle', () => {
  const pts = [];
  for (let i = 0; i <= 40; i++) { const t = (i / 40) * Math.PI * 2; pts.push({ x: 1 + Math.cos(t) * 1.0, z: -0.5 + Math.sin(t) * 0.4 }); }
  const r = normalizeStroke(pts)!;
  assert.ok(Math.abs(r.x - 1) < 0.01 && Math.abs(r.z + 0.5) < 0.01);
  assert.equal(r.rotation, 0);
  assert.ok(Math.abs(r.w - 2) < 0.02 && Math.abs(r.d - 0.8) < 0.02);
});

test('normalizeStroke rejects tiny strokes', () => {
  assert.equal(normalizeStroke([{ x: 0, z: 0 }, { x: 0.01, z: 0 }, { x: 0, z: 0.01 }]), null);
});

test('clampToRoom keeps rotated footprints inside', () => {
  const p = clampToRoom({ x: 10, z: -10 }, 2, 1, 90, room);
  const { hx, hz } = halfExtents(2, 1, 90);
  assert.ok(Math.abs(p.x + hx - 3) < 1e-9 && Math.abs(p.z - hz + 2.5) < 1e-9);
});

test('orientationAt backs objects onto the nearest wall', () => {
  assert.equal(orientationAt({ x: 0, z: -2.3 }, room), 0);
  assert.equal(orientationAt({ x: 2.8, z: 0 }, room), 270);
  assert.equal(orientationAt({ x: 0, z: 0 }, room), 0);
});

test('sanitizeAttr clamps absurd sizes and positions', () => {
  const a = sanitizeAttr({ name: 'x', category: 'sofa', style: 'modern', color: '#000000', size: { w: 40, d: 0.01, h: 3 }, position: { x: 99, z: 0 }, rotation: -90 }, room);
  assert.ok(a.size.w <= 2.1 * 2.2 && a.size.d >= 0.35);
  assert.equal(a.rotation, 270);
  assert.ok(a.position.x <= 3);
});

test('fitToConstraint enforces type, position and footprint', () => {
  const c = { type: 'bed' as const, x: 1, z: 1, w: 1.6, d: 2.0, rotation: 0 };
  const f = fitToConstraint({ name: 'b', category: 'sofa', style: 'modern', color: '#123456', size: { w: 3, d: 3, h: 1 }, position: { x: -2, z: -2 }, rotation: 183 }, c, room);
  assert.equal(f.category, 'bed');
  assert.deepEqual(f.position, { x: 1, z: 1 });
  assert.ok(f.size.w <= 1.6 && f.size.d <= 2.0);
  assert.equal(f.rotation, 180);
  const missing = fitToConstraint(undefined, c, room);
  assert.equal(missing.category, 'bed');
});

test('sanitizeWireframe keeps rectangles in the room', () => {
  const w = sanitizeWireframe({ type: 'rug', x: -5, z: 5, w: 2, d: 1.4, rotation: 0 }, room);
  assert.ok(w.x - w.w / 2 >= -3 - 1e-9 && w.z + w.d / 2 <= 2.5 + 1e-9);
});
