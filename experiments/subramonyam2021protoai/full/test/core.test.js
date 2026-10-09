import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseCSV, toCSV, buildExamples, mergeModelOutputs, assignErrorTags, tagCounts, applyCondition,
  evalClause, fillTemplate, renderPrototypeHTML, isWidgetVisible, MODEL_COLS,
} from '../public/core.js';
import { MODEL_CATALOG, validateResults, runModel, buildPrompt } from '../lib/models.js';

const emails = parseCSV(fs.readFileSync(new URL('../public/samples/emails.csv', import.meta.url), 'utf8'));
const spam = MODEL_CATALOG.find(m => m.id === 'spam-filter');
const mapping = { inputs: { subject: 'subject', body: 'body' }, groundTruth: 'true_label', positiveLabel: 'spam' };

test('parseCSV handles quotes, commas and round-trips', () => {
  const t = parseCSV('a,b\n"x, y","he said ""hi"""\n1,2\n');
  assert.deepEqual(t.columns, ['a', 'b']);
  assert.equal(t.rows[0].a, 'x, y');
  assert.equal(t.rows[0].b, 'he said "hi"');
  assert.deepEqual(parseCSV(toCSV(t)).rows, t.rows);
  assert.equal(emails.rows.length, 20);
});

test('buildExamples sends only mapped inputs, never ground truth', () => {
  const ex = buildExamples(emails, spam, mapping);
  assert.equal(ex.length, 20);
  assert.deepEqual(Object.keys(ex[0].inputs), ['subject', 'body']);
  assert.throws(() => buildExamples(emails, spam, { inputs: { subject: 'subject' } }), /body/);
});

test('validateResults enforces classes and clamps confidence', () => {
  const batch = [{ index: 1 }, { index: 2 }];
  const ok = validateResults(spam, batch, { results: [
    { index: 2, prediction: 'spam', confidence: 87, explanation: 'x' },
    { index: 1, prediction: 'not_spam', confidence: 0.4, explanation: 'y' },
  ] });
  assert.equal(ok[0].prediction, 'not_spam');
  assert.equal(ok[1].confidence, 0.87);
  assert.throws(() => validateResults(spam, batch, { results: [{ index: 1, prediction: 'ham', confidence: 1, explanation: '' }] }), /Invalid prediction/);
});

test('runModel batches, retries invalid output, and keeps order', async () => {
  const examples = buildExamples(emails, spam, mapping);
  let calls = 0;
  const fake = async (prompt) => {
    calls++;
    assert.ok(!prompt.includes('true_label'));
    const idx = [...prompt.matchAll(/"index":(\d+)/g)].map(m => Number(m[1]));
    if (calls === 1) return { results: [] }; // invalid → retried
    return { results: idx.map(i => ({ index: i, prediction: i % 2 ? 'spam' : 'not_spam', confidence: 0.9, explanation: 'cue' })) };
  };
  const out = await runModel('spam-filter', examples, fake);
  assert.equal(out.length, 20);
  assert.deepEqual(out.map(r => r.index), examples.map(e => e.index));
  assert.ok(buildPrompt(spam, examples.slice(0, 1)).includes('Allowed predictions: spam, not_spam'));
});

test('error tags and conditions', () => {
  const results = emails.rows.map(r => ({ index: r._id, prediction: r._id <= 5 ? 'spam' : 'not_spam', confidence: r._id / 20, explanation: 'e' }));
  const md = mergeModelOutputs(emails, results);
  const tags = assignErrorTags(md, mapping, 'spam');
  assert.equal(tags[1], 'TP');   // spam, predicted spam
  assert.equal(tags[2], 'FP');   // not_spam, predicted spam
  assert.equal(tags[6], 'FN');   // spam, predicted not_spam
  assert.equal(tags[7], 'TN');
  const c = tagCounts(tags);
  assert.equal(c.TP + c.FP + c.FN + c.TN, 20);

  const md2 = applyCondition(md, { name: 'low_confidence', combinator: 'all', clauses: [{ column: MODEL_COLS.confidence, op: '<', value: '0.3' }] });
  assert.ok(md2.columns.includes('low_confidence'));
  assert.deepEqual(md2.conditionColumns, ['low_confidence']);
  assert.equal(md2.rows.filter(r => r.low_confidence).length, 5);
  assert.equal(md.rows[0].low_confidence, undefined, 'model_data_1 is not mutated');
  assert.throws(() => applyCondition(md, { name: 'bad name', clauses: [{ column: 'x', op: '<', value: 1 }] }));
  assert.equal(evalClause({ t: 'a b c' }, { column: 't', op: 'word count <', value: '4' }), true);
  assert.equal(evalClause({ t: 'Spam' }, { column: 't', op: '=', value: 'spam' }), true);
});

test('prototype rendering binds values, escapes, and honours conditions', () => {
  const row = { _id: 1, subject: '<b>hi</b>', [MODEL_COLS.confidence]: 0.42, flag: true };
  assert.equal(fillTemplate('S: {{subject}}', row), 'S: &lt;b&gt;hi&lt;/b&gt;');
  assert.match(fillTemplate('{{model_confidence}}', row), /42%/);
  assert.match(fillTemplate('{{nope}}', row), /missing/);
  const proto = { widgets: [
    { id: 'a', type: 'text', x: 0, y: 0, w: 10, h: 10, text: '{{subject}}' },
    { id: 'b', type: 'alert', x: 0, y: 0, w: 10, h: 10, text: 'careful', visibleIf: { column: 'flag', when: 'true' } },
  ] };
  assert.match(renderPrototypeHTML(proto, row), /careful/);
  assert.doesNotMatch(renderPrototypeHTML(proto, { ...row, flag: false }), /careful/);
  assert.equal(isWidgetVisible(proto.widgets[1], { flag: false }), false);
});
