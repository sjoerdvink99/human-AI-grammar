import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateScores, validateKeywords, model2Generate, model3Extract, model4Generate, model6Modify } from '../server/models.js';
import { sanitizeSvg } from '../server/svg.js';
import { parseCommonsResponse } from '../server/tools.js';

test('creative_scores are validated', () => {
  assert.deepEqual(validateScores([1, '5', 10]), [1, 5, 10]);
  assert.throws(() => validateScores([]));
  assert.throws(() => validateScores([0]));
  assert.throws(() => validateScores([11]));
  assert.throws(() => validateScores([1, 2, 3, 4, 5, 6, 7]));
  assert.throws(() => validateScores([2.5]));
});

test('keywords must occur verbatim in the description', () => {
  const d = 'A red lighthouse on a cliff at dusk.';
  assert.deepEqual(validateKeywords(d, ['Red Lighthouse', 'cliff', 'ocean', 'cliff', ' dusk.']), ['Red Lighthouse', 'cliff', 'dusk']);
});

test('model_2 returns one description per creative score', async () => {
  const items = await model2Generate({ designInstruction: 'a lighthouse poster', scores: [2, 9] });
  assert.equal(items.length, 2);
  assert.deepEqual(items.map((i) => i.score), [2, 9]);
  await assert.rejects(model2Generate({ designInstruction: '  ', scores: [2] }));
});

test('model_6 requires a refinement instruction', async () => {
  await assert.rejects(model6Modify({ ideaDescription: 'x', refinementInstruction: '', scores: [3] }));
  assert.equal((await model6Modify({ ideaDescription: 'x', refinementInstruction: 'warmer', scores: [3] })).length, 1);
});

test('model_3 drops invented keywords', async () => {
  const kws = await model3Extract({ descriptions: ['A red lighthouse on a cliff at dusk, variant 1.'] });
  assert.deepEqual(kws, [['red lighthouse', 'cliff', 'dusk']]);
});

test('model_4 output is sanitized SVG', async () => {
  const svg = await model4Generate({ description: 'a lighthouse', keywords: ['lighthouse'] });
  assert.match(svg, /^<svg/);
  assert.doesNotMatch(svg, /script|onclick/i);
});

test('sanitizeSvg rejects non-svg and strips external refs', () => {
  assert.equal(sanitizeSvg('hello'), null);
  const s = sanitizeSvg('```<svg><image href="http://evil/x.png"/><rect fill="url(#g)"/></svg>```');
  assert.doesNotMatch(s, /evil/);
  assert.match(s, /url\(#g\)/);
  assert.match(s, /viewBox/);
});

test('Commons search results are parsed and filtered to bitmaps', () => {
  const r = parseCommonsResponse({ query: { pages: {
    1: { index: 2, title: 'File:B.jpg', imageinfo: [{ mime: 'image/jpeg', thumburl: 'https://upload.wikimedia.org/b.jpg' }] },
    2: { index: 1, title: 'File:A.png', imageinfo: [{ mime: 'image/png', thumburl: 'https://upload.wikimedia.org/a.png' }] },
    3: { index: 3, title: 'File:C.pdf', imageinfo: [{ mime: 'application/pdf', thumburl: 'x' }] },
  } } });
  assert.deepEqual(r.map((x) => x.title), ['A', 'B']);
});
