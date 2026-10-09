import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateTrack, samplePose, jointPositions, neutralPose, blendTracks, describeScene } from '../public/shared/motion.js';
import { validateEmbedding, ACTION_LIBRARY } from '../public/shared/actions.js';
import { matchActions, composeEmbedding, toSoftPrompt, composeScene, composeNarrationPrompt, validateSetting } from '../public/shared/tools.js';
import { extractJson } from '../server/model.js';
import { sanitizeSvg } from '../server/steps.js';

const track = (x0, x1, f = 1) => ({ duration: 2, keyframes: [{ t: 0, ...neutralPose(x0, f) }, { t: 2, ...neutralPose(x1, f), rShoulder: 90 }] });

test('validateTrack clamps and sorts', () => {
  const t = validateTrack({ keyframes: [{ t: 1, x: 9, rShoulder: 500 }, { t: 0, x: 0 }] });
  assert.equal(t.keyframes[0].t, 0);
  assert.equal(t.keyframes[1].x, 3);
  assert.equal(t.keyframes[1].rShoulder, 200);
  assert.throws(() => validateTrack({ keyframes: [{ t: 0 }] }));
});

test('forward kinematics keeps feet on the ground and arm forward at 90°', () => {
  const j = jointPositions({ ...neutralPose(0, 1), rShoulder: 90, rElbow: 0 });
  assert.ok(Math.abs(Math.min(j.lFoot[1], j.rFoot[1])) < 1e-9);
  assert.ok(j.rHand[0] > 0.5 && Math.abs(j.rHand[1] - j.shoulder[1]) < 1e-6);
  const jl = jointPositions({ ...neutralPose(0, -1), rShoulder: 90, rElbow: 0 });
  assert.ok(jl.rHand[0] < -0.5);
});

test('samplePose interpolates', () => {
  const p = samplePose(validateTrack(track(0, 2)), 1);
  assert.equal(p.x, 1);
  assert.equal(p.rShoulder, (90 + -5) / 2);
});

test('embedding validation', () => {
  assert.deepEqual(validateEmbedding({ energy: 2, contact: 0, aggression: 0, affection: 0, locomotion: 0, vertical: 0, upper_body: 0, tempo: -1 }), [1, 0, 0, 0, 0, 0, 0, 0]);
  assert.throws(() => validateEmbedding([1, 2]));
});

test('match returns the library action itself as nearest', () => {
  const hug = ACTION_LIBRARY.find((a) => a.name === 'hug');
  const n = matchActions(hug.vector, 3);
  assert.equal(n[0].name, 'hug');
  assert.equal(n.length, 3);
  const e = composeEmbedding(n);
  assert.equal(e.length, 8);
});

test('soft prompt is a distribution plus character one-hot', () => {
  const sp = toSoftPrompt(ACTION_LIBRARY[0].vector, 'B');
  assert.ok(Math.abs(sp.actionWeights.reduce((a, b) => a + b, 0) - 1) < 0.01);
  assert.deepEqual(sp.characterWeights, [0, 1]);
});

test('composeScene places both characters and separates overlapping starts', () => {
  const s = composeScene({ activeCharacter: 'A', proactive: track(0, 0.5), reactive: { ...track(0.1, 0.1, -1), duration: 3 } });
  assert.deepEqual(Object.keys(s.tracks).sort(), ['A', 'B']);
  assert.equal(s.duration, 3);
  assert.ok(Math.abs(s.tracks.B.keyframes[0].x - s.tracks.A.keyframes[0].x) >= 0.5);
  const blended = blendTracks(validateTrack(track(0, 0)), validateTrack(track(1, 1)), 0.5);
  assert.equal(blended.keyframes[0].x, 0.5);
  const prompt = composeNarrationPrompt({ setting: validateSetting({}), sceneMotion: s, activeCharacter: 'A', softPrompt: toSoftPrompt(ACTION_LIBRARY[0].vector, 'A') });
  assert.match(prompt, /SCENE MOTION/);
  assert.match(describeScene(s), /interaction/);
});

test('extractJson tolerates fences and prose', () => {
  assert.deepEqual(extractJson('Sure:\n```json\n{"a": "}"}\n```'), { a: '}' });
  assert.deepEqual(extractJson('x {"b":{"c":1}} y'), { b: { c: 1 } });
});

test('sanitizeSvg strips scripts and handlers', () => {
  const s = sanitizeSvg('<svg viewBox="0 0 1 1"><script>alert(1)</script><rect onclick="x()" href="http://e"/></svg>');
  assert.ok(!/script|onclick|http:\/\/e/.test(s));
});
