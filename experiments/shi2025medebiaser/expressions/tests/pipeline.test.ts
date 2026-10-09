import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, IMAGE_SIZE } from '../shared/types.ts';
import { encodeMask, decodeMask, translateCooccurrence, maskToPatchCoverage, insideFraction } from '../shared/translate.ts';
import { generateShapes, SHAPE_LABELS } from '../server/data/synthetic.ts';
import { imageToPatches, backward, bceLoss, initClassifier, zeroGrads } from '../server/ml/classifier.ts';
import { extractLabelStatistics } from '../server/tools/extract.ts';
import { decomposeDataset } from '../server/tools/decompose.ts';
import { trainClassifier } from '../server/tools/train.ts';
import { computeHeatmaps } from '../server/tools/heatmaps.ts';
import { rankCases } from '../server/tools/rank.ts';
import { metricsFor } from '../server/tools/evaluate.ts';
import { heatmapToMask, masksToTargets } from '../server/tools/masks.ts';
import { assignLabels } from '../server/model/assign.ts';
import { extractJson } from '../server/model/claude.ts';

const data = generateShapes(300, 1);
const ids = data.map((_, i) => `img${i}`);
const patches = new Map(ids.map((id, i) => [id, imageToPatches(data[i].rgb)]));
const rows = new Map(ids.map((id, i) => [id, data[i].labels]));
const P = (id: string) => patches.get(id)!;
const Y = (id: string) => rows.get(id)!;

describe('tools', () => {
  it('extracts label statistics and the co-occurrence view', () => {
    const labels = { labelNames: SHAPE_LABELS, rows: Object.fromEntries(rows) };
    const s = extractLabelStatistics(labels, ids);
    expect(s.imageCount).toBe(300);
    expect(s.cooccurrence[1][2]).toBeGreaterThan(s.cooccurrence[0][2]); // square–triangle correlation
    const v = translateCooccurrence(s);
    expect(v.cells).toHaveLength(16);
  });

  it('decomposes into disjoint splits', () => {
    const sp = decomposeDataset(ids, { trainFraction: 0.6, valFraction: 0.2, seed: 3 });
    expect(sp.train.length + sp.val.length + sp.test.length).toBe(300);
    expect(new Set([...sp.train, ...sp.val, ...sp.test]).size).toBe(300);
  });

  it('mask encoding round-trips and coverage works', () => {
    const m = new Uint8Array(IMAGE_SIZE * IMAGE_SIZE);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) m[y * IMAGE_SIZE + x] = 1;
    expect(decodeMask(encodeMask(m))).toEqual(m);
    const cov = maskToPatchCoverage(m);
    expect(cov[0]).toBe(1);
    expect(cov[48]).toBe(0);
    expect(insideFraction(cov.map((c) => (c === 1 ? 1 : 0)), cov)).toBe(1);
  });

  it('gradient matches finite differences', () => {
    const w = initClassifier('mlp-cam-small', 4, 1);
    const g = zeroGrads(w);
    const target = [{ label: 0, coverage: new Array(49).fill(0).map((_, i) => (i < 10 ? 1 : 0)) }];
    backward(w, P('img0'), Y('img0'), [], 0, g);
    const i = 5;
    const eps = 1e-3;
    const orig = w.W2[i];
    w.W2[i] = orig + eps;
    const lp = bceLoss(w, P('img0'), Y('img0'));
    w.W2[i] = orig - eps;
    const lm = bceLoss(w, P('img0'), Y('img0'));
    w.W2[i] = orig;
    expect(g.W2[i]).toBeCloseTo((lp - lm) / (2 * eps), 2);
    expect(target.length).toBe(1);
  });

  it('extracts JSON from model replies', () => {
    expect(extractJson('Sure:\n```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  });
});

describe('full loop', () => {
  it('trains, predicts, ranks, refines with masks and evaluates', async () => {
    const config = { ...DEFAULT_CONFIG, epochs: 25 };
    const split = decomposeDataset(ids, config);
    const base = await trainClassifier({ arch: 'mlp-cam-small', labelCount: 4, config, trainIds: split.train, valIds: split.val, patches: P, labels: Y });
    const pred = await assignLabels({ classifierId: 'c1', weights: base.weights, imageIds: ids, labelNames: SHAPE_LABELS, threshold: 0.5, patches: P, imageDir: '.' });
    const before = metricsFor(pred, SHAPE_LABELS, split.test, Y);
    console.log('before macro F1', before.macro.f1.toFixed(3), before.perLabel.map((m) => `${m.label}:${m.f1.toFixed(2)}`).join(' '));
    expect(before.macro.auc).toBeGreaterThan(0.7);

    const heat = computeHeatmaps('c1', base.weights, ids, P);
    const ranked = rankCases(pred, 0, 'highest_loss', split.train, Y);
    expect(ranked.length).toBeGreaterThan(0);

    // "annotate" circle images: mask = the circle region (bounding square around the non-background shape is unknown,
    // so use the complement of the tag corner as a coarse mask)
    const circleTrain = split.train.filter((id) => Y(id)[0] === 1).slice(0, 25);
    const mask = new Uint8Array(IMAGE_SIZE * IMAGE_SIZE);
    for (let y = 0; y < IMAGE_SIZE; y++) for (let x = 0; x < IMAGE_SIZE; x++) mask[y * IMAGE_SIZE + x] = x >= 16 || y >= 16 ? 1 : 0;
    const enc = encodeMask(mask);
    const targets = masksToTargets(circleTrain.map((imageId) => ({ imageId, labelIndex: 0, mask: enc })));
    const refined = await trainClassifier({
      arch: 'mlp-cam-small', labelCount: 4, config: { ...config, refineFrom: 'current' }, trainIds: split.train, valIds: split.val,
      patches: P, labels: Y, targets, init: base.weights,
    });
    const heat2 = computeHeatmaps('c2', refined.weights, ids, P);
    const cov = maskToPatchCoverage(mask);
    const avgInside = (h: typeof heat) => {
      const v = circleTrain.map((id) => insideFraction(h.grids[id][0], cov) ?? 0);
      return v.reduce((a, b) => a + b, 0) / v.length;
    };
    console.log('inside before', avgInside(heat).toFixed(3), 'after', avgInside(heat2).toFixed(3));
    expect(avgInside(heat2)).toBeGreaterThanOrEqual(avgInside(heat) - 1e-6);
    const pred2 = await assignLabels({ classifierId: 'c2', weights: refined.weights, imageIds: ids, labelNames: SHAPE_LABELS, threshold: 0.5, patches: P, imageDir: '.' });
    const after = metricsFor(pred2, SHAPE_LABELS, split.test, Y);
    console.log('after macro F1', after.macro.f1.toFixed(3), after.perLabel.map((m) => `${m.label}:${m.f1.toFixed(2)}`).join(' '));
    expect(heatmapToMask(heat.grids[circleTrain[0]][0]).length).toBe(IMAGE_SIZE * IMAGE_SIZE);
  }, 120_000);
});
