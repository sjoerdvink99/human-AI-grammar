import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composePrompts, mergeSelection, candidateKeywords } from '../server/pipeline.js';
import { validateLayout, validateRegions, validateSettings, makeValidateExpansions, sanitizeSvg, validateSelection } from '../server/schemas.js';
import { parseJsonFromText } from '../server/provider.js';

test('layout clamps and drops invalid boxes', () => {
  const l = validateLayout({ objects: [{ label: 'sofa', x: 0.9, y: -1, w: 0.5, h: 0.3 }, { label: 'x', x: 'a' }] });
  assert.equal(l.length, 1);
  assert.ok(Math.abs(l[0].w - 0.1) < 1e-9);
  assert.equal(l[0].y, 0);
});
test('regions need 3 points', () => {
  assert.throws(() => validateRegions({ regions: [{ label: 'a', points: [[0, 0], [1, 1]] }] }));
});
test('settings defaults and bounds', () => {
  assert.deepEqual(validateSettings({ variations: 9, structureStrength: 'nope' }).variations, 4);
  assert.equal(validateSettings({}).structureStrength, 'balanced');
});
test('expansions must match count', () => {
  assert.throws(() => makeValidateExpansions(3)({ expansions: ['a', 'b'] }));
  assert.equal(makeValidateExpansions(2)({ expansions: ['a', 'b', 'c'] }).length, 2);
});
test('compose is deterministic and includes instructions', () => {
  const p = composePrompts({ expansions: ['oak floor, warm light.'], brief: 'cabin', settings: validateSettings({ style: 'watercolor' }), keywords: ['cosy'] });
  assert.equal(p[0], 'oak floor, warm light | brief: cabin | style: watercolor | keywords: cosy | structure adherence: balanced');
});
test('tool expand merges keywords without duplicates', () => {
  const sel = validateSelection({ imageId: '1-0', keywords: ['Oak floor', 'cosy'] }, { images: [{ id: '1-0' }] });
  assert.deepEqual(mergeSelection(['cosy'], sel), ['cosy', 'Oak floor']);
  assert.throws(() => validateSelection({ imageId: 'zz' }, { images: [] }));
});
test('candidate keywords split phrases', () => {
  assert.deepEqual(candidateKeywords('oak floor, warm amber light; linen sofa.'), ['oak floor', 'warm amber light', 'linen sofa']);
});
test('svg sanitiser strips scripts and handlers', () => {
  const s = sanitizeSvg('here: <svg viewBox="0 0 1 1"><script>x</script><rect onclick="x()" /><image href="http://e/x.png"/></svg> done');
  assert.ok(!/script|onclick|http:\/\/e/.test(s));
  assert.ok(s.includes('xmlns'));
});
test('json parsing tolerates fences', () => {
  assert.deepEqual(parseJsonFromText('Sure:\n```json\n{"a":[1]}\n```'), { a: [1] });
});
