import test from 'node:test';
import assert from 'node:assert/strict';
import { setProvider, generateText, modifyVariation, labelInstruction, validateLabel, cleanText } from '../server/operations.js';

test('validateLabel enforces a short label', () => {
  assert.equal(validateLabel('"Make It Concise And Punchy Please."'), 'Make It Concise And');
  assert.equal(validateLabel('Label: formal tone'), 'Formal tone');
  assert.equal(validateLabel('', 'be more formal now'), 'Be more formal');
});

test('cleanText strips fences and quotes', () => {
  assert.equal(cleanText('```\nhi there\n```'), 'hi there');
  assert.equal(cleanText('"hi"'), 'hi');
});

test('model operations build prompts from their inputs only', async () => {
  const calls = [];
  setProvider(async (p, o) => (calls.push({ p, o }), 'OUT'));
  assert.equal(await generateText('DOC', 'PROMPT'), 'OUT');
  assert.match(calls[0].p, /DOC[\s\S]*PROMPT/);
  assert.equal(await modifyVariation('PASSAGE', 'INSTR'), 'OUT');
  assert.match(calls[1].p, /PASSAGE[\s\S]*INSTR/);
  assert.equal(await labelInstruction('make it shorter'), 'OUT');
  await assert.rejects(generateText('d', '  '));
});
