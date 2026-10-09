import test from 'node:test';
import assert from 'node:assert/strict';
import { tool2SelectAttention, findFixation, hitTest, gazeStats } from '../public/js/tools.js';
import { tool3Match, cosine, EMBEDDING_DIMS } from '../server/tools.js';

const dets = [
  { id: 'det_1', label: 'mug', bbox: [0.1, 0.1, 0.2, 0.2] },
  { id: 'det_2', label: 'table', bbox: [0, 0, 1, 1] },
  { id: 'det_3', label: 'car keys', bbox: [0.6, 0.6, 0.1, 0.1] },
];
const still = (x, y, ms, t0 = 0) => Array.from({ length: ms / 50 + 1 }, (_, i) => ({ x: x + (i % 2) * 0.005, y, t: t0 + i * 50 }));

test('findFixation detects dwell and ignores saccades', () => {
  assert.equal(findFixation(still(0.2, 0.2, 400)), null);
  const f = findFixation([{ x: 0.9, y: 0.9, t: 0 }, ...still(0.2, 0.2, 800, 100)]);
  assert.ok(f && f.dwell_ms >= 700 && Math.abs(f.x - 0.2) < 0.01);
});

test('hitTest prefers the smallest containing box', () => {
  assert.equal(hitTest(0.15, 0.15, dets).id, 'det_1');
  assert.equal(hitTest(0.5, 0.5, dets).id, 'det_2');
});

test('tool_2 select: gaze dwell, speech reference, none', () => {
  const a = tool2SelectAttention(still(0.2, 0.2, 1000), dets, '');
  assert.equal(a.detection_id, 'det_1'); assert.equal(a.trigger, 'gaze_dwell');
  const b = tool2SelectAttention(still(0.2, 0.2, 1000), dets, 'where are my keys?');
  assert.equal(b.detection_id, 'det_3'); assert.equal(b.trigger, 'speech_reference');
  assert.equal(tool2SelectAttention([], dets, ''), null);
  assert.equal(tool2SelectAttention(still(0.2, 0.2, 1000), [], ''), null);
});

test('gazeStats ratios', () => {
  const s = gazeStats(still(0.2, 0.2, 500), [0.1, 0.1, 0.2, 0.2], [0.5, 0.5, 0.1, 0.1]);
  assert.equal(s.on_object_ratio, 1); assert.equal(s.on_callout_ratio, 0);
});

test('tool_3 match: cosine threshold and label bonus', () => {
  const v = EMBEDDING_DIMS.map((_, i) => (i % 3 === 0 ? 1 : 0));
  const w = EMBEDDING_DIMS.map((_, i) => (i % 3 === 1 ? 1 : 0));
  assert.equal(cosine(v, v).toFixed(6), '1.000000');
  const cards = [{ id: 'c1', label: 'mug', name: 'Blue mug', embedding: v }, { id: 'c2', label: 'plant', name: 'Fern', embedding: w }];
  const m = tool3Match({ focus_object: { label: 'coffee mug' } }, v, cards);
  assert.equal(m.matched, true); assert.equal(m.card_id, 'c1'); assert.equal(m.card.name, 'Blue mug');
  const n = tool3Match({ focus_object: { label: 'phone' } }, EMBEDDING_DIMS.map((_, i) => (i % 3 === 2 ? 1 : 0)), cards);
  assert.equal(n.matched, false); assert.equal(n.card, null);
  assert.equal(tool3Match({ focus_object: { label: 'x' } }, v, []).matched, false);
});
