import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { compile } from 'vega-lite';
import { loadTable, extractMetadata, parseCsv } from '../server/data.js';
import { validateSteps, extractPrefix, nextStep, STEPS } from '../server/steps.js';
import { composeSpec, specToProps, propsToSpec } from '../server/compose.js';
import { selectValid } from '../server/pipeline.js';
import { loadSeeds, mergeGenerated, extractStepExamples, composePairs, selectPairs, parseConfig, loadConfig } from '../server/training.js';
import { trainModel1, retrieve } from '../server/fewshot.js';

const meta = (id) => extractMetadata(loadTable(id));

test('tool_2 extract infers column types', () => {
  const m = meta('sample:sales');
  const types = Object.fromEntries(m.columns.map((c) => [c.name, c.type]));
  assert.deepEqual(types, { date: 'temporal', region: 'nominal', product: 'nominal', category: 'nominal', units: 'quantitative', revenue: 'quantitative' });
});

test('parseCsv rejects empty input', () => {
  assert.throws(() => parseCsv(''));
});

test('every seed chart is valid and compiles', () => {
  for (const s of loadSeeds()) {
    const m = meta(s.table);
    assert.deepEqual(validateSteps(s.steps, m), [], s.id);
    assert.equal(nextStep(s.steps), null);
    compile(composeSpec(s.steps, m));
  }
});

test('validation rejects unknown columns and bad encodings', () => {
  const m = meta('sample:sales');
  assert.ok(validateSteps({ columns: ['nope'] }, m).length);
  const s = loadSeeds()[0];
  assert.ok(validateSteps({ ...s.steps, encoding: { x: 'units' } }, m).length);
  assert.ok(validateSteps({ ...s.steps, mark: 'arc' }, m).length);
});

test('tool_2 select drops incomplete and duplicate candidates', () => {
  const m = meta('sample:sales');
  const s = loadSeeds()[0];
  const kept = selectValid([{ id: 'a', steps: s.steps }, { id: 'b', steps: s.steps }, { id: 'c', steps: { columns: ['region'] } }], m);
  assert.deepEqual(kept.map((k) => k.id), ['a']);
});

test('tool_2 extract keeps the prefix', () => {
  const s = loadSeeds()[0].steps;
  assert.deepEqual(Object.keys(extractPrefix(s, 'aggregate')), ['columns', 'filters', 'aggregate']);
});

test('spec <-> property record round trip', () => {
  for (const s of loadSeeds()) {
    const m = meta(s.table);
    const spec = composeSpec(s.steps, m);
    const back = propsToSpec(specToProps(spec), s.table);
    assert.deepEqual(back.encoding, spec.encoding, s.id);
    assert.deepEqual(back.transform, spec.transform, s.id);
  }
});

test('P6 pipeline: extract, compose, select, train, retrieve', () => {
  const r2File = new URL('../data/model/r2.json', import.meta.url);
  const saved = fs.existsSync(r2File) ? fs.readFileSync(r2File) : null;
  const recs = loadSeeds().map((s, i) => ({ id: `t${i}`, query: `show chart number ${s.id} with ${s.steps.columns.join(' and ')}`, table: s.table, steps: s.steps }));
  const r29 = extractStepExamples(recs);
  assert.equal(r29.length, recs.length * STEPS.length);
  const r30 = composePairs(r29);
  const { train } = selectPairs(r30, { ...parseConfig(loadConfig()), holdout_fraction: 0 });
  assert.equal(train.length, r30.length);
  const model = trainModel1(train, { version: 'base', examples: [] });
  const hits = retrieve(model, 'mark', 'chart with revenue and region', ['region', 'revenue']);
  assert.ok(hits.length > 0);
  assert.ok(hits[0].query.includes('revenue'));
  if (saved) fs.writeFileSync(r2File, saved); else fs.rmSync(r2File);
});

test('tool_1 compose merges and dedupes generated requests', () => {
  const a = [{ id: '1', seedId: 's1', query: 'Total revenue!' }];
  const b = [{ id: '2', seedId: 's1', query: 'total revenue' }, { id: '3', seedId: 's2', query: 'total revenue' }];
  assert.deepEqual(mergeGenerated(a, b).map((x) => x.id), ['1', '3']);
});
