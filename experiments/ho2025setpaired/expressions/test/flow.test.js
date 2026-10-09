import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MODEL_PROVIDER = 'mock';
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'sysx-'));

const { server } = await import('../server/index.js');
const { buildSequence, selectItem } = await import('../public/shared/session.js');
const { getBook } = await import('../server/data/books.js');
const { validateLearningContents } = await import('../server/validate.js');
const { getFramework } = await import('../server/data/frameworks.js');

const peer = (page, concept) => ({ page, concept, components: ['prompt', 'evaluate', 'expand', 'repeat'].map((type) => ({ type, text: `${type} on ${page}`, expected_answer: '' })) });
globalThis.__mockModel = ({ label, prompt }) => {
  if (label === 'select concepts') return { concepts: [{ id: 'floating_sinking', reason: 'r' }, { id: 'not_a_concept', reason: 'r' }, { id: 'weather', reason: 'r' }] };
  if (label === 'generate learning contents') return { learning_contents: [peer(2, 'floating_sinking'), peer(4, 'weather')] };
  if (label === 'regenerate parts') { const ids = [...prompt.matchAll(/"id": "(p\d-c\d)"/g)].map((m) => m[1]); return { parts: [{ id: ids.at(-1), text: 'fresh text', expected_answer: '' }] }; }
  if (label === 'modify for concepts') return { learning_contents: [peer(3, 'materials')] };
  if (label === 'select expression') return { expression: 'curious' };
  throw new Error('unexpected ' + label);
};

let base;
before(() => new Promise((r) => server.listen(0, () => { base = `http://localhost:${server.address().port}`; r(); })));
after(() => server.close());
const post = async (path, body) => { const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return [r.status, await r.json()]; };

const settings = { frameworkId: 'dialogic-peer', childAge: 5, domain: 'science', maxConcepts: 2, density: 'half' };

test('all processes end to end', async () => {
  // process 1
  let [s, p] = await post('/api/projects', { bookId: 'paper-boat', settings });
  assert.equal(s, 200, JSON.stringify(p));
  assert.deepEqual(p.concepts, ['floating_sinking', 'weather'], 'concept outside the fixed set dropped');
  [, p] = await post(`/api/projects/${p.id}/generate`, {});
  assert.equal(p.learningContents.length, 2);
  assert.equal(p.version, 1);
  // process 2
  [, p] = await post(`/api/projects/${p.id}/edit`, { componentId: 'p2-c1', text: 'Does Pip float?' });
  assert.equal(p.learningContents[0].components[0].text, 'Does Pip float?');
  assert.equal(p.history.length, 1);
  // process 3
  [, p] = await post(`/api/projects/${p.id}/regenerate`, { componentIds: ['p2-c2'] });
  assert.equal(p.learningContents[0].components[1].text, 'fresh text');
  assert.equal(p.learningContents[0].components[0].text, 'Does Pip float?', 'unselected parts unchanged');
  // process 5
  [, p] = await post(`/api/projects/${p.id}/mode`, { mode: 'together' });
  assert.equal(p.delegation.assignments['page-1'], 'robot');
  assert.equal(p.delegation.assignments['page-2'], 'parent');
  assert.equal(p.delegation.assignments['p2-c1'], 'robot');
  assert.equal(p.delegation.assignments['p2-c2'], 'parent');
  // process 6
  [, p] = await post(`/api/projects/${p.id}/delegation`, { itemId: 'p2-c2', actor: 'robot' });
  assert.equal(p.delegation.assignments['p2-c2'], 'robot');
  // process 4
  [, p] = await post(`/api/projects/${p.id}/concepts`, { conceptIds: ['materials'] });
  assert.deepEqual(p.concepts, ['materials']);
  assert.equal(p.learningContents[0].page, 3);
  assert.ok('p3-c1' in p.delegation.assignments, 'delegation follows new contents');
  // undo restores previous version and concepts
  [, p] = await post(`/api/projects/${p.id}/undo`, {});
  assert.deepEqual(p.concepts, ['floating_sinking', 'weather']);
  assert.equal(p.delegation.assignments['p2-c2'], 'robot', 'override survives');
  // process 7: model select expression
  const [, ex] = await post('/api/robot/expression', { component: { type: 'prompt', text: 'hi' } });
  assert.equal(ex.expression, 'curious');
  // invalid inputs
  [s] = await post('/api/projects', { bookId: 'paper-boat', settings: { ...settings, childAge: 12 } });
  assert.equal(s, 400);
  [s] = await post(`/api/projects/${p.id}/concepts`, { conceptIds: ['dinosaurs'] });
  assert.equal(s, 400);
});

test('session select loops through robot and parent items', () => {
  const book = getBook('paper-boat');
  const lcs = validateLearningContents([peer(2, 'floating_sinking')], { book, concepts: ['floating_sinking'], framework: getFramework('dialogic-peer'), age: 5 });
  const seq = buildSequence(book, lcs);
  assert.equal(seq.length, 6 + 4);
  const delegation = { assignments: Object.fromEntries(seq.map((x) => [x.id, x.kind === 'page' ? 'robot' : 'parent'])) };
  let r = selectItem(seq, delegation, 0);
  assert.equal(r.item.id, 'page-1'); assert.equal(r.item.actor, 'robot');
  r = selectItem(seq, delegation, 1, 'next');
  assert.equal(r.item.id, 'p2-c1'); assert.equal(r.item.actor, 'parent');
  assert.equal(selectItem(seq, delegation, 2, 'repeat').index, 2);
  assert.equal(selectItem(seq, delegation, 0, 'back').index, 0);
  assert.equal(selectItem(seq, delegation, seq.length - 1, 'next').done, true);
});

test('validation rejects off-framework types and unknown pages', () => {
  const book = getBook('paper-boat'), framework = getFramework('dialogic-peer');
  assert.throws(() => validateLearningContents([{ page: 9, concept: 'weather', components: [] }], { book, concepts: ['weather'], framework, age: 5 }));
  assert.throws(() => validateLearningContents([{ page: 1, concept: 'weather', components: [{ type: 'hint', text: 'x' }] }], { book, concepts: ['weather'], framework, age: 5 }));
  assert.throws(() => validateLearningContents([{ page: 1, concept: 'weather', components: [{ type: 'prompt', text: 'x' }] }], { book, concepts: ['floating_sinking'], framework, age: 5 }));
});
