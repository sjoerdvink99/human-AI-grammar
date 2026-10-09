const test = require('node:test');
const assert = require('node:assert');
const { validateAnswer, tool3Translate, modelGenerate } = require('../server');

test('validateAnswer strips markdown and rejects empty output', () => {
  assert.strictEqual(validateAnswer('**Yes.** There is a `cup`.\n- left side'), 'Yes. There is a cup.\nleft side');
  assert.throws(() => validateAnswer('   '));
  assert.ok(validateAnswer('A sentence. '.repeat(400)).length <= 1500);
});

test('modelGenerate validates its inputs before calling the model', async () => {
  await assert.rejects(modelGenerate({ r1_2: 'nope', r2_1: '', r4_1: 'hi' }), /data URL/);
  await assert.rejects(modelGenerate({ r1_2: 'data:image/jpeg;base64,AAAA', r2_1: '', r4_1: ' ' }), /empty/);
});

test('tool3Translate produces WAV audio', { skip: process.platform !== 'darwin' }, async () => {
  const wav = await tool3Translate('Hello.');
  assert.strictEqual(wav.subarray(0, 4).toString(), 'RIFF');
});

// A 2x2 red PNG. Calls the real model; run with `npm run test:e2e`.
const RED = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP8zwACTGCSAQANHQEDgslx/wAAAABJRU5ErkJggg==';
test('modelGenerate answers about an image (e2e)', { skip: !process.env.E2E, timeout: 200000 }, async () => {
  const a = await modelGenerate({ r1_2: RED, r2_1: 'Be brief.', r4_1: 'What color is this image?' });
  assert.match(a.toLowerCase(), /red/);
});
