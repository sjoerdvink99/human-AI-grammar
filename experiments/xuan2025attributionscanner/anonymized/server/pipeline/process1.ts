// Process 1 — run the classifier r3 over the images and build the analysis space.
// (r1 + r2 + r3) -> [model extract] -> r4 -> [model assign] -> r5 + r6 -> [tool_1 extract] -> r7
// -> [tool_1 compose] -> r8 -> [tool_2 translate] -> r9 -> [tool_3 assign] -> r10
import path from 'node:path';
import { UMAP } from 'umap-js';
import { assignBatch, extractConceptsBatch } from '../model/prompts.ts';
import { imageDir, loadRawCache, saveRawCache } from '../store.ts';
import { GRID, type DatasetInfo, type Features, type ModelVersion, type RawConcepts } from '../types.ts';
import { kmeans, normalize, seededRandom } from './math.ts';

type Log = (msg: string) => void;

export async function pool<T>(items: T[], limit: number, fn: (x: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        await fn(items[i], i);
      }
    }),
  );
}
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Raw backbone pass (Claude vision), cached per file key. */
export async function backbone(
  ds: string,
  concepts: string[],
  files: { key: string; path: string; cwd: string }[],
  log: Log,
): Promise<Record<string, RawConcepts>> {
  const cache = loadRawCache(ds);
  const todo = files.filter((f) => !cache[f.key]);
  if (todo.length) log(`backbone: reading ${todo.length} images with the model (${files.length - todo.length} cached)`);
  const batches = chunk(todo, 6);
  let done = 0;
  await pool(batches, 4, async (batch) => {
    const res = await extractConceptsBatch(batch, concepts, batch[0].cwd);
    Object.assign(cache, res);
    saveRawCache(ds, cache);
    done += batch.length;
    log(`backbone: ${done}/${todo.length} images`);
  });
  return Object.fromEntries(files.map((f) => [f.key, cache[f.key]]));
}

/** Concepts whose weight falls below this are pruned (feature = 0), so the head cannot use them. */
export const PRUNE_BELOW = Number(process.env.PRUNE_BELOW ?? 0.35);

/** Applies r3 (per-concept reliance weights) to raw backbone output. */
export function applyWeights(raw: RawConcepts, weights: number[]): Features {
  const w = weights.map((x) => (x < PRUNE_BELOW ? 0 : x));
  return {
    concepts: raw.activations.map((a, k) => a * w[k]),
    grids: raw.grids.map((g, k) => g.map((v) => v * w[k])),
  };
}

/** [model extract]: r1 + r3 -> r4 (for all images; train images serve as the labelled reference set). */
export async function modelExtract(info: DatasetInfo, model: ModelVersion, log: Log): Promise<Record<string, Features>> {
  const dir = imageDir(info.name);
  const raw = await backbone(
    info.name,
    info.concepts,
    info.images.map((im) => ({ key: im.file, path: path.join(dir, im.file), cwd: dir })),
    log,
  );
  return Object.fromEntries(info.images.map((im) => [im.id, applyWeights(raw[im.file], model.weights)]));
}

/** [model assign]: r4 (+ r2 of the reference set) -> r5 predictions + r6 confidences for audited images. */
export async function modelAssign(info: DatasetInfo, features: Record<string, Features>, log: Log) {
  const examples = info.images.filter((i) => i.split === 'train').map((i) => ({ features: features[i.id].concepts, label: i.label }));
  const test = info.images.filter((i) => i.split === 'test');
  const out: Record<string, { label: string; confidence: number }> = {};
  let done = 0;
  await pool(chunk(test, 12), 3, async (batch) => {
    Object.assign(out, await assignBatch(info.classes, info.concepts, examples, batch.map((i) => ({ id: i.id, features: features[i.id].concepts }))));
    done += batch.length;
    log(`assign: ${done}/${test.length} images classified`);
  });
  return out;
}

/**
 * [tool_1 extract]: r4 (+ r5) -> r7 saliency. Class-discriminative activation map: each concept's
 * grid weighted by its feature value and by how characteristic it is of the predicted class.
 */
export function tool1ExtractSaliency(features: Features[], predictions: string[]): number[][] {
  const K = features[0]?.concepts.length ?? 0;
  const mean = (rows: Features[]) => Array.from({ length: K }, (_, k) => rows.reduce((s, f) => s + f.concepts[k], 0) / (rows.length || 1));
  const all = mean(features);
  const byClass = new Map<string, number[]>();
  for (const c of new Set(predictions)) byClass.set(c, mean(features.filter((_, i) => predictions[i] === c)));
  return features.map((f, i) => {
    const rel = byClass.get(predictions[i])!.map((m, k) => Math.max(0, m - all[k]) + 0.05);
    const map = Array(GRID * GRID).fill(0);
    for (let k = 0; k < K; k++) for (let c = 0; c < GRID * GRID; c++) map[c] += rel[k] * f.concepts[k] * f.grids[k][c];
    const mx = Math.max(...map) || 1;
    return map.map((v) => v / mx);
  });
}

/** [tool_1 compose]: r4 -> r8, concept vector + down-weighted spatial summary, L2-normalised. */
export function tool1ComposeEmbeddings(features: Features[]): number[][] {
  return features.map((f) => {
    const spatial = Array.from({ length: GRID * GRID }, (_, c) => f.grids.reduce((s, g, k) => s + g[c] * f.concepts[k], 0) / f.grids.length);
    return normalize([...f.concepts, ...spatial.map((v) => v * 0.3)]);
  });
}

/** [tool_2 translate]: r8 -> r9, 2-D UMAP projection normalised to [0,1]. */
export function tool2Project(emb: number[][]): [number, number][] {
  if (emb.length < 4) return emb.map((_, i) => [i / Math.max(1, emb.length - 1), 0.5]);
  const umap = new UMAP({ nComponents: 2, nNeighbors: Math.min(10, emb.length - 1), minDist: 0.2, random: seededRandom(3) });
  const y = umap.fit(emb);
  const xs = y.map((p) => p[0]);
  const ys = y.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return y.map((p) => [(p[0] - x0) / (x1 - x0 || 1), (p[1] - y0) / (y1 - y0 || 1)]);
}

/** [tool_3 assign]: r8 -> r10 cluster labels (k-means in feature space). */
export function tool3Cluster(emb: number[][], k = Number(process.env.CLUSTERS ?? 6)): number[] {
  return kmeans(emb, k, 7);
}
