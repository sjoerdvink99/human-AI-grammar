import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { computeModelMetrics, confusionMatrix, differenceMatrix, selectConceptPatches, tcavScores, applyExtractor } from "../tools/metrics.ts";
import { gridLayout, tsne } from "../tools/layout.ts";
import { extractJson } from "../model.ts";
import { augmentPatch, AUGMENTATIONS } from "../tools/augment.ts";
import { scoreConcept } from "../conceptModel.ts";

const classes = ["a", "b"];

test("tool_4 evaluate: confusion matrix and class metrics", () => {
  const gt = ["a", "a", "b", "b"], pred = ["a", "b", "b", "b"];
  assert.deepEqual(confusionMatrix(gt, pred, classes), [[1, 1], [0, 2]]);
  const m = computeModelMetrics(gt, pred, classes);
  assert.equal(m.accuracy, 0.75);
  assert.equal(m.rows[0].recall, 0.5);
  assert.equal(m.rows[1].precision, 2 / 3);
});

test("tool_4 evaluate: difference matrix is other − base", () => {
  assert.deepEqual(differenceMatrix([[1, 1], [0, 2]], [[2, 0], [1, 1]]), [[1, -1], [1, -1]]);
});

test("tool_4 select: top concept patches above threshold, sorted", () => {
  assert.deepEqual(selectConceptPatches({ x: 0.9, y: 0.4, z: 0.95, w: 0.6 }, 0.5, 2), ["z", "x"]);
});

test("model_2 evaluate: forward pass is a sigmoid of the linear score", () => {
  assert.ok(Math.abs(applyExtractor([2, -1], 0, [1, 0]) - 1 / (1 + Math.exp(-2))) < 1e-9);
  const s = scoreConcept({ layer: "all", dims: ["a", "b"], weights: [10, 0], bias: -5, trainAccuracy: 1, note: "" }, { p: [1, 0], q: [0, 1] });
  assert.ok(s.p > 0.99 && s.q < 0.01);
});

test("tool_4 TCAV: a concept aligned with class b's feature influences b, not a", () => {
  const acts: number[][] = [], pred: string[] = [];
  for (let i = 0; i < 40; i++) {
    const isB = i % 2 === 0;
    acts.push([isB ? 0.8 + (i % 5) * 0.03 : 0.1, isB ? 0.1 : 0.8, (i % 7) / 7]);
    pred.push(isB ? "b" : "a");
  }
  const t = tcavScores(acts, pred, classes, [1, 0, 0]);
  assert.ok(t[1].score > 0.9, `b score ${t[1].score}`);
  assert.ok(t[0].score < 0.1, `a score ${t[0].score}`);
});

test("tool_2 translate: t-SNE separates clusters and the grid has no overlaps", () => {
  const X: number[][] = [];
  for (let i = 0; i < 60; i++) X.push(i < 30 ? [0 + (i % 3) * 0.01, 0] : [1, 1 + (i % 3) * 0.01]);
  const Y = tsne(X, 10, 300);
  const mean = (a: [number, number][]) => [a.reduce((s, p) => s + p[0], 0) / a.length, a.reduce((s, p) => s + p[1], 0) / a.length];
  const [m1, m2] = [mean(Y.slice(0, 30)), mean(Y.slice(30))];
  const spread = Math.max(...Y.slice(0, 30).map((p) => Math.hypot(p[0] - m1[0], p[1] - m1[1])));
  assert.ok(Math.hypot(m1[0] - m2[0], m1[1] - m2[1]) > spread, "clusters should be apart");
  const { cells, cols, rows } = gridLayout(Y);
  const keys = new Set(cells.map((c) => `${c.x},${c.y}`));
  assert.equal(keys.size, cells.length);
  assert.ok(cells.every((c) => c.x >= 0 && c.x < cols && c.y >= 0 && c.y < rows));
});

test("model output parsing tolerates code fences", () => {
  assert.deepEqual(extractJson('Sure:\n```json\n{"a":1}\n```'), { a: 1 });
});

test("tool_3 expand: produces one file per augmentation", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aug-"));
  const src = path.join(dir, "p.png");
  await sharp({ create: { width: 40, height: 40, channels: 3, background: "#f00" } }).png().toFile(src);
  const outs = await augmentPatch(src, `test_${Date.now()}`);
  assert.equal(outs.length, AUGMENTATIONS.length);
  for (const o of outs) {
    const m = await sharp(o).metadata();
    assert.equal(m.width, 40);
    fs.rmSync(o);
  }
});
