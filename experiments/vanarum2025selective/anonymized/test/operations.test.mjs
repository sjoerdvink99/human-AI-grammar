import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as ops from '../src/operations.mjs';
import { server } from '../server.mjs';

process.env.MODEL_PROVIDER = 'mock';

test('full process r1 → r12 runs with the mock provider', async () => {
  const { guidingQuestions } = await ops.generateGuidingQuestions({ brief: 'An essay about sailing' });
  assert.ok(guidingQuestions.length >= 1);
  const notes = 'My grandfather taught me to tie knots.';
  const { followUps } = await ops.generateFollowUps({ notes });
  assert.ok(followUps.length >= 1);
  const { synthesis } = await ops.composeSynthesis({ notes });
  const { directions } = await ops.generateDirections({ synthesis });
  assert.ok(directions.length >= 2 && directions[0].title);
  const { draft } = await ops.generateDraft({ chosenDirection: directions[0].title, writerPassage: 'The wind came up.' });
  const revised = await ops.modifyDraft({ draft, revisionText: 'Add the storm.' });
  assert.ok(revised.draft);
  const { finalPiece } = await ops.composeFinal({ keptPassages: [revised.draft] });
  assert.ok(finalPiece);
});

test('inputs are validated before any model call', async () => {
  await assert.rejects(ops.generateGuidingQuestions({ brief: '  ' }), ops.ValidationError);
  await assert.rejects(ops.generateDraft({ chosenDirection: 'x', writerPassage: '' }), ops.ValidationError);
  await assert.rejects(ops.composeFinal({ keptPassages: [] }), ops.ValidationError);
});

test('HTTP API serves operations and the page', async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  try {
    const page = await fetch(base + '/');
    assert.equal(page.status, 200);
    const ok = await fetch(base + '/api/follow-ups', { method: 'POST', body: JSON.stringify({ notes: 'hello' }) });
    assert.equal(ok.status, 200);
    assert.ok(Array.isArray((await ok.json()).followUps));
    const bad = await fetch(base + '/api/synthesis', { method: 'POST', body: '{}' });
    assert.equal(bad.status, 400);
  } finally { server.close(); }
});
