import test from 'node:test';
import assert from 'node:assert/strict';
import { detectAttentionEvent, matchMemory, cosineSimilarity, EMBEDDING_DIMS } from '../shared/tools.js';
import { FeedbackStrategy, ObjectEmbedding, embeddingToVector, ObjectDetections } from '../server/schemas.js';
import { z } from 'zod';

const dets = [{ id: 'det_1', label: 'blue mug', bbox: [0.1, 0.1, 0.2, 0.2] }, { id: 'det_2', label: 'red book', bbox: [0.6, 0.5, 0.3, 0.3] }];
const series = (from, to, x, y, down = false) => { const p = []; for (let t = from; t <= to; t += 33) p.push({ x, y, t, down }); return p; };

test('tool_2: dwell inside an object fires a look event', () => {
  const ev = detectAttentionEvent({ gazePoints: series(0, 1600, 0.2, 0.2), detections: dets, userInstruction: null, now: 1600 });
  assert.equal(ev.type, 'look'); assert.equal(ev.object_id, 'det_1');
});
test('tool_2: short dwell or gaze outside objects fires nothing', () => {
  assert.equal(detectAttentionEvent({ gazePoints: series(0, 800, 0.2, 0.2), detections: dets, userInstruction: null, now: 800 }), null);
  assert.equal(detectAttentionEvent({ gazePoints: series(0, 3000, 0.5, 0.05), detections: dets, userInstruction: null, now: 3000 }), null);
});
test('tool_2: press-and-hold fires a handle event', () => {
  const g = [...series(0, 300, 0.7, 0.6), ...series(333, 1000, 0.7, 0.6, true)];
  const ev = detectAttentionEvent({ gazePoints: g, detections: dets, userInstruction: null, now: 1000 });
  assert.equal(ev.type, 'handle'); assert.equal(ev.label, 'red book');
});
test('tool_2: speech while gazing fires a speech event once', () => {
  const ui = { text: 'where does this go', t: 900 };
  const ev = detectAttentionEvent({ gazePoints: series(0, 1000, 0.2, 0.2), detections: dets, userInstruction: ui, now: 1000 });
  assert.equal(ev.type, 'speech');
  assert.equal(detectAttentionEvent({ gazePoints: series(0, 1000, 0.2, 0.2), detections: dets, userInstruction: ui, lastFired: { __speech: 900 }, now: 1000 }), null);
});
test('tool_2: cooldown suppresses repeated look events', () => {
  const ev = detectAttentionEvent({ gazePoints: series(0, 2000, 0.2, 0.2), detections: dets, userInstruction: null, lastFired: { 'look:det_1': 1000 }, now: 2000 });
  assert.equal(ev, null);
});
test('tool_3: cosine match with threshold', () => {
  const a = EMBEDDING_DIMS.map((_, i) => (i % 3 ? 0.1 : 0.9));
  const b = a.map((v) => v * 0.95 + 0.02);
  const c = EMBEDDING_DIMS.map((_, i) => (i % 3 ? 0.9 : 0.1));
  assert.ok(cosineSimilarity(a, b) > 0.99);
  const m = matchMemory(a, [{ id: 'x', label: 'mug', embedding: b }, { id: 'y', label: 'other', embedding: c }]);
  assert.equal(m.card_id, 'x');
  assert.equal(matchMemory(a, [{ id: 'y', label: 'other', embedding: c }]).card_id, null);
  assert.equal(matchMemory(a, []).card_id, null);
});
test('schemas validate model outputs and convert to JSON schema', () => {
  assert.throws(() => FeedbackStrategy.parse({ intervene: false, modality: 'speech', form: 'none', urgency: 'low', rationale: '' }));
  const e = ObjectEmbedding.parse(Object.fromEntries(EMBEDDING_DIMS.map((d) => [d, 0.5])));
  assert.equal(embeddingToVector(e).length, EMBEDDING_DIMS.length);
  assert.throws(() => ObjectDetections.parse({ objects: [{ label: 'x', bbox: [0, 0, 2, 1], polygon: [[0, 0], [1, 0], [1, 1]], confidence: 1 }] }));
  for (const s of [FeedbackStrategy, ObjectEmbedding, ObjectDetections]) assert.equal(z.toJSONSchema(s, { target: 'draft-7' }).type, 'object');
});
