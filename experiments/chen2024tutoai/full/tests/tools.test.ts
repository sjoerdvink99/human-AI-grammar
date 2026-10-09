import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTranscript } from '../web/src/lib/transcript.ts';
import { matchStepObjects, mentions } from '../web/src/lib/match.ts';
import { composeDependencies, wouldCreateCycle, layers } from '../web/src/lib/graph.ts';
import { boundariesFromDistances, candidateTimes, histDistance, histogram } from '../web/src/lib/shots.ts';
import { buildTutorial } from '../web/src/lib/tutorial.ts';
// @ts-expect-error plain JS module
import { validateSteps, validateObjects } from '../server/extract.js';
// @ts-expect-error plain JS module
import { validateBox } from '../server/detect.js';

test('parse SRT, VTT and timestamp lines', () => {
  const srt = '1\n00:00:01,000 --> 00:00:03,500\nHello there\n\n2\n00:00:04,000 --> 00:00:06,000\nCrack the eggs';
  assert.deepEqual(parseTranscript(srt), [{ start: 1, end: 3.5, text: 'Hello there' }, { start: 4, end: 6, text: 'Crack the eggs' }]);
  const vtt = 'WEBVTT\n\n00:01.000 --> 00:02.000\n<v A>Hi</v>';
  assert.equal(parseTranscript(vtt)[0].text, 'Hi');
  const lines = parseTranscript('[0:05] Add flour\n[0:10] Whisk\nmore words');
  assert.deepEqual(lines, [{ start: 5, end: 10, text: 'Add flour' }, { start: 10, end: 14, text: 'Whisk more words' }]);
});

test('tool_1 match: plurals, phrases, head-noun fallback', () => {
  assert.ok(mentions('Crack two eggs into the bowl', 'egg'));
  assert.ok(mentions('Pour into the bowl', 'mixing bowl'));
  assert.ok(!mentions('Pour into the bowl', 'mixing bowl', ['mixing bowl', 'bowl']));
  assert.ok(mentions('Heat the frying pan', 'frying pan'));
  const so = matchStepObjects(
    [{ id: 's1', description: 'Add flour to the bowl', start: 0, end: 1 }, { id: 's2', description: 'Crack eggs', start: 1, end: 2 }],
    [{ id: 'o1', name: 'flour' }, { id: 'o2', name: 'eggs' }, { id: 'o3', name: 'mixing bowl' }],
  );
  assert.deepEqual(so, [{ stepId: 's1', objectIds: ['o1', 'o3'] }, { stepId: 's2', objectIds: ['o2'] }]);
});

test('tool_2 compose: shared objects + temporal fallback, acyclic', () => {
  const steps = [1, 2, 3, 4].map((i) => ({ id: `s${i}`, description: '', start: i, end: i + 1 }));
  const so = [
    { stepId: 's1', objectIds: ['bowl'] },
    { stepId: 's2', objectIds: ['pan'] },
    { stepId: 's3', objectIds: ['bowl', 'pan'] },
    { stepId: 's4', objectIds: [] },
  ];
  const d = composeDependencies(steps, so);
  const e = d.edges.map((x) => `${x.from}>${x.to}`).sort();
  assert.deepEqual(e, ['s1>s2', 's1>s3', 's2>s3', 's3>s4']);
  assert.ok(wouldCreateCycle(d, 's4', 's1'));
  assert.ok(!wouldCreateCycle(d, 's1', 's4'));
  assert.equal(layers(d).s3, 2);
});

test('model_2 shot detection helpers', () => {
  const red = new Uint8ClampedArray(400).map((_, i) => (i % 4 === 0 || i % 4 === 3 ? 255 : 0));
  const blue = new Uint8ClampedArray(400).map((_, i) => (i % 4 === 2 || i % 4 === 3 ? 255 : 0));
  assert.equal(histDistance(histogram(red), histogram(red)), 0);
  assert.ok(Math.abs(histDistance(histogram(red), histogram(blue)) - 1) < 1e-5);
  const cuts = boundariesFromDistances([0, 1, 2, 3, 4], [0.01, 0.9, 0.02, 0.01]);
  assert.deepEqual(cuts, [2]);
  const c = candidateTimes({ id: 's', description: '', start: 0, end: 10 }, [{ start: 0, end: 4 }, { start: 4, end: 10 }]);
  assert.ok(c.length >= 3 && c.includes(7) && c.includes(2));
});

test('validators enforce representation constraints', () => {
  const steps = validateSteps([{ description: ' b ', start: 5, end: 3 }, { description: 'a', start: 0, end: 4 }, { description: '', start: 1, end: 2 }], 20);
  assert.deepEqual(steps.map((s: any) => [s.id, s.description, s.start]), [['s1', 'a', 0], ['s2', 'b', 5]]);
  assert.ok(steps[1].end > steps[1].start);
  assert.deepEqual(validateObjects(['Eggs', 'eggs', ' Mixing  Bowl ', 3]), ['eggs', 'mixing bowl']);
  assert.equal(validateBox({ found: false }), null);
  assert.deepEqual(validateBox({ found: true, x: 10, y: 20, w: 30, h: 40, score: 0.9 }), { x: 0.1, y: 0.2, w: 0.3, h: 0.4, score: 0.9 });
});

test('tool_3 translate builds a numbered tutorial', () => {
  const t = buildTutorial({
    title: 'T', videoName: 'v.webm',
    steps: [{ id: 'b', description: 'second', start: 5, end: 6 }, { id: 'a', description: 'first', start: 0, end: 1 }],
    thumbnails: { a: 'data:x' },
    objects: [{ id: 'o1', name: 'egg' }],
    objectImages: {},
    stepObjects: [{ stepId: 'b', objectIds: ['o1'] }],
    dependencies: { nodes: ['a', 'b'], edges: [{ from: 'a', to: 'b' }] },
  });
  assert.deepEqual(t.steps.map((s) => [s.number, s.description, s.dependsOn]), [[1, 'first', []], [2, 'second', [1]]]);
  assert.deepEqual(t.objects[0].usedIn, [2]);
});
