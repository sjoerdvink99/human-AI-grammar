// Tests for every deterministic transformation of the design. model_1 (the generative
// translate step) is stubbed with a fixed vector so the suite needs no model calls.

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  capabilityGraph,
  librarySnippets,
  taskDescriptions,
  usageGraph,
} from '../server/data/dataset.js';
import { compose } from '../server/pipeline/compose.js';
import { evaluate } from '../server/pipeline/evaluate.js';
import { CODE_FEATURES, extract } from '../server/pipeline/extract.js';
import { composeFeatures, FEATURE_DIM } from '../server/pipeline/features.js';
import { predict, setHyper, train } from '../server/pipeline/gnn.js';
import { modify, validateEdits } from '../server/pipeline/modify.js';
import { SEMANTIC_AXES } from '../server/pipeline/translate.js';

const r1_1 = capabilityGraph();
const r2_1 = usageGraph();
const r3_1 = librarySnippets();
const r4_1 = taskDescriptions();

// Stand-in for [model_1 translate]: deterministic, same shape as the real output.
const r7_1 = r4_1.map((task, index) => ({
  id: task.id,
  vector: SEMANTIC_AXES.map((_, axis) => ((index * 7 + axis * 3) % 10) / 10),
}));

test('[tool_1 compose] merges r1_1 and r2_1 into r5_1 and holds out serves edges', () => {
  const r5_1 = compose(r1_1, r2_1);
  assert.ok(r5_1.nodes.length > 100);
  assert.ok(r5_1.heldOut.length > 0);
  const ids = new Set(r5_1.nodes.map((node) => node.id));
  for (const link of r5_1.links) {
    assert.ok(ids.has(link.source), `${link.source} is a node`);
    assert.ok(ids.has(link.target), `${link.target} is a node`);
  }
  const trainKeys = new Set(
    r5_1.links.filter((link) => link.relation === 'serves').map((link) => `${link.source}|${link.target}`),
  );
  for (const edge of r5_1.heldOut) {
    assert.ok(!trainKeys.has(`${edge.source}|${edge.target}`), 'held-out edges are not in the graph');
  }
  assert.equal(
    trainKeys.size + r5_1.heldOut.length,
    r2_1.links.filter((link) => link.relation === 'serves').length,
  );
  // The split is deterministic.
  assert.deepEqual(compose(r1_1, r2_1).heldOut, r5_1.heldOut);
});

test('[tool_1 extract] gives every library a bounded code descriptor r6_1', () => {
  const r6_1 = extract(r3_1);
  assert.equal(r6_1.length, r3_1.length);
  for (const entry of r6_1) {
    assert.equal(entry.vector.length, CODE_FEATURES.length);
    for (const value of entry.vector) {
      assert.ok(value >= 0 && value <= 1, `${entry.id} component in range`);
    }
  }
  // Different snippets give different descriptors.
  assert.notDeepEqual(r6_1[0].vector, r6_1[1].vector);
});

test('[tool_1 compose] places r6_1 and r7_1 in the right blocks of r8_1', () => {
  const r5_1 = compose(r1_1, r2_1);
  const r6_1 = extract(r3_1);
  const r8_1 = composeFeatures(r5_1, r6_1, r7_1);
  assert.equal(r8_1.length, r5_1.nodes.length);
  for (const entry of r8_1) assert.equal(entry.vector.length, FEATURE_DIM);

  const library = r8_1.find((entry) => entry.id === 'express');
  const code = r6_1.find((entry) => entry.id === 'express').vector;
  assert.deepEqual(library.vector.slice(5, 5 + CODE_FEATURES.length), code);
  // A library carries no task block.
  assert.deepEqual(
    library.vector.slice(5 + CODE_FEATURES.length, 5 + CODE_FEATURES.length + SEMANTIC_AXES.length),
    SEMANTIC_AXES.map(() => 0),
  );

  const task = r8_1.find((entry) => entry.id === 'build a json api');
  assert.deepEqual(
    task.vector.slice(5 + CODE_FEATURES.length, 5 + CODE_FEATURES.length + SEMANTIC_AXES.length),
    r7_1.find((entry) => entry.id === 'build a json api').vector,
  );
});

test('[model_2 train] reduces its loss, and [model_2 predict] ranks held-out fits above chance', () => {
  setHyper({ epochs: 600, learningRate: 8 });
  const r5_1 = compose(r1_1, r2_1);
  const r8_1 = composeFeatures(r5_1, extract(r3_1), r7_1);
  const r9_1 = train(r5_1, r8_1);
  assert.ok(r9_1.history.at(-1).loss < r9_1.history[0].loss, 'loss decreases');
  assert.equal(r9_1.W.length, FEATURE_DIM);
  assert.equal(r9_1.relation.length, r9_1.dims.embed);

  const { predictions, explanations } = predict(r5_1, r8_1, r9_1);
  const libraries = r5_1.nodes.filter((node) => node.type === 'library').length;
  const tasks = r5_1.nodes.filter((node) => node.type === 'task').length;
  assert.equal(predictions.rows.length, libraries * tasks);
  for (const row of predictions.rows) {
    assert.ok(row.score >= 0 && row.score <= 1);
  }
  assert.ok(explanations.length > 0);
  for (const explanation of explanations) {
    const ids = new Set(explanation.nodes.map((node) => node.id));
    for (const link of explanation.links) {
      assert.ok(ids.has(link.source) && ids.has(link.target), 'subgraph is closed');
    }
  }

  const r12_1 = evaluate(predictions, explanations);
  assert.ok(r12_1.rows[0].auroc > 0.6, `AUROC ${r12_1.rows[0].auroc} beats chance`);
  assert.equal(r12_1.rows[0].group, 'overall');
});

test('[tool_1 evaluate] computes AUROC correctly on a known table', () => {
  const rows = [
    { task: 't', category: 'c', score: 0.9, known: false, heldOut: true },
    { task: 't', category: 'c', score: 0.8, known: false, heldOut: false },
    { task: 't', category: 'c', score: 0.2, known: false, heldOut: false },
    { task: 't', category: 'c', score: 0.7, known: true, heldOut: false },
  ];
  const result = evaluate({ columns: [], rows });
  assert.equal(result.rows[0].auroc, 1);
  assert.equal(result.rows[0].mrr, 1);
  assert.equal(result.rows[0].hits_at_5, 1);
  assert.equal(result.rows[0].heldOut, 1);
  assert.equal(result.rows[0].candidates, 3);
});

test('[tool_1 modify] applies r24_1 without touching r5_1', () => {
  const r5_1 = compose(r1_1, r2_1);
  const before = r5_1.links.length;
  const r5_2 = modify(
    r5_1,
    { edits: [{ op: 'add_edge', source: 'duckdb', relation: 'provides', target: 'dataframe' }] },
    'duckdb exposes a dataframe-like API',
  );
  assert.equal(r5_1.links.length, before, 'r5_1 is unchanged');
  assert.equal(r5_2.links.length, before + 1);
  assert.equal(r5_2.edits[0].effect, 'added');
  assert.equal(r5_2.rationale, 'duckdb exposes a dataframe-like API');
  assert.deepEqual(r5_2.heldOut, r5_1.heldOut, 'the evaluation split is carried forward');

  const removed = modify(r5_1, {
    edits: [{ op: 'remove_edge', source: 'express', relation: 'provides', target: 'routing' }],
  });
  assert.equal(removed.links.length, before - 1);
  assert.equal(removed.edits[0].effect, 'removed');
});

test('r24_1 is validated before it is applied', () => {
  const r5_1 = compose(r1_1, r2_1);
  const bad = [
    [{}, /at least one edit/],
    [{ edits: [{ op: 'nope', source: 'express', relation: 'provides', target: 'routing' }] }, /add_edge or remove_edge/],
    [{ edits: [{ op: 'add_edge', source: 'express', relation: 'wat', target: 'routing' }] }, /unknown relation/],
    [{ edits: [{ op: 'add_edge', source: 'nope', relation: 'provides', target: 'routing' }] }, /unknown node/],
    [{ edits: [{ op: 'add_edge', source: 'express', relation: 'serves', target: 'build a json api' }] }, /cannot be edited/],
  ];
  for (const [record, pattern] of bad) {
    assert.throws(() => validateEdits(r5_1, record), pattern);
  }
});
