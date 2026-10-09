// End-to-end test of all five processes with a stub model provider (no CLI calls).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'systemx-'));
fs.cpSync(path.resolve('data/datasets/shapes'), path.join(tmp, 'datasets/shapes'), { recursive: true });
process.env.DATA_DIR = tmp;
process.env.NO_LISTEN = '1';

const { setProvider } = await import('../server/model/provider.ts');
const store = await import('../server/store.ts');
const { analyse } = await import('../server/index.ts');
const { tool6EvaluateAnnotations } = await import('../server/pipeline/process4.ts');
const { tool7Select, tool7Augment, tool7Train } = await import('../server/pipeline/process5.ts');
const { tool5SelectCluster, tool5RenderOverlay } = await import('../server/pipeline/process3.ts');
const { extractJson } = await import('../server/model/provider.ts');

const info = store.loadDataset('shapes');
const meta = new Map(info.images.map((i) => [i.file, i]));
const K = info.concepts.length;
const fullGrid = Array(16).fill(1);
const objGrid = Array.from({ length: 16 }, (_, c) => (c === 5 || c === 6 ? 1 : 0));

// Stub backbone: reads the generator metadata (background colour, class) instead of pixels;
// masked (augmented) images lose their background. Stub head: predicts by background when the
// background concept is weighted, else by shape.
setProvider(async ({ prompt, imageFiles }) => {
  if (imageFiles) {
    return JSON.stringify({
      images: imageFiles.map((f) => {
        const base = path.basename(f).replace('_aug', '');
        const im = meta.get(base)!;
        const masked = f.includes('_aug');
        const a = info.concepts.map((c) => {
          if (c === `${im.meta.background} background`) return masked ? 0 : 1;
          if (c.startsWith({ circle: 'round', square: 'square', triangle: 'triangular' }[im.label]!)) return im.meta.faint === '1' ? 0.3 : 1;
          return 0;
        });
        return { file: path.basename(f), concepts: a.map((v, k) => ({ a: v, g: info.concepts[k].includes('background') ? fullGrid : objGrid.map((x) => x * v) })) };
      }),
    });
  }
  const queries = [...prompt.matchAll(/^(test_\d+): (.*)$/gm)];
  return JSON.stringify({
    predictions: queries.map(([, id, feats]) => {
      const v = Object.fromEntries(feats.split('; ').map((s) => [s.split('=')[0], Number(s.split('=')[1])]));
      const bg = { 'blue background': 'circle', 'green background': 'square', 'orange background': 'triangle' } as Record<string, string>;
      const sh = { 'round shape': 'circle', 'square shape': 'square', 'triangular shape': 'triangle' } as Record<string, string>;
      const bgHit = Object.keys(bg).find((k) => v[k] > 0.5);
      const shHit = Object.keys(sh).sort((x, y) => v[y] - v[x])[0];
      return { id, label: bgHit ? bg[bgHit] : sh[shHit], confidence: 0.8 };
    }),
  });
});

test('extractJson handles fenced output', () => {
  assert.deepEqual(extractJson('here:\n```json\n{"a":1}\n```'), { a: 1 });
});

test('processes 1–5 run end to end and retraining improves accuracy', async () => {
  const log = () => {};
  const a1 = await analyse('shapes', 1, log); // processes 1 + 2
  assert.equal(a1.imageIds.length, info.images.filter((i) => i.split === 'test').length);
  assert.equal(a1.features[0].concepts.length, K);
  assert.ok(a1.overview.clusterStats.length > 1);
  assert.equal(a1.overview.shapes.length, a1.overview.regions.length);

  // process 3
  const worst = [...a1.overview.clusterStats].sort((x, y) => y.errorRate - x.errorRate)[0];
  const imgs = tool5SelectCluster(a1, info, worst.cluster);
  assert.equal(imgs.length, worst.n);
  const png = await tool5RenderOverlay(info, imgs[0].id, imgs[0].saliency);
  assert.ok(png.length > 100);

  // process 4: annotate every erroneous cluster as spurious background reliance
  const anns = a1.overview.clusterStats
    .filter((s) => s.errorRate > 0)
    .map((s, i) => ({ id: `a${i}`, cluster: s.cluster, name: 'background', verdict: 'spurious' as const, concepts: ['blue background', 'green background', 'orange background'], note: '', updatedAt: '' }));
  const scores = tool6EvaluateAnnotations(anns, a1, info);
  assert.equal(scores.length, anns.length);
  assert.ok(scores.some((s) => s.accuracyGap < 0));

  // process 5
  const sel = tool7Select(a1, info, anns, scores);
  assert.ok(sel.length > 0);
  const aug = await tool7Augment(info, a1, sel, log);
  assert.ok(aug.some((x) => x.masked.length > 0), JSON.stringify(aug.map((x) => x.masked.length)));
  const m2 = await tool7Train(info, store.getModel('shapes', 1), a1, aug, 2, log);
  store.saveModel('shapes', m2);
  const bgIdx = info.concepts.indexOf('blue background');
  assert.ok(m2.weights[bgIdx] < 0.5, 'background weight reduced');

  const a2 = await analyse('shapes', 2, log);
  assert.ok(a2.overview.overallAccuracy > a1.overview.overallAccuracy, `${a2.overview.overallAccuracy} > ${a1.overview.overallAccuracy}`);
});
