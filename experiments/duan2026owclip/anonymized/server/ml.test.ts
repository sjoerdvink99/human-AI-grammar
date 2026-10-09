import { test } from "node:test";
import assert from "node:assert/strict";
import * as ml from "./ml.ts";
import { decomposePhrases, composePhrasePrompt } from "./pipeline.ts";

test("kmeans separates two blobs", () => {
  const vs = [[0, 0], [0.1, 0], [0, 0.1], [5, 5], [5.1, 5], [5, 5.1]];
  const a = ml.kmeans(vs, 2);
  assert.equal(new Set(a.slice(0, 3)).size, 1);
  assert.equal(new Set(a.slice(3)).size, 1);
  assert.notEqual(a[0], a[3]);
});

test("pca2 returns 2-D coordinates", () => {
  const xy = ml.pca2([[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0]]);
  assert.equal(xy.length, 4);
  assert.equal(xy[0].length, 2);
});

test("selectCandidates applies r20 thresholds", () => {
  const r = ml.selectCandidates({ a: 0.9, b: 0.5, c: 0.1, d: 0.8 }, { posMin: 0.7, negMax: 0.3, maxPerGroup: 10 });
  assert.deepEqual(r.positives, ["a", "d"]);
  assert.deepEqual(r.negatives, ["c"]);
});

test("trainLogistic + evaluate learns a separable concept", () => {
  const X = [[1, 0], [0.9, 0.1], [0.8, 0.2], [0, 1], [0.1, 0.9], [0.2, 0.8]];
  const y = [1, 1, 1, 0, 0, 0];
  const { weights, bias } = ml.trainLogistic(X, y, [1, 0], ml.meanVector(X));
  const probs = X.map((x) => ml.predict(weights, bias, x));
  const m = Object.fromEntries(ml.evaluateClassifier(probs, y).map((x) => [x.name, x.value]));
  assert.equal(m.accuracy, 1);
  assert.equal(m.AUC, 1);
});

test("expandTrainingSet keeps every selection with a label", () => {
  const rows = ml.expandTrainingSet(["p1", "p2", "p3", "p4"], ["n1", "n2", "n3"]);
  assert.equal(rows.length, 7);
  assert.ok(rows.some((r) => r.split === "test" && r.label === 1));
  assert.ok(rows.some((r) => r.split === "test" && r.label === 0));
});

test("decomposePhrases strips numbering and dedupes", () => {
  const p = decomposePhrases("1. Red stripes\n2) red stripes\n- round shape\n\n3. glossy surface");
  assert.deepEqual(p, ["Red stripes", "round shape", "glossy surface"]);
  assert.match(composePhrasePrompt("striped"), /"striped"/);
});
