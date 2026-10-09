import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { KG } from '../shared/types.ts';
import { generate } from './data/generate.ts';
import { Mat, Tape } from './gnn/autodiff.ts';
import { trainModel } from './gnn/rgcn.ts';
import { composeKnowledgeGraph, pairKey, splitPairs } from './pipeline/compose.ts';
import { evaluate } from './pipeline/evaluate.ts';
import { extractSequenceFeatures } from './pipeline/kmer.ts';
import { applyStrategy } from './pipeline/modify.ts';
import { PathExplainer } from './pipeline/paths.ts';
import { mulberry32 } from './util/random.ts';

test('k-mer features are normalised frequencies', () => {
  const f = extractSequenceFeatures({ g: 'AAAAC' }, 3);
  assert.equal(f.g.length, 64);
  assert.ok(Math.abs(f.g.reduce((s, x) => s + x, 0) - 1) < 1e-9);
  assert.equal(f.g[0], 2 / 3); // AAA twice of three 3-mers
});

test('autodiff gradient of matmul+relu+bce matches finite differences', () => {
  const rnd = mulberry32(1);
  const W = Mat.randn(3, 2, rnd, 1);
  const X = Mat.randn(4, 3, rnd, 1);
  const d = Mat.fill(1, 2, 0.7);
  const bias = Mat.fill(1, 1, 0.1);
  const pa = Int32Array.from([0, 1]);
  const pb = Int32Array.from([2, 3]);
  const labels = Float64Array.from([1, 0]);
  const loss = () => {
    const t = new Tape();
    const out = t.bce(t.pairLogits(t.relu(t.matmul(X, W)), d, bias, pa, pb), labels);
    return { t, out };
  };
  const { t, out } = loss();
  W.grad.fill(0);
  t.backward(out);
  const eps = 1e-6;
  for (let i = 0; i < W.data.length; i++) {
    const orig = W.data[i];
    W.data[i] = orig + eps;
    const up = loss().out.data[0];
    W.data[i] = orig - eps;
    const dn = loss().out.data[0];
    W.data[i] = orig;
    assert.ok(Math.abs((up - dn) / (2 * eps) - W.grad[i]) < 1e-5, `grad mismatch at ${i}`);
  }
});

test('process 1 + 3 backend: train, explain, prune, retrain', async () => {
  const { sl, kg: proteinKg, sequences } = generate();
  const split = splitPairs(sl);
  const kg: KG = composeKnowledgeGraph(proteinKg, split);
  assert.equal(kg.edges.length, proteinKg.edges.length + split.train.length);
  const seq = extractSequenceFeatures(sequences);
  const forbid = new Set(sl.pairs.map((p) => pairKey(p.a, p.b)));
  const model = await trainModel(kg, seq, split.train.map((p) => [p.a, p.b]), forbid, { epochs: 60 });
  assert.ok(model.lossHistory.at(-1)! < model.lossHistory[0]);
  const perf = evaluate(model, sl, split);
  assert.ok(perf.find((m) => m.metric === 'AUROC')!.value > 0.5);

  const explainer = new PathExplainer(kg, model);
  const paths = explainer.explain('BRCA1', 'PARP1');
  assert.ok(paths.length > 0);
  for (const p of paths) {
    assert.equal(p.nodes[0], 'BRCA1');
    assert.equal(p.nodes.at(-1), 'PARP1');
    assert.ok(p.nodes.length <= 4);
    assert.ok(!(p.nodes.length === 2 && p.relations[0] === 'synthetic_lethal_with'), 'direct SL label is excluded');
  }

  const { kg: kg2, removed } = applyStrategy(kg, { scope: 'relation_via_node', metapath: '', relation: 'has_function', nodeId: 'MF:protein_binding' }, paths);
  assert.ok(removed.length > 0);
  assert.ok(!kg2.edges.some((e) => e.relation === 'has_function' && e.target === 'MF:protein_binding'));
  const all = applyStrategy(kg, { scope: 'metapath_all', metapath: paths[0].metapath }, paths);
  assert.ok(paths[0].edgeIds.every((id) => all.removed.includes(id)));
});
