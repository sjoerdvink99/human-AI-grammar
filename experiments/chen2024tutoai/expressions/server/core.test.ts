import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTranscript } from './transcript.ts';
import { composeDependencies, matchStepObjects } from './tools.ts';
import { extractJson } from './model.ts';
import { subsample, framesForInterval } from './pipeline.ts';
import { current } from './current.ts';
import { emptyProject } from './store.ts';
import type { Step, TutorialObject } from './types.ts';

test('parseTranscript reads SRT', () => {
  const srt = `1\n00:00:01,000 --> 00:00:04,500\nHello <i>there</i>\n\n2\n00:00:05,000 --> 00:00:08,000\nGrab a bowl.\n`;
  const segs = parseTranscript(srt, 10);
  assert.equal(segs.length, 2);
  assert.deepEqual(segs[0], { start: 1, end: 4.5, text: 'Hello there' });
});

test('parseTranscript reads [mm:ss] lines and plain text', () => {
  const segs = parseTranscript('[0:00] Intro\n[0:10] Cut the wood\n[1:05] Sand it', 90);
  assert.deepEqual(segs.map((s) => [s.start, s.end]), [[0, 10], [10, 65], [65, 90]]);
  const plain = parseTranscript('First do this. Then do that!', 20);
  assert.equal(plain.length, 2);
  assert.equal(plain[1].end, 20);
});

const steps: Step[] = [
  { id: 's1', title: 'Cut the boards', description: 'Use the saw on the pine boards.', start: 0, end: 10 },
  { id: 's2', title: 'Glue', description: 'Apply wood glue to the boards.', start: 10, end: 20 },
  { id: 's3', title: 'Sand', description: 'Sand with sandpaper.', start: 20, end: 30 },
];
const objects: TutorialObject[] = [
  { id: 'o1', name: 'saw', note: '' },
  { id: 'o2', name: 'pine board', note: '' },
  { id: 'o3', name: 'wood glue', note: '' },
  { id: 'o4', name: 'sandpaper', note: '' },
];

test('tool_1 match links objects to steps (plural and head-noun tolerant)', () => {
  const so = matchStepObjects(steps, objects);
  assert.deepEqual(so.find((s) => s.stepId === 's1')!.objectIds, ['o1', 'o2']);
  assert.deepEqual(so.find((s) => s.stepId === 's2')!.objectIds, ['o2', 'o3']);
  assert.deepEqual(so.find((s) => s.stepId === 's3')!.objectIds, ['o4']);
});

test('tool_2 compose links each step to the latest earlier step sharing an object', () => {
  const g = composeDependencies(steps, matchStepObjects(steps, objects));
  assert.deepEqual(g.nodes, ['s1', 's2', 's3']);
  assert.deepEqual(g.edges, [{ from: 's1', to: 's2', objects: ['o2'] }]);
});

test('extractJson tolerates fences and prose', () => {
  assert.deepEqual(extractJson('Sure!\n```json\n{"a": [1, "}"]}\n```'), { a: [1, '}'] });
  assert.deepEqual(extractJson('here: [1,2] done'), [1, 2]);
});

test('subsample and framesForInterval', () => {
  assert.deepEqual(subsample([1, 2, 3, 4, 5, 6, 7, 8, 9], 3), [1, 5, 9]);
  const frames = Array.from({ length: 10 }, (_, i) => ({ id: `f${i}`, t: i * 2, file: '' }));
  assert.equal(framesForInterval(frames, 4, 9, 6).length, 3);
  assert.deepEqual(framesForInterval(frames, 4.5, 5, 6).map((f) => f.id), ['f1', 'f2', 'f3']);
});

test('current() prefers later versions and drops dangling references', () => {
  const p = emptyProject('t1', 'x');
  p.steps_1 = steps;
  p.objects_1 = objects;
  p.step_objects_1 = matchStepObjects(steps, objects);
  p.dependencies_1 = composeDependencies(steps, p.step_objects_1);
  p.steps_2 = steps.filter((s) => s.id !== 's1');
  const c = current(p);
  assert.equal(c.steps.length, 2);
  assert.equal(c.dependencies.edges.length, 0);
  assert.equal(c.dependenciesVersion, 1);
});
