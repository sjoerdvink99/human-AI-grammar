import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchProxies } from '../public/js/shared/affordances.js';
import { DEFAULT_LIBRARY, SUPPORTED_CLASSES, CLASS_AFFORDANCES, MODELS } from '../public/js/shared/library.js';
import { screenToRay, intersectHorizontal, boxesToPoses } from '../public/js/shared/geometry.js';
import { createGameState, stepGame, findInteractionTarget } from '../public/js/shared/game.js';
import { composeSandbox } from '../public/js/shared/compose.js';
import { validateClassification, validateDetections } from '../server/vision.js';
import { extractJson } from '../server/model.js';
import { searchAssets, POLY_ASSETS } from '../server/catalog.js';
import { raycastPlanes, placeProxy, removeProxy } from '../public/js/placement.js';

const resolve = (id) => DEFAULT_LIBRARY.find((p) => p.id === id);
const pose = { x: 0, z: 0, yaw: 0, height: 1.4, pitch: -0.5, fovY: 60, aspect: 4 / 3 };

test('every supported class has affordances and at least one recommendation', () => {
  for (const c of SUPPORTED_CLASSES) {
    assert.ok(CLASS_AFFORDANCES[c]?.length, c);
    assert.ok(matchProxies(c, DEFAULT_LIBRARY).length > 0, `no proxy for ${c}`);
  }
});

test('tool_2 match: chair -> sittable proxies only, best first', () => {
  const recs = matchProxies('chair', DEFAULT_LIBRARY);
  assert.ok(recs.every((r) => r.proxy.affordances.includes('sit')));
  assert.equal(recs[0].score, 1);
  assert.deepEqual(matchProxies('unicorn', DEFAULT_LIBRARY), []);
});

test('every library model exists', () => {
  for (const p of DEFAULT_LIBRARY) assert.ok(MODELS[p.id], p.id);
});

test('screen centre ray hits the floor in front of the camera', () => {
  const hit = intersectHorizontal(screenToRay(0.5, 0.5, pose), 0);
  assert.ok(hit);
  assert.ok(Math.abs(hit.x) < 1e-9);
  assert.ok(Math.abs(hit.z + 1.4 / Math.tan(0.5)) < 1e-6);
  assert.equal(intersectHorizontal(screenToRay(0.5, 0.0, { ...pose, pitch: 0.3 }), 0), null);
});

test('tool_1 translate: boxes -> floor poses', () => {
  const poses = boxesToPoses([{ label: 'chair', x: 0.4, y: 0.3, w: 0.2, h: 0.2, confidence: 0.9 }], pose);
  assert.equal(poses.length, 1);
  assert.equal(poses[0].label, 'chair');
  assert.ok(poses[0].position.z < 0);
});

test('tool_3: raycast places on nearest plane and respects plane bounds', () => {
  const planes = [
    { id: 'floor', kind: 'floor', height: 0, center: { x: 0, z: 0 }, size: { w: 12, d: 12 } },
    { id: 's', kind: 'surface', height: 0.75, center: { x: 0, z: -1.4 }, size: { w: 1, d: 1 } },
  ];
  const hit = raycastPlanes(0.5, 0.5, planes, pose);
  assert.equal(hit.planeId, 's');
  const scene = { proxies: [] };
  placeProxy(scene, { uid: 'a', proxyId: 'stool', hit });
  assert.equal(scene.proxies[0].position.y, 0.75);
  removeProxy(scene, 'a');
  assert.equal(scene.proxies.length, 0);
});

test('tool_4: game creation, re-anchoring, verified interaction, collection, finish', () => {
  const scene = { proxies: [
    { uid: 'c1', proxyId: 'throne', position: { x: 0, y: 0, z: -2 }, rotationY: 0, scale: 1, mappedClass: 'chair' },
    { uid: 't1', proxyId: 'treasure_chest', position: { x: 2, y: 0, z: -2 }, rotationY: 0, scale: 1, mappedClass: null },
  ] };
  let g = createGameState(scene, resolve);
  assert.equal(g.tasks.length, 2);
  assert.equal(g.totalCollectibles, 1);
  assert.equal(g.collectibles[0].hidden, true);

  const target = findInteractionTarget({ x: 0, z: -1 }, 0, scene, resolve);
  assert.equal(target.placed.uid, 'c1');

  let r = stepGame(g, { action: 'interact', targetUid: 'c1', position: { x: 0, z: -1 } }, [{ label: 'chair', position: { x: 0.4, y: 0, z: -2 } }], scene, resolve);
  g = r.state;
  assert.equal(r.anchorUpdates[0].uid, 'c1');
  assert.ok(Math.abs(r.anchorUpdates[0].position.x - 0.2) < 1e-9);
  assert.equal(g.tasks[0].done, true);
  assert.equal(g.tasks[0].verified, true);

  r = stepGame(g, { action: 'interact', targetUid: 't1', position: { x: 2, z: -1 } }, [], scene, resolve);
  g = r.state;
  assert.equal(g.tasks[1].verified, false);
  assert.equal(g.collectibles[0].hidden, false);
  r = stepGame(g, { action: 'move', position: { x: 2, z: -2 } }, [], scene, resolve);
  assert.equal(r.state.collected, 1);
  assert.equal(r.state.finished, true);
});

test('tool_4 compose validates roles and theme', () => {
  const a = POLY_ASSETS.find((x) => x.id === 'pilot_seat');
  const b = POLY_ASSETS.find((x) => x.id === 'planet');
  assert.ok(composeSandbox([a, b], { pilot_seat: 'interactable' }, '').errors.length >= 2);
  const out = composeSandbox([a, b], { pilot_seat: 'interactable', planet: 'scene' }, 'Space station escape');
  assert.equal(out.custom_proxy_library.length, 1);
  assert.deepEqual(out.custom_proxy_library[0].affordances, ['sit']);
  assert.equal(out.sandbox_scene.palette.sky, '#0b0f2a');
  assert.ok(out.sandbox_scene.sceneElements.length > 0);
});

test('model output validation enforces the class vocabulary and box ranges', () => {
  assert.equal(validateClassification({ object_class: 'Trash Can', confidence: 2 }).object_class, 'trash_can');
  assert.equal(validateClassification({ object_class: 'dragon', confidence: 0.9 }).object_class, 'none');
  const boxes = validateDetections({ boxes: [{ label: 'chair', x: 0.9, y: 0.1, w: 0.5, h: 0.2 }, { label: 'cat', x: 0, y: 0, w: 1, h: 1 }, { label: 'cup', x: 'a' }] });
  assert.equal(boxes.length, 1);
  assert.ok(Math.abs(boxes[0].w - 0.1) < 1e-9);
});

test('extractJson tolerates fences and prose', () => {
  assert.deepEqual(extractJson('Here:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('sure {"b": [1]} done'), { b: [1] });
});

test('asset search filters by tag', () => {
  assert.ok(searchAssets('space').every((a) => a.tags.includes('space') || a.name.toLowerCase().includes('space')));
  assert.equal(searchAssets('').length, POLY_ASSETS.length);
});
