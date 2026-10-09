import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseQuantity, validateSettings, composeAnalogyPrompt, validateObjects, executeCalculations,
  composeSentences, mergePolished, evaluateAnalogies, rankAnalogies, composeImagePrompts,
  sanitizeSvg, formatNumber, validateDesignKeywords,
} from '../public/lib/tools.js';
import { parseCliOutput } from '../server/llm.js';

test('parseQuantity handles separators, multipliers, two-word units and currency', () => {
  assert.deepEqual(
    (({ value, unit }) => ({ value, unit }))(parseQuantity('The forest lost 11,000 square km in 2022.')),
    { value: 11000, unit: 'square km' });
  assert.equal(parseQuantity('About 1.5 million tons of plastic').value, 1.5e6);
  assert.equal(parseQuantity('About 1.5 million tons of plastic').unit, 'tons');
  assert.deepEqual((({ value, unit }) => ({ value, unit }))(parseQuantity('It cost $3 billion.')), { value: 3e9, unit: 'US dollars' });
  assert.equal(parseQuantity('no numbers here'), null);
});

test('validateSettings enforces format, strategy and structured fields', () => {
  assert.throws(() => validateSettings('10 km', { input_format: 'x', strategy: 'repetition' }));
  assert.throws(() => validateSettings('10 km', { input_format: 'sentence', strategy: 'nope' }));
  assert.throws(() => validateSettings('no number', { input_format: 'sentence', strategy: 'comparison' }));
  const q = validateSettings('Road length', { input_format: 'structured', strategy: 'comparison', value: '42', unit: 'km' });
  assert.equal(q.value, 42);
});

test('composeAnalogyPrompt includes quantity, strategy and few-shot examples', () => {
  const { prompt, quantity } = composeAnalogyPrompt('A 300 m tower', { input_format: 'sentence', strategy: 'comparison' }, ['EX ONE']);
  assert.equal(quantity.value, 300);
  assert.match(prompt, /300 m/);
  assert.match(prompt, /Comparison/);
  assert.match(prompt, /EX ONE/);
});

const objs = validateObjects([
  { id: 'o1', name: 'football pitch', value: 0.00714, unit: 'square km', description: 'd', familiarity: 5, concreteness: 5 },
  { id: 'o2', name: 'Wales', value: 20779, unit: 'square km', description: 'd', familiarity: 3, concreteness: 2 },
  { name: 'bad', value: -1 },
]);
const quantity = { value: 11000, unit: 'square km', subject: 's' };

test('validateObjects drops invalid records', () => {
  assert.equal(objs.length, 2);
});

test('calculations, templates, polishing validation, scoring and ranking', () => {
  const calc = executeCalculations(objs, quantity, 'comparison');
  assert.equal(calc[0].relation, 'times');
  assert.equal(calc[1].relation, 'percent');
  assert.equal(calc[1].display, '53%');
  const templ = composeSentences(calc, quantity);
  assert.match(templ[1].text, /53% of Wales/);
  const merged = mergePolished(templ, [{ id: 'o1', text: 'no number here' }, { id: 'o2', text: 'Roughly 53% of Wales.' }], calc);
  assert.ok(merged[0].polish_rejected);
  assert.equal(merged[1].text, 'Roughly 53% of Wales.');
  const s1 = evaluateAnalogies(calc, 'comparison', { similarity: 1, familiarity: 0, concreteness: 0 });
  const r1 = rankAnalogies(merged, s1, calc);
  assert.equal(r1[0].id, 'o2'); // closer magnitude
  const s2 = evaluateAnalogies(calc, 'comparison', { similarity: 0, familiarity: 1, concreteness: 1 });
  assert.equal(rankAnalogies(merged, s2, calc)[0].id, 'o1'); // more familiar
});

test('composeImagePrompts builds one prompt per object/background with style', () => {
  const p = composeImagePrompts('loss', [
    { category: 'visual_attributes', text: 'flat' }, { category: 'objects', text: 'tree' }, { category: 'backgrounds', text: 'forest' },
  ]);
  assert.equal(p.length, 2);
  assert.match(p[0].prompt, /tree.*flat/);
  assert.throws(() => composeImagePrompts('x', [{ category: 'visual_attributes', text: 'flat' }]));
});

test('sanitizeSvg strips scripts, handlers and external refs', () => {
  const s = sanitizeSvg('here: <svg><script>alert(1)</script><rect onclick="x()" width="1"/><image href="http://evil/x.png"/></svg> trailing');
  assert.doesNotMatch(s, /script|onclick|evil/);
  assert.match(s, /^<svg viewBox="0 0 512 512" xmlns=|^<svg xmlns=/);
  assert.throws(() => sanitizeSvg('not an image'));
});

test('validateDesignKeywords requires theme and objects', () => {
  assert.throws(() => validateDesignKeywords({ theme: '', objects: ['a'] }));
  const r = validateDesignKeywords({ theme: 't', visual_attributes: ['a', 'a'], objects: ['b'], backgrounds: [] });
  assert.deepEqual(r.design_keywords.visual_attributes, ['a']);
});

test('formatNumber rounds to friendly values', () => {
  assert.equal(formatNumber(1540000), '1.5 million');
  assert.equal(formatNumber(1234), '1,200');
  assert.equal(formatNumber(14.3), '14');
});

test('parseCliOutput reads structured_output, falls back to result text, surfaces errors', () => {
  assert.deepEqual(parseCliOutput(JSON.stringify({ structured_output: { a: 1 }, result: '' })), { a: 1 });
  assert.deepEqual(parseCliOutput(JSON.stringify({ result: 'sure: {"a":2}' })), { a: 2 });
  assert.throws(() => parseCliOutput(JSON.stringify({ is_error: true, result: 'boom' })), /boom/);
  assert.throws(() => parseCliOutput('garbage'));
});
