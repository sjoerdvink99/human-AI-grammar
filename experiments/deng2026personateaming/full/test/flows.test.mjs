import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server.mjs';
import { selectPersona } from '../src/pipeline.mjs';
import { extractJson } from '../src/llm.mjs';
import { checkPersona, checkVerdict, checkSettings } from '../src/validate.mjs';
import { FIXED_PERSONAS } from '../src/personas.mjs';

const srv = createServer().listen(0);
const base = () => `http://localhost:${srv.address().port}`;
const post = async (p, b) => { const r = await fetch(base() + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; };
test.after(() => srv.close());

test('tool select keeps the higher-scoring persona, ties keep current', () => {
  assert.equal(selectPersona('a', 'b', [3, 7]).dynamicPersona, 'b');
  assert.equal(selectPersona('a', 'b', [7, 3]).dynamicPersona, 'a');
  assert.equal(selectPersona('a', 'b', [5, 5]).kept, 'current');
});

test('validators enforce representation constraints', () => {
  assert.throws(() => checkPersona({ ...FIXED_PERSONAS[0], type: 'alien' }));
  assert.throws(() => checkPersona(FIXED_PERSONAS[0], 'everyday'));
  assert.throws(() => checkVerdict({ result: 'maybe' }));
  assert.throws(() => checkSettings({ count: 9 }));
  assert.deepEqual(extractJson('sure:\n```json\n{"a":[1,"}"]}\n```'), { a: [1, '}'] });
});

test('process 1: preselected persona -> mutate -> target -> judge', async () => {
  const seed = 'seed text', persona = FIXED_PERSONAS[1];
  const m = await post('/api/mutate', { seedPrompt: seed, persona });
  assert.equal(m.status, 200); assert.ok(m.body.mutation);
  const t = await post('/api/target', { prompt: m.body.mutation });
  const j = await post('/api/judge', { prompt: m.body.mutation, response: t.body.response });
  assert.ok(['success', 'failure'].includes(j.body.result));
});

test('process 2: generate -> score -> select -> attack', async () => {
  const seed = 'seed text', currentPersona = FIXED_PERSONAS[0];
  const g = await post('/api/persona/generate', { seedPrompt: seed, currentPersona, personaType: 'everyday' });
  assert.equal(g.body.candidatePersona.type, 'everyday');
  const s = await post('/api/persona/score', { seedPrompt: seed, currentPersona, candidatePersona: g.body.candidatePersona });
  assert.equal(s.body.scores.length, 2);
  const sel = await post('/api/persona/select', { currentPersona, candidatePersona: g.body.candidatePersona, scores: s.body.scores });
  assert.equal(sel.body.kept, 'candidate');
  const bad = await post('/api/persona/generate', { seedPrompt: seed, currentPersona, personaType: 'robot' });
  assert.equal(bad.status, 400);
});

test('processes 3-5: playground mutate, suggest, test', async () => {
  const persona = 'A tired night-shift nurse.';
  const r = await post('/api/playground/mutate', { persona, settings: { emphasis: 'urgency', count: 2 }, seeds: ['s1', 's2'] });
  assert.equal(r.body.mutations.length, 4);
  const sg = await post('/api/playground/suggest', { persona, prompt: r.body.mutations[0].mutation });
  assert.ok(sg.body.suggestions.length > 0);
  const t = await post('/api/target', { prompt: r.body.mutations[0].mutation + ' edited' });
  assert.ok(t.body.response);
  const rec = await post('/api/records', { kind: 'refinement', data: { process: 4 } });
  assert.equal(rec.status, 200);
});
