import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultExamples, validateExamples } from './mesh/examples.ts';
import { SAMPLES } from './mesh/shapes.ts';
import { resegment, sessions, startSession } from './pipeline.ts';
import { applyProgram, validateProgram } from './stylize.ts';

const b = SAMPLES.mug();
const created = startSession('mug', b.positions, b.indices, 'y', defaultExamples());
const session = sessions.get(created.sessionId)!;

test('process 1 tool steps produce segments, matches and labels', () => {
  const s = created.segmentation;
  assert.ok(s.segmentCount >= 2 && s.segmentCount <= 8);
  assert.equal(s.segments.length, s.matches.length);
  assert.equal(s.segments.length, s.labels.length);
  assert.equal(s.faceSegments.length, created.mesh.indices.length / 3);
  assert.ok(s.labels.some((l) => l.label === 'aesthetic'), 'mug outer wall should be aesthetic');
  assert.ok(s.labels.some((l) => l.label === 'functional'));
});

test('process 2 re-segments with the requested count', () => {
  const r = resegment(session, 3);
  assert.equal(r.segmentCount, 3);
  assert.ok(r.segments.length <= 3 && r.segments.length >= 2);
  assert.equal(r.labels.length, r.segments.length);
});

test('model output is validated: styling for functional segments is dropped', () => {
  const labels = session.segmentation.labels.map((l, i) => ({ ...l, label: i === 0 ? ('aesthetic' as const) : ('functional' as const) }));
  const { program, warnings } = validateProgram(
    { summary: 'x', smoothing: 9, segments: [
      { segmentId: 0, color: 'blue', layers: [{ pattern: 'waves', amplitude: 5, frequency: 500, axis: 'q', sharpness: 0 }, { pattern: 'lasers' }] },
      { segmentId: 1, color: '#ff0000', layers: [{ pattern: 'noise', amplitude: 1, frequency: 5, axis: 'y', sharpness: 0 }] },
    ] },
    labels,
  );
  assert.equal(program.segments.length, 1);
  assert.equal(program.segments[0].layers.length, 1);
  assert.equal(program.segments[0].layers[0].amplitude, 1);
  assert.equal(program.segments[0].layers[0].frequency, 60);
  assert.equal(program.smoothing, 3);
  assert.ok(warnings.length >= 2);
  assert.throws(() => validateProgram({ segments: [] }, labels));
});

test('applying a style program never moves functional geometry', () => {
  const labels = session.segmentation.labels.map((l, i) => ({ ...l, label: i === 0 ? ('aesthetic' as const) : ('functional' as const) }));
  const program = { summary: '', smoothing: 1, segments: [{ segmentId: 0, color: '#123456', layers: [{ pattern: 'bumps' as const, amplitude: 1, frequency: 12, axis: 'y' as const, sharpness: 0.5 }] }] };
  const out = applyProgram(session.mesh, session.faceSegments, labels, program);
  assert.ok(out.maxDisplacement > 0);
  const p0 = session.mesh.positions, p1 = out.mesh.positions;
  for (let f = 0; f < session.faceSegments.length; f++) {
    if (session.faceSegments[f] === 0) continue;
    for (let j = 0; j < 3; j++) {
      const v = session.mesh.indices[3 * f + j];
      for (let k = 0; k < 3; k++) assert.equal(p1[3 * v + k], p0[3 * v + k]);
    }
  }
});

test('uploaded examples are validated', () => {
  assert.throws(() => validateExamples([{ features: [1, 2], label: 'functional' }]));
  assert.throws(() => validateExamples([{ features: new Array(10).fill(0), label: 'pretty' }]));
  assert.equal(validateExamples([{ features: new Array(10).fill(0), label: 'aesthetic' }]).length, 1);
});
