import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateChallenges, validateFeedback, validateSuggestions, validateAssignments, validateDrawing, drawingToSvg, validateRegion } from '../server/schemas.js';
import { extractJson } from '../server/model.js';

test('challenges: unknown category → other, dedupe, cap at 6', () => {
  const out = validateChallenges({ challenges: [{ label: 'No shade', category: 'heat_and_shade' }, { label: 'no shade', category: 'x' }, { label: 'Cars', category: 'bogus' }] });
  assert.equal(out.length, 2);
  assert.equal(out[1].category, 'other');
  assert.throws(() => validateChallenges({ challenges: [{ label: 'one' }] }));
});

test('feedback: all four dimensions with valid levels required', () => {
  const ok = ['city_requirements', 'feasibility', 'cost', 'climate_impact'].map((d) => ({ dimension: d, level: 'good', reason: 'r' }));
  assert.equal(validateFeedback({ feedback_indicators: ok }).length, 4);
  assert.throws(() => validateFeedback({ feedback_indicators: ok.slice(1) }));
  assert.throws(() => validateFeedback({ feedback_indicators: [{ ...ok[0], level: 'great' }, ...ok.slice(1)] }));
});

test('suggestions: 1–4 strings', () => {
  assert.deepEqual(validateSuggestions({ improvement_suggestions: ['a', '', 'b', 'c', 'd', 'e'] }), ['a', 'b', 'c', 'd']);
  assert.throws(() => validateSuggestions({ improvement_suggestions: [] }));
});

test('assignments: every idea gets a known need', () => {
  assert.deepEqual(validateAssignments({ assignments: [{ id: 'a', need: 'seating' }, { id: 'b', need: 'nope' }] }, ['a', 'b', 'c']), { a: 'seating', b: 'other', c: 'other' });
});

test('drawing is sanitised', () => {
  const d = validateDrawing({ elements: [{ type: 'script', attrs: {} }, { type: 'rect', attrs: { x: 1, y: 2, width: 3, height: 4, fill: 'url(javascript:alert(1))', onload: 'x' } }] });
  assert.equal(d.elements.length, 1);
  assert.deepEqual(d.elements[0].attrs, { x: '1', y: '2', width: '3', height: '4' });
  assert.match(drawingToSvg(d, 10, 10), /<rect x="1"/);
});

test('region validation and JSON extraction', () => {
  assert.throws(() => validateRegion({ x: 0, y: 0, w: 0.001, h: 0.5 }));
  assert.deepEqual(validateRegion({ x: 0.9, y: 0, w: 0.5, h: 0.5 }), { x: 0.9, y: 0, w: 0.09999999999999998, h: 0.5 });
  assert.deepEqual(extractJson('Here:\n```json\n{"a":1}\n```'), { a: 1 });
});
