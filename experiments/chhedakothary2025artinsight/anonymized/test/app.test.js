import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { validateDescriptions, buildRevisePrompt } from '../server/operations.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function fakeModel(calls) {
  return async (req) => {
    calls.push(req);
    if (req.schema.properties.title) {
      return { title: 'A test', short_description: 'A single pixel.', long_description: 'One pixel.\n\nNothing else.', details: ['pixel', 'tiny', 'square'] };
    }
    return { short_description: 'A red pixel.', long_description: 'A red pixel, says the describer.', details: ['red', 'pixel', 'tiny'] };
  };
}

async function waitIdle(base, id) {
  for (let i = 0; i < 50; i++) {
    const s = await (await fetch(`${base}/api/sessions/${id}`)).json();
    if (!s.busy) return s;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('still busy');
}

test('validateDescriptions rejects unusable outputs', () => {
  assert.throws(() => validateDescriptions({ short_description: '', long_description: 'x', details: ['a', 'b', 'c'] }, {}));
  assert.throws(() => validateDescriptions({ short_description: 'x', long_description: 'x', details: ['a'] }, {}));
  assert.throws(() => validateDescriptions({ short_description: 'x'.repeat(301), long_description: 'x', details: ['a', 'b', 'c'] }, {}));
  const ok = validateDescriptions({ title: ' T ', short_description: 'x', long_description: 'y', details: ['a', ' ', 'b', 'c'] }, { withTitle: true });
  assert.deepEqual(ok.details, ['a', 'b', 'c']);
  assert.equal(ok.title, 'T');
});

test('revise prompt contains only the preceding state', () => {
  const p = buildRevisePrompt({ instruction: 'I', short_description: 'S', long_description: 'L', details: ['D'], transcript: 'T', mode: 'add' });
  for (const part of ['"""I"""', '"""S"""', '"""L"""', '- D', '"""T"""', 'Add the new information']) assert.ok(p.includes(part), part);
});

test('all four processes run end to end', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dwm-'));
  const calls = [];
  const server = createApp({ callModel: fakeModel(calls), dataDir }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  const post = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    // P1
    let r = await post('/api/sessions', { imageBase64: PNG.toString('base64'), mime: 'image/png', instruction: 'Alt text' });
    assert.equal(r.status, 202);
    const { id } = await r.json();
    let s = await waitIdle(base, id);
    assert.equal(s.title, 'A test');
    assert.equal(s.versions.length, 1);
    assert.ok(calls[0].imagePath.endsWith('image.png'));
    assert.ok(calls[0].prompt.includes('Alt text'));

    // P2
    assert.equal((await post(`/api/sessions/${id}/preferred`, { choice: 'middle' })).status, 400);
    s = await (await post(`/api/sessions/${id}/preferred`, { choice: 'long' })).json();
    assert.equal(s.preferred, 'long');

    // P3
    assert.equal((await post(`/api/sessions/${id}/voice`, { transcript: 'hi' })).status, 409);
    await post(`/api/sessions/${id}/request`, { topic: 'colors_mood' });
    assert.equal((await post(`/api/sessions/${id}/voice`, { transcript: '  ' })).status, 400);
    r = await post(`/api/sessions/${id}/voice`, { audioBase64: Buffer.from('abc').toString('base64'), mime: 'audio/webm;codecs=opus', transcript: 'It is red.' });
    assert.equal(r.status, 201);
    const note = await r.json();
    assert.equal((await fetch(`${base}/api/sessions/${id}/voice/${note.id}/audio`)).status, 200);

    // P4
    assert.equal((await post(`/api/sessions/${id}/revise`, { mode: 'nope' })).status, 400);
    assert.equal((await post(`/api/sessions/${id}/revise`, { mode: 'correct' })).status, 202);
    s = await waitIdle(base, id);
    assert.equal(s.versions.length, 2);
    assert.equal(s.current, 1);
    assert.equal(s.versions[1].short_description, 'A red pixel.');
    assert.equal(s.title, 'A test'); // r3 is not revised
    assert.ok(calls[1].prompt.includes('It is red.'));

    // earlier versions are kept and can be restored
    s = await (await post(`/api/sessions/${id}/revert`, { version: 0 })).json();
    assert.equal(s.current, 0);
  } finally {
    server.close();
  }
});
