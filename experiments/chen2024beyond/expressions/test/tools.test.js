import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS, DEFAULT_FEW_SHOT_EXAMPLES, DEFAULT_WEIGHTS,
  composeAnalogyPrompt, executeAnalogies, composeSentences, evaluateAnalogies, rankAnalogies,
  composeImagePrompts, preservesNumber, niceNumber,
} from '../shared/tools.js';
import { sanitizeSvg } from '../server/pipeline.js';
import { extractJson } from '../server/model.js';

const base = { description: '', dimension: 'area', target_label: 'the forest lost in 2022', target_value: 11568, target_unit: 'km²', object_unit: 'km²' };
const objects = [
  { ...base, id: 'a1', object: 'Luxembourg', object_value: 2586, base_unit: 'km²', target_base: 11568, object_base: 2586, familiarity: 3 },
  { ...base, id: 'a2', object: 'a football pitch', object_value: 0.00714, base_unit: 'm²', target_base: 11568e6, object_base: 7140, familiarity: 5 },
  { ...base, id: 'a3', object: 'Jamaica', object_value: 10991, base_unit: 'km²', target_base: 11568, object_base: 10991, familiarity: 2 },
  { ...base, id: 'a4', object: 'Russia', object_value: 17e6, base_unit: 'km²', target_base: 11568, object_base: 17e6, familiarity: 4 },
  { ...base, id: 'bad', object: 'nothing', object_value: 0, base_unit: 'km²', target_base: 1, object_base: 0 },
];

test('composeAnalogyPrompt includes the data sentence, settings and examples', () => {
  const p = composeAnalogyPrompt('X is 5 km long.', DEFAULT_SETTINGS, DEFAULT_FEW_SHOT_EXAMPLES);
  assert.match(p, /X is 5 km long/);
  assert.match(p, new RegExp(String(DEFAULT_SETTINGS.count)));
  assert.match(p, /blue whale/);
});

test('niceNumber rounds to two significant digits', () => {
  assert.equal(niceNumber(4.4733), '4.5');
  assert.equal(niceNumber(1620168), '1.6 million');
  assert.equal(niceNumber(26543), '27,000');
});

test('executeAnalogies divides in base units and drops invalid records', () => {
  const calc = executeAnalogies(objects);
  assert.equal(calc.length, 4);
  assert.equal(calc[0].ratio_display, '4.5 times');
  assert.equal(calc[1].ratio_display, '1.6 million times');
  assert.equal(calc[3].direction, 'fraction');
  assert.match(calc[3].ratio_display, /^1\/1,500 of$/);
});

test('composeSentences builds template sentences that preserve the number', () => {
  const calc = executeAnalogies(objects);
  const s = composeSentences(calc);
  assert.equal(s[0].sentence, 'The forest lost in 2022 is about 4.5 times the area of Luxembourg.');
  calc.forEach((c, i) => assert.ok(preservesNumber(s[i].sentence, c)));
  assert.ok(!preservesNumber('The forest is about five Luxembourgs.', calc[0]));
});

test('evaluate + rank responds to weights', () => {
  const calc = executeAnalogies(objects);
  const sentences = composeSentences(calc);
  const byFam = rankAnalogies(sentences, evaluateAnalogies(sentences, calc, { simplicity: 0, conciseness: 0, readability: 0, familiarity: 1 }));
  assert.equal(byFam[0].id, 'a2');
  const bySimple = rankAnalogies(sentences, evaluateAnalogies(sentences, calc, { simplicity: 1, conciseness: 0, readability: 0, familiarity: 0 }));
  assert.notEqual(bySimple[0].id, 'a2');
  const def = evaluateAnalogies(sentences, calc, DEFAULT_WEIGHTS);
  def.forEach((s) => assert.ok(s.total >= 0 && s.total <= 1));
});

test('composeImagePrompts makes one prompt per selected subject', () => {
  const kw = { subjects: ['tree stumps', 'football pitch', 'map'], styles: ['flat vector'], colors: ['forest green'], composition: ['side by side'] };
  const prompts = composeImagePrompts('Deforestation scale.', kw, ['tree stumps', 'map', 'flat vector']);
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /tree stumps/);
  assert.match(prompts[0], /flat vector/);
  assert.doesNotMatch(prompts[0], /forest green/);
});

test('sanitizeSvg strips active content', () => {
  const s = sanitizeSvg('here: <svg viewBox="0 0 1 1"><script>alert(1)</script><rect onclick="x()" width="1"/><image href="http://evil/x.png"/></svg> done');
  assert.ok(s.startsWith('<svg xmlns='));
  assert.doesNotMatch(s, /script|onclick|evil/);
  assert.equal(sanitizeSvg('no svg'), '');
});

test('extractJson reads fenced JSON', () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
});
