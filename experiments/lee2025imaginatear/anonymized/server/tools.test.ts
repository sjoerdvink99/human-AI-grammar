import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backproject, project, quatFromYawPitch, yawOf } from './geom.js';
import { computeEdges, tool2FilterMasks, tool5ClusterInstances, tool8MatchObject, tool8ObjectsInReach, tool9Execute } from './tools.js';
import { sanitizeSvg } from './models.js';
import type { CameraPose, ObjectNode, PointMap, SceneGraph } from './types.js';

const pose: CameraPose = { imageId: 'a', position: [1, 1.5, 2], quaternion: quatFromYawPitch(30, -15), fovY: 60, width: 640, height: 480 };

test('backproject/project round-trip and yaw', () => {
  const p = backproject(pose, 100, 300, 3.2);
  const q = project(pose, p);
  assert.ok(Math.abs(q.u - 100) < 1e-6 && Math.abs(q.v - 300) < 1e-6 && Math.abs(q.z - 3.2) < 1e-6);
  assert.ok(Math.abs(yawOf(pose.quaternion) - 30) < 1e-6);
});

test('tool_2 select filters structural, low-confidence and duplicate masks', () => {
  const kept = tool2FilterMasks([
    { maskId: 'a', imageId: 'i', bbox: [0.1, 0.1, 0.4, 0.4], confidence: 0.9, hint: 'sofa' },
    { maskId: 'b', imageId: 'i', bbox: [0.11, 0.1, 0.41, 0.4], confidence: 0.8, hint: 'couch' },
    { maskId: 'c', imageId: 'i', bbox: [0.5, 0.5, 0.6, 0.6], confidence: 0.2, hint: 'cup' },
    { maskId: 'd', imageId: 'i', bbox: [0, 0, 1, 0.5], confidence: 0.9, hint: 'wall' },
  ]);
  assert.deepEqual(kept.map((m) => m.maskId), ['a']);
});

test('tool_5 cluster merges same-label masks from different views', () => {
  const pts: PointMap = { version: 2, points: [] };
  for (let i = 0; i < 20; i++) pts.points.push({ p: [i * 0.01, 0.2, 0], c: [10, 20, 30], imageId: 'x', u: 0, v: 0, z: 1, maskId: i < 10 ? 'm1' : 'm2', label: 'chair' });
  for (let i = 0; i < 10; i++) pts.points.push({ p: [3, 0.2, 3 + i * 0.01], c: [10, 20, 30], imageId: 'x', u: 0, v: 0, z: 1, maskId: 'm3', label: 'chair' });
  const labels = ['m1', 'm2', 'm3'].map((m) => ({ maskId: m, label: 'chair', description: '' }));
  const inst = tool5ClusterInstances(pts, labels);
  assert.equal(inst.length, 2);
  assert.deepEqual(inst.map((i) => i.id).sort(), ['chair_1', 'chair_2']);
});

const obj = (id: string, x: number, y: number, z: number, size: [number, number, number]): ObjectNode => ({
  id, label: id.split('_')[0], description: '', source: 'scan', position: [x, y, z], size, yawDeg: 0, scale: 1, color: '#888888',
});
const graph = (): SceneGraph => ({
  version: 1, room: { min: [-3, 0, -3], max: [3, 2.6, 3] }, structure: [], views: [], edges: [],
  objects: [obj('table_1', 0, 0, 0, [1, 0.7, 1]), obj('lamp_1', 0, 0.7, 0, [0.2, 0.4, 0.2]), obj('chair_1', 0.9, 0, 0, [0.5, 0.9, 0.5])],
});

test('relations: on / next_to', () => {
  const e = computeEdges(graph().objects);
  assert.ok(e.some((x) => x.from === 'lamp_1' && x.to === 'table_1' && x.relation === 'on'));
  assert.ok(e.some((x) => x.relation === 'next_to' && [x.from, x.to].includes('chair_1')));
});

test('tool_9 execute versions the graph and applies ops', () => {
  const g = graph();
  const g2 = tool9Execute(g, { kind: 'move', objectId: 'chair_1', placement: { position: [2, 2], yawDeg: 45 } });
  assert.equal(g2.version, 2);
  assert.deepEqual(g2.objects.find((o) => o.id === 'chair_1')!.position, [2, 0, 2]);
  assert.deepEqual(g.objects.find((o) => o.id === 'chair_1')!.position, [0.9, 0, 0]); // earlier version untouched
  const g3 = tool9Execute(g2, { kind: 'move', objectId: 'chair_1', placement: { position: [0.1, 0.1], yawDeg: 0 } });
  assert.equal(g3.objects.find((o) => o.id === 'chair_1')!.position[1], 0.7); // lands on the table
  const g4 = tool9Execute(g3, { kind: 'action', objectId: 'lamp_1', action: 'duplicate' });
  assert.ok(g4.objects.some((o) => o.id === 'lamp_2'));
  const g5 = tool9Execute(g4, { kind: 'action', objectId: 'lamp_2', action: 'remove' });
  assert.ok(!g5.objects.some((o) => o.id === 'lamp_2'));
});

test('tool_8 reach and match', () => {
  const g = graph();
  const inView = tool8ObjectsInReach(g, { position: [0, 1.5, 3], yawDeg: 0, fovY: 60, matchScore: 1, matchedViewId: 'a' });
  assert.equal(inView.length, 3);
  const behind = tool8ObjectsInReach(g, { position: [0, 1.5, 3], yawDeg: 180, fovY: 60, matchScore: 1, matchedViewId: 'a' });
  assert.equal(behind.length, 0);
  const m = tool8MatchObject(g, { transcript: '', intent: 'move', objectDescription: 'the chair', targetObjectIds: [], referenceObjectIds: [], relation: '', change: '' });
  assert.equal(m.id, 'chair_1');
});

test('SVG sanitizer strips scripts and handlers', () => {
  const s = sanitizeSvg('junk <svg><script>alert(1)</script><rect onclick="x()" width="5"/></svg> tail');
  assert.ok(!s.includes('script') && !s.includes('onclick') && s.includes('viewBox') && s.endsWith('</svg>'));
});
