import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifySketch, selectData, isClick } from '../shared/sketch.js';
import {
  selectFactTypes, extractFacts, isAmbiguousComparison, expandComparisons, extractComparisonFacts,
} from '../shared/facts.js';
import { factsToText, comparisonsToText } from '../shared/templates.js';
import { inventedNumbers } from '../server/prompts.js';

const circle = (cx, cy, r, n = 40) =>
  Array.from({ length: n + 1 }, (_, k) => [cx + r * Math.cos((2 * Math.PI * k) / n), cy + r * Math.sin((2 * Math.PI * k) / n)]);
const line = (x0, y0, x1, y1, n = 20) => Array.from({ length: n + 1 }, (_, k) => [x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);

const grouped = {
  mark: 'bar',
  data: [
    { q: 'Q1', p: 'A', v: 10 }, { q: 'Q1', p: 'B', v: 20 },
    { q: 'Q2', p: 'A', v: 30 }, { q: 'Q2', p: 'B', v: 5 },
    { q: 'Q3', p: 'A', v: 40 }, { q: 'Q3', p: 'B', v: 25 },
  ],
  encoding: { x: { field: 'q', type: 'ordinal' }, y: { field: 'v', type: 'quantitative' }, color: { field: 'p' } },
};
// fake bar geometry: 20px wide bars at x = 100*i, tall from y=200 up
const barMarks = grouped.data.map((r, i) => ({ i, kind: 'bar', x: 100 + i * 40, y: 300 - r.v * 5, w: 20, h: r.v * 5 }));

test('tool_1 assign: closed vs open sketches', () => {
  assert.equal(classifySketch(circle(100, 100, 30)), 'closed');
  assert.equal(classifySketch(line(0, 0, 200, 50)), 'open');
  assert.equal(isClick([[1, 1], [2, 2]]), true);
});

test('tool_1 select: lasso picks enclosed bars, stroke picks crossed bars', () => {
  const lasso = circle(110, 280, 18); // around bar 0 bottom
  const s1 = selectData(grouped, barMarks, lasso, 'closed');
  assert.deepEqual(s1.map((r) => r._i), [0]);
  const stroke = line(90, 290, 330, 290); // crosses all bars near the bottom
  const s2 = selectData(grouped, barMarks, stroke, 'open');
  assert.equal(s2.length, 6);
});

test('tool_2 + tool_3: single item → value/rank, and process 2 triggers', () => {
  const subset = [{ ...grouped.data[2], _i: 2 }];
  const types = selectFactTypes(grouped, subset);
  assert.deepEqual(types, ['value', 'rank']);
  const facts = extractFacts(grouped, subset, types);
  const text = factsToText(facts);
  assert.match(text.join(' '), /A in Q2 has a v of 30/);
  assert.equal(isAmbiguousComparison(grouped, subset), true);

  const opts = expandComparisons(grouped, subset);
  assert.deepEqual(opts.map((o) => o.kind), ['same_group', 'same_x', 'all']);
  assert.equal(opts[0].others.length, 2);
  assert.equal(opts[1].others.length, 1);
  const cf = extractComparisonFacts(grouped, opts);
  assert.equal(cf[1].rank, 1);
  const drafts = comparisonsToText(cf);
  assert.equal(drafts.length, 3);
  assert.match(drafts[1], /other p values in Q2/);
});

test('tool_2: trend fact for one series over ordered x', () => {
  const subset = grouped.data.map((r, i) => ({ ...r, _i: i })).filter((r) => r.p === 'A');
  const types = selectFactTypes(grouped, subset);
  assert.ok(types.includes('trend'));
  const facts = extractFacts(grouped, subset, types);
  const trend = facts.find((f) => f.type === 'trend');
  assert.equal(trend.params.direction, 'increasing');
  assert.match(factsToText([trend])[0], /increases from 10 in Q1 to 40 in Q3/);
});

test('tool_2: correlation on scatter selection', () => {
  const spec = {
    mark: 'point',
    data: Array.from({ length: 10 }, (_, i) => ({ hp: 50 + i * 10, mpg: 40 - i * 2 })),
    encoding: { x: { field: 'hp', type: 'quantitative' }, y: { field: 'mpg', type: 'quantitative' } },
  };
  const subset = spec.data.map((r, i) => ({ ...r, _i: i }));
  const facts = extractFacts(spec, subset, selectFactTypes(spec, subset));
  assert.equal(facts[0].type, 'correlation');
  assert.match(factsToText(facts)[0], /strong negative correlation/);
  assert.equal(isAmbiguousComparison(spec, [subset[0]]), false);
});

test('model output validation rejects invented numbers', () => {
  const drafts = ['A has a v of 30.', 'A ranks 2nd of 3 in v.'];
  assert.deepEqual(inventedNumbers('A reaches 30, second of 3.', drafts), []);
  assert.deepEqual(inventedNumbers('A reaches 31 units.', drafts), ['31']);
});
