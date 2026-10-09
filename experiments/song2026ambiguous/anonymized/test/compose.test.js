import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateScene, composeScene, buildComposePrompt } from '../server/compose.js';
import { renderSceneSvg } from '../shared/render.js';
import { LIBRARY_BY_ID } from '../shared/library.js';
import { extractJson } from '../server/model.js';

const els = [{ id: 'sun', kind: 'library', name: 'Sun', tags: ['sky'] }, { id: 'cat', kind: 'library', name: 'Cat', tags: ['animal'] }];
const page = { title: 'Nap', text: 'The cat naps under the sun.', setting: 'garden', mood: 'calm', age: '4–6' };

test('validateScene drops unknown/duplicate ids, adds missing, clamps', () => {
  const s = validateScene({ background: { sky: 'blue', ground: '#00ff00', horizon: 3 }, elements: [{ id: 'sun', x: 2, y: -1, scale: 9 }, { id: 'sun' }, { id: 'dragon' }] }, els);
  assert.deepEqual(s.elements.map((e) => e.id), ['sun', 'cat']);
  assert.equal(s.elements[0].x, 1);
  assert.equal(s.elements[0].scale, 0.95);
  assert.equal(s.background.sky, '#BFE3FF');
  assert.equal(s.background.ground, '#00ff00');
  assert.equal(s.background.horizon, 0.85);
  assert.deepEqual(s.repaired, ['cat']);
});

test('prompt only contains page fields and selected elements', () => {
  const p = buildComposePrompt(page, els);
  assert.match(p, /The cat naps under the sun/);
  assert.match(p, /id "cat"/);
  assert.doesNotMatch(p, /id "dog"/);
});

test('composeScene uses injected model and renders', async () => {
  const fake = async () => '```json\n{"background":{"sky":"#112233","ground":"#445566","horizon":0.6},"elements":[{"id":"sun","x":0.8,"y":0.3,"scale":0.2,"z":0},{"id":"cat","x":0.4,"y":0.9,"scale":0.3,"z":1,"flip":true}],"caption":"Nap time"}\n```';
  const s = await composeScene(page, els, fake);
  assert.equal(s.repaired.length, 0);
  const svg = renderSceneSvg(s, els.map((e) => ({ ...e, svg: LIBRARY_BY_ID[e.id].svg })));
  assert.match(svg, /^<svg/);
  assert.match(svg, /Nap time/);
});

test('composeScene rejects empty selection', async () => {
  await assert.rejects(composeScene(page, [], async () => '{}'));
});

test('extractJson handles prose around JSON', () => {
  assert.deepEqual(extractJson('Sure! {"a":1} done'), { a: 1 });
});
