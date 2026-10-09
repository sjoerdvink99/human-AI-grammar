import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CMAS_ACTIONS, gradesFor, isValidGrade } from '../shared/cmas.js';
import { ANIMATION_LIBRARY, matchAnimation, poseAt } from '../shared/animations.js';
import { placeAndHighlight, jointAngles, toVideo } from '../shared/ar.js';
import { extractJson } from '../server/model.js';

test('animation library covers every action and grade (tool_1 match)', () => {
  for (const a of Object.keys(CMAS_ACTIONS)) for (const g of gradesFor(a)) {
    const clip = matchAnimation(a, g);
    assert.equal(clip.grade, g);
    assert.ok(ANIMATION_LIBRARY[clip.id]);
  }
  assert.throws(() => matchAnimation('arm_raise', 9));
});

test('higher grades reach further', () => {
  const peak = (g) => poseAt(matchAnimation('arm_raise', g), 0.5).l_wrist[1];
  assert.ok(peak(3) > peak(1));
});

test('grade validation', () => {
  assert.ok(isValidGrade('leg_raise', 2));
  assert.ok(!isValidGrade('leg_raise', 3));
  assert.ok(!isValidGrade('nope', 0));
});

test('tool_2 places the character beside the patient and highlights differing joints', () => {
  const clip = matchAnimation('arm_raise', 3);
  const video = { width: 640, height: 360, duration: 4 };
  const mask = { frames: [{ t: 0, polygon: [[0.2, 0.1], [0.35, 0.1], [0.35, 0.95], [0.2, 0.95]] }] };
  const joints = {};
  // patient standing with arms down while the grade-3 character raises arms
  const stand = poseAt(clip, 0);
  for (const [j, [x, y]] of Object.entries(stand)) joints[j] = [0.275 + x * 0.85 * 360 / 640, 0.95 - y * 0.85, 1];
  const pose = { frames: [{ t: 2, joints }] };
  const out = placeAndHighlight({ mask, surfaces: { surfaces: [] }, pose, heatmap: { frames: [] }, clip, video });
  assert.equal(out.ar_placement.side, 'right');
  const [x] = toVideo(out.ar_placement, [0, 0.5]);
  assert.ok(x > 0.35 && x <= 1);
  assert.ok(out.joint_highlights.summary.some((h) => h.joint.endsWith('shoulder') || h.joint.endsWith('elbow')));
  assert.ok(Object.keys(jointAngles(stand)).length >= 8);
});

test('extractJson tolerates fences and prose', () => {
  assert.deepEqual(extractJson('Here:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('x {"b":[1,2]} y'), { b: [1, 2] });
});
