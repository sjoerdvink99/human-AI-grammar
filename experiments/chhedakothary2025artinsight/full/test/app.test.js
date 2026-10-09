import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';

process.env.MODEL_PROVIDER = 'stub';
process.env.DATA_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'systemx-'));

const { createServer } = await import('../server/app.js');
const { validateGenerated, ValidationError } = await import('../server/validate.js');
const { buildUpdatePrompt, ARTWORK_PROMPT } = await import('../server/prompts.js');

// 1x1 PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let server; let base;
before(async () => {
  server = createServer().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
async function waitReady(id) {
  for (let i = 0; i < 50; i++) {
    const a = await (await fetch(`${base}/api/artworks/${id}`)).json();
    if (!a.busy && a.status !== 'generating' && a.status !== 'updating') return a;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('timeout');
}

test('validation enforces exactly three questions and strips markdown', () => {
  const v = validateGenerated({ title: '**Sun**', descriptive_description: 'a', creative_description: 'b', questions: ['One', 'Two?', 'Three', 'Four'] });
  assert.equal(v.title, 'Sun');
  assert.deepEqual(v.questions, ['One?', 'Two?', 'Three?']);
  assert.throws(() => validateGenerated({ title: 't', descriptive_description: 'a', creative_description: 'b', questions: ['x'] }), ValidationError);
});

test('update prompt contains artwork_prompt, both descriptions, questions and transcript', () => {
  const p = buildUpdatePrompt({ descriptive_description: 'DESC', creative_description: 'CRE', questions: ['q1', 'q2', 'q3'], transcript: 'It is my dog' });
  for (const s of [ARTWORK_PROMPT, 'DESC', 'CRE', '3. q3', 'It is my dog']) assert.ok(p.includes(s));
});

test('full flow: generate -> record -> update -> regenerate', async () => {
  // Process 1
  let res = await post('/api/artworks', { image: PNG, mime: 'image/png' });
  assert.equal(res.status, 202);
  let a = await res.json();
  a = await waitReady(a.id);
  assert.equal(a.version, 1);
  assert.equal(a.title, 'Sunny Day');
  assert.equal(a.questions.length, 3);
  const photo = await fetch(base + a.photo_url);
  assert.equal(photo.headers.get('content-type'), 'image/png');

  // Process 4 refuses without a transcript
  assert.equal((await post(`/api/artworks/${a.id}/update`)).status, 400);

  // Process 3
  res = await post(`/api/artworks/${a.id}/recording`, { audio: 'data:audio/webm;base64,GkXfow==', mime: 'audio/webm;codecs=opus', transcript: '  This is my family  at the park ' });
  a = await res.json();
  assert.equal(a.transcript, 'This is my family at the park');
  assert.equal((await fetch(base + a.audio_url)).status, 200);

  // Process 4
  assert.equal((await post(`/api/artworks/${a.id}/update`)).status, 202);
  a = await waitReady(a.id);
  assert.equal(a.version, 2);
  assert.equal(a.based_on_transcript, true);
  assert.equal(a.title, 'Sunny Day');
  assert.match(a.descriptive_description, /family at the park/);
  assert.equal(a.previous_versions, 1);

  // Loop back to process 1
  assert.equal((await post(`/api/artworks/${a.id}/generate`)).status, 202);
  a = await waitReady(a.id);
  assert.equal(a.version, 3);
  assert.equal(a.based_on_transcript, false);
});

test('rejects bad ids and unsupported types', async () => {
  assert.equal((await fetch(`${base}/api/artworks/../../etc`)).status, 404);
  assert.equal((await fetch(`${base}/api/artworks/not-an-id`)).status, 400);
  assert.equal((await post('/api/artworks', { image: PNG, mime: 'text/html' })).status, 415);
});
