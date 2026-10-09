import test from 'node:test';
import assert from 'node:assert/strict';
import { compareFrames } from '../server/tools/frames.js';
import { evaluateInterest } from '../server/processes/capture.js';

test('tool_3 compareFrames flags large changes only', () => {
  const a = Array(576).fill(100), b = Array(576).fill(102), c = Array(576).fill(220);
  compareFrames(a);
  assert.equal(compareFrames(b).scene_transition, false);
  assert.equal(compareFrames(c).scene_transition, true);
});

test('tool_1 evaluateInterest: gazed interest object + positive emotion triggers capture', () => {
  const r = evaluateInterest({
    gaze: { x: 0.5, y: 0.5 }, interest_categories: { objects: ['boat'], sounds: ['waves'] },
    detected_objects: [{ label: 'boat', box: { x: 0.4, y: 0.4, w: 0.2, h: 0.2 } }],
    speech_emotion: 'excited', audio_types: [], scene_transition: false,
  }, 0);
  assert.equal(r.interesting, true);
  assert.ok(r.score >= 3);
});

test('tool_1 evaluateInterest: nothing relevant, or cool-down, does not trigger', () => {
  const base = { gaze: { x: 0.1, y: 0.1 }, interest_categories: { objects: ['boat'], sounds: [] }, detected_objects: [{ label: 'car', box: { x: 0, y: 0, w: 1, h: 1 } }], speech_emotion: 'neutral', audio_types: [], scene_transition: true };
  assert.equal(evaluateInterest(base, 0).interesting, false);
  const hot = { ...base, detected_objects: [{ label: 'boat', box: { x: 0, y: 0, w: 1, h: 1 } }], speech_emotion: 'happy' };
  assert.equal(evaluateInterest(hot, Date.now()).interesting, false);
});
