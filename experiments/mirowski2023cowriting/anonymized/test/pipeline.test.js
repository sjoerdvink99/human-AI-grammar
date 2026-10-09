// Runs with MOCK_MODEL=1 (see package.json) so model steps are deterministic.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/pipeline.js';
import { parseJson } from '../src/model.js';

test('selectPreset yields per-stage guidance (r3)', () => {
  const r3 = P.selectPreset('drama');
  assert.deepEqual(r3.map((g) => g.stage), ['title', 'characters', 'plot', 'location', 'dialogue']);
  assert.throws(() => P.selectPreset('nope'));
});

test('composeTitlePrompt requires a logline', () => {
  assert.throws(() => P.composeTitlePrompt('  ', []));
});

test('extractPlaces dedupes by normalised name', () => {
  const r9 = [{ place: 'The Harbour' }, { place: 'harbour' }, { place: 'Lighthouse' }];
  assert.deepEqual(P.extractPlaces(r9), ['The Harbour', 'Lighthouse']);
});

test('matchScenesToLocations matches exact and partial names', () => {
  const r9 = [{ place: 'Harbour' }, { place: 'Old Lighthouse' }, { place: 'Moon' }];
  const r12 = [{ place: 'The Harbour', description: 'x' }, { place: 'Lighthouse', description: 'y' }];
  assert.deepEqual(P.matchScenesToLocations(r9, r12).map((m) => m.locationIndex), [0, 1, -1]);
});

test('dialogue extract / compose / replace', () => {
  const { r24, r25 } = P.extractDialogue(['TASK: DIALOGUE a', 'TASK: DIALOGUE b'], ['A', 'B'], 1);
  assert.equal(r25, 'B');
  assert.match(P.composeDialogueContinuationPrompt(r24, r25), /DIALOGUE_CONTINUE[\s\S]*Dialogue so far:\nB/);
  assert.deepEqual(P.replaceDialogue(['A', 'B'], 1, 'B2'), ['A', 'B2']);
});

test('parseJson handles fences and prose', () => {
  assert.deepEqual(parseJson('Here:\n```json\n[1,2]\n```'), [1, 2]);
  assert.deepEqual(parseJson('ok {"a":1} done'), { a: 1 });
});

test('process 1 end to end (mock model)', async () => {
  const r1 = 'A lighthouse keeper meets her brother again.';
  const r3 = P.selectPreset('drama');
  const r4 = P.composeTitlePrompt(r1, r3);
  const r5 = await P.generateTitle(r4);
  const r6 = P.composeCharactersPrompt(r1, r3, r5);
  let r7 = await P.generateCharacters(r6);
  r7 = await P.generateCharacters(r6, r7, 'add'); // process 3 loop
  assert.equal(r7.length, 3);
  const r8 = P.composePlotPrompt(r1, r3, r7);
  let r9 = await P.generateScenes(r8);
  r9 = await P.expandScenes(P.composePlotContinuationPrompt(r8, r9), r9); // process 5
  assert.equal(r9.length, 3);
  const r10 = P.extractPlaces(r9);
  const r12 = await P.generateLocations(P.composeLocationPrompts(r1, r3, r5, r10), r10);
  const r13 = P.matchScenesToLocations(r9, r12);
  assert.ok(r13.every((m) => m.locationIndex >= 0));
  const r14 = P.composeDialoguePrompts(r1, r3, r5, r7, r9, r12, r13);
  const r15 = await P.generateDialogues(r14);
  const r16 = P.composeScript(r5, r9, r12, r15);
  assert.match(r16, /^THE SALT CLOCK/);
  assert.match(r16, /SCENE 3\. HARBOUR/);
  const r17 = await P.generateTitleCandidates(r4); // process 2
  assert.equal(P.pickCandidate(r17, 1), 'Low Tide');
});
