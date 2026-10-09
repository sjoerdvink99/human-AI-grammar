import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createState, docToPlain, insertText, makeField, setActive, addVariation, updateVariation,
  deleteVariation, dissolveField, makeModifier, updateModifier,
} from '../public/state.js';

test('P2 tool compose inserts generated text at an offset', () => {
  const s = createState('Hello world');
  insertText(s, 5, ', dear');
  assert.equal(docToPlain(s), 'Hello, dear world');
});

test('P3 tool modify + expand creates a field with original and copy', () => {
  const s = createState('The quick brown fox');
  const { fieldId, original } = makeField(s, 4, 9);
  assert.equal(original, 'quick');
  assert.equal(s.doc.length, 3);
  assert.deepEqual(s.fields[fieldId].variations.map((v) => v.text), ['quick', 'quick']);
  assert.equal(docToPlain(s), 'The quick brown fox');
});

test('P3 rejects selections overlapping a field', () => {
  const s = createState('The quick brown fox');
  makeField(s, 4, 9);
  assert.throws(() => makeField(s, 2, 12));
});

test('P4 tool modify shows the chosen variation in the document', () => {
  const s = createState('The quick brown fox');
  const { fieldId } = makeField(s, 4, 9);
  const [, copy] = s.fields[fieldId].variations;
  updateVariation(s, fieldId, copy.id, 'slow');
  setActive(s, fieldId, copy.id);
  assert.equal(docToPlain(s), 'The slow brown fox');
  insertText(s, 6, 'X'); // inside the field -> goes after it
  assert.equal(docToPlain(s), 'The slowX brown fox');
});

test('P5/P6 compose adds model variations; delete keeps active', () => {
  const s = createState('a b c');
  const { fieldId } = makeField(s, 2, 3);
  const v = addVariation(s, fieldId, 'B', { instruction: 'uppercase' });
  setActive(s, fieldId, v.id);
  deleteVariation(s, fieldId, s.fields[fieldId].variations[0].id);
  assert.equal(docToPlain(s), 'a B c');
  dissolveField(s, fieldId);
  assert.deepEqual(s.doc, [{ type: 'text', text: 'a B c' }]);
  assert.deepEqual(s.fields, {});
});

test('P5 compose modifier record and P7 edit', () => {
  const s = createState('');
  const m = makeModifier(s, 'Concise', 'make it concise');
  assert.equal(makeModifier(s, 'Other', 'make it concise'), m);
  updateModifier(s, m.id, { label: 'Shorter', instruction: 'cut words' });
  assert.deepEqual({ label: m.label, instruction: m.instruction }, { label: 'Shorter', instruction: 'cut words' });
});
