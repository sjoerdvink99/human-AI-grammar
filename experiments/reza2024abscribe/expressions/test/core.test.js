import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../public/core.js';
import { extractJson, validateLabel } from '../server/prompts.js';

function docWith(text) { const s = core.emptyState(); s.document = core.normalize([{ type: 'text', text }]); return s; }

test('P2 compose: insertText inserts accepted text at cursor', () => {
  const s = docWith('Hello world');
  const end = core.insertText(s, 5, ', big');
  assert.equal(core.documentToText(s), 'Hello, big world');
  assert.equal(end, 10);
});

test('P3 modify + expand: createField replaces span with field, seeds variations', () => {
  const s = docWith('The cat sat on the mat.');
  const { fieldId, originalVariation } = core.createField(s, 4, 7);
  assert.equal(originalVariation.text, 'cat');
  core.expandVariations(s, fieldId, originalVariation);
  assert.equal(s.fields[fieldId].variations.length, 2);
  assert.equal(s.document.length, 3);
  assert.equal(core.documentToText(s), 'The cat sat on the mat.');
  assert.equal(core.documentToText(s, { markField: fieldId }), 'The [[FIELD]] sat on the mat.');
});

test('createField rejects spans overlapping a field and empty spans', () => {
  const s = docWith('one two three');
  const { fieldId, originalVariation } = core.createField(s, 4, 7);
  core.expandVariations(s, fieldId, originalVariation);
  // document is now: "one " [field] " three" -> field at offset 4, length 1
  assert.throws(() => core.createField(s, 2, 6), /overlaps/);
  assert.throws(() => core.createField(s, 0, 0), /Select/);
  const second = core.createField(s, 6, 11); 
  assert.equal(second.originalVariation.text, 'three');
});

test('P4: chooseVariation swaps the text shown in the document', () => {
  const s = docWith('I like tea.');
  const { fieldId, originalVariation } = core.createField(s, 7, 10);
  core.expandVariations(s, fieldId, originalVariation);
  core.updateVariation(s, fieldId, s.fields[fieldId].variations[1].id, 'coffee');
  core.chooseVariation(s, fieldId, 1);
  assert.equal(core.documentToText(s), 'I like coffee.');
});

test('P5/P6 compose: addVariation and createModifier (deduplicated); P7 update', () => {
  const s = docWith('abc');
  const { fieldId, originalVariation } = core.createField(s, 0, 3);
  core.expandVariations(s, fieldId, originalVariation);
  core.addVariation(s, fieldId, 'ABC', 'ai', { instruction: 'uppercase' });
  assert.equal(s.fields[fieldId].variations.length, 3);
  const m1 = core.createModifier(s, 'Uppercase it', 'Uppercase');
  const m2 = core.createModifier(s, 'uppercase it ', 'Other');
  assert.equal(m1, m2);
  core.updateModifier(s, m1.id, { label: 'Shout' });
  assert.equal(s.modifiers[0].label, 'Shout');
});

test('documentToText places cursor marker', () => {
  const s = docWith('ab');
  assert.equal(core.documentToText(s, { cursor: 1 }), 'a<<CURSOR>>b');
  assert.equal(core.documentToText(s, { cursor: 2 }), 'ab<<CURSOR>>');
});

test('model output validation', () => {
  assert.deepEqual(extractJson('```json\n{"text":"hi"}\n```'), { text: 'hi' });
  assert.equal(validateLabel('"More Formal."'), 'More Formal');
  assert.throws(() => validateLabel('this label is far too long'), /1-3 words/);
});
