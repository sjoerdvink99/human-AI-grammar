// Process 1 with the deterministic mock model (no CLI call).
process.env.MOCK_MODEL = '1';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTable, extractMetadata } from '../server/data.js';
import { model1Select, model1Expand, selectValid } from '../server/pipeline.js';
import { STEPS } from '../server/steps.js';

test('model_1 select + 5 expands + tool select yields a complete chart', async () => {
  const meta = extractMetadata(loadTable('sample:sales'));
  let c = await model1Select({ meta, query: 'revenue by region' });
  for (let i = 1; i < STEPS.length; i++) c = await model1Expand({ meta, query: 'revenue by region', candidates: c });
  const kept = selectValid(c, meta);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].steps.mark, 'bar');
});
