import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRegion, validateRatings, validateSpec } from '../server/validate.js';

const svg = '<svg viewBox="0 0 400 300"></svg>';
test('region is clipped to the viewBox', () => {
  assert.deepEqual(validateRegion({ x: -10, y: 280, width: 100, height: 100 }, svg), { x: 0, y: 280, width: 90, height: 20 });
});
test('region outside or tiny is rejected', () => {
  assert.throws(() => validateRegion({ x: 500, y: 0, width: 10, height: 10 }, svg));
  assert.throws(() => validateRegion({ x: 0, y: 0, width: 1, height: 1 }, svg));
});
test('ratings must be 1..5 and match attributes', () => {
  const attrs = [{ facet: 'mood', value: 'calm' }];
  assert.deepEqual(validateRatings([{ importance: 4 }], attrs), [{ facet: 'mood', value: 'calm', importance: 4 }]);
  assert.throws(() => validateRatings([{ importance: 7 }], attrs));
  assert.throws(() => validateRatings([], attrs));
});
test('spec requires title, purpose and format', () => {
  assert.throws(() => validateSpec({ title: 'x', purpose: 'poster' }));
  const s = validateSpec({ title: 'Jazz', purpose: 'poster', format: 'portrait', keyAttributes: 'warm, serif' });
  assert.deepEqual(s.keyAttributes, ['warm', 'serif']);
});
