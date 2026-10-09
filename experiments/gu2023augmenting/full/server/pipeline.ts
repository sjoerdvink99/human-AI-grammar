// Process 1 — Generate hierarchical recommendations.
//   (scan_1) -> [tool decompose] -> tiles_1* -> [model_1 extract] -> cell_counts_1*
//   -> [model_2 evaluate] -> proliferation_scores_1* -> [model_3 evaluate] -> mitosis_scores_1*
//   -> [tool compose] -> criteria_1 -> [tool select] -> local/hpf/cell recommendations
//   -> [tool rank] -> recommendation_ranks_1* -> [tool translate] -> verbal_explanations_1*
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { callModel } from './model';
import { composeCriteria, recommend } from '../shared/recommend';
import {
  DEFAULT_SETTINGS,
  type Analysis,
  type MitosisDetection,
  type PipelineStatus,
  type StepName,
  type Tile,
  type TileAnalysis,
} from '../shared/types';
import { scanDir } from './store';

const BATCH = Number(process.env.TILE_BATCH ?? 6);
const CONCURRENCY = Number(process.env.MODEL_CONCURRENCY ?? 4);

const statuses = new Map<string, PipelineStatus>();

export function getStatus(scanId: string): PipelineStatus {
  return statuses.get(scanId) ?? { scanId, state: 'idle', progress: {}, log: [] };
}

function setStep(st: PipelineStatus, step: StepName, total = 1) {
  st.step = step;
  st.progress[step] = { done: 0, total };
  st.log.push(`${new Date().toLocaleTimeString()} ${step}…`);
}

/** [tool decompose] scan_1 -> tiles_1* */
export async function decomposeScan(scanId: string, tileSize: number): Promise<Tile[]> {
  const dir = scanDir(scanId);
  const tilesDir = path.join(dir, 'tiles');
  await fs.mkdir(tilesDir, { recursive: true });
  const img = sharp(path.join(dir, 'scan.png'));
  const meta = await img.metadata();
  const W = meta.width!;
  const H = meta.height!;
  const tiles: Tile[] = [];
  for (let row = 0; row * tileSize < H; row++) {
    for (let col = 0; col * tileSize < W; col++) {
      const x = col * tileSize;
      const y = row * tileSize;
      const w = Math.min(tileSize, W - x);
      const h = Math.min(tileSize, H - y);
      if (w < tileSize / 4 || h < tileSize / 4) continue;
      const id = `c${col}r${row}`;
      await sharp(path.join(dir, 'scan.png')).extract({ left: x, top: y, width: w, height: h }).png().toFile(path.join(tilesDir, `${id}.png`));
      tiles.push({ id, col, row, x, y, w, h });
    }
  }
  return tiles;
}

const tilePath = (scanId: string, t: Tile) => path.join(scanDir(scanId), 'tiles', `${t.id}.png`);

async function inBatches<R>(items: Tile[], st: PipelineStatus, step: StepName, fn: (batch: Tile[]) => Promise<R[]>): Promise<R[]> {
  const batches: Tile[][] = [];
  for (let i = 0; i < items.length; i += BATCH) batches.push(items.slice(i, i + BATCH));
  st.progress[step] = { done: 0, total: items.length };
  const results: R[][] = new Array(batches.length);
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const k = next++;
      let attempt = 0;
      for (;;) {
        try {
          results[k] = await fn(batches[k]);
          break;
        } catch (e) {
          if (++attempt >= 2) throw e;
          st.log.push(`retrying ${step} batch ${k + 1}: ${(e as Error).message}`);
        }
      }
      st.progress[step].done += batches[k].length;
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, batches.length) }, worker));
  return results.flat();
}

const tileListing = (scanId: string, batch: Tile[]) =>
  batch.map((t) => `${t.id}: ${tilePath(scanId, t)} (${t.w}x${t.h} px)`).join('\n');

const clamp01 = (v: unknown) => Math.max(0, Math.min(1, Number(v) || 0));

/** [model_1 extract] tiles_1* -> cell_counts_1*  (nuclei segmentation model) */
export async function extractCellCounts(scanId: string, tiles: Tile[], st: PipelineStatus) {
  type Out = { tiles: { tileId: string; cellCount: number; tissue: boolean }[] };
  return inBatches(tiles, st, 'extract', async (batch) => {
    const out = await callModel<Out>({
      system:
        'You are model_1, a nuclei segmentation model for H&E-stained histopathology. You look at image tiles and segment every nucleus (purple/blue hematoxylin-stained bodies). You report only counts; you never comment.',
      prompt:
        `Segment the nuclei in each of the following ${batch.length} tiles and report the number of nuclei per tile. ` +
        'Estimate carefully (count a representative quadrant and extrapolate if dense). ' +
        'Also report tissue=false when the tile is mostly empty glass/background (more than ~70% white).\n' +
        `Tiles (tileId: path):\n${tileListing(scanId, batch)}`,
      imagePaths: batch.map((t) => tilePath(scanId, t)),
      schema: {
        type: 'object',
        properties: {
          tiles: {
            type: 'array',
            items: {
              type: 'object',
              properties: { tileId: { type: 'string' }, cellCount: { type: 'integer', minimum: 0 }, tissue: { type: 'boolean' } },
              required: ['tileId', 'cellCount', 'tissue'],
            },
          },
        },
        required: ['tiles'],
      },
    });
    // Validate: one entry per requested tile, numeric counts.
    return batch.map((t) => {
      const r = out.tiles.find((x) => x.tileId === t.id);
      if (!r) throw new Error(`model_1 omitted tile ${t.id}`);
      return { tileId: t.id, cellCount: Math.max(0, Math.round(Number(r.cellCount) || 0)), tissue: !!r.tissue };
    });
  });
}

/** [model_2 evaluate] tiles_1* -> proliferation_scores_1*  (proliferation probability classifier) */
export async function evaluateProliferation(scanId: string, tiles: Tile[], st: PipelineStatus) {
  type Out = { tiles: { tileId: string; proliferation: number }[] };
  return inBatches(tiles, st, 'evaluate_proliferation', async (batch) => {
    const out = await callModel<Out>({
      system:
        'You are model_2, a tumor proliferation classification model for H&E histopathology. For each tile you output the probability (0..1) that the tile shows a highly proliferative region, judged from nuclear density, nuclear enlargement and pleomorphism, hyperchromasia and the presence of dividing cells.',
      prompt: `Classify the proliferation probability of each of these ${batch.length} tiles. Empty background tiles get 0.\nTiles (tileId: path):\n${tileListing(scanId, batch)}`,
      imagePaths: batch.map((t) => tilePath(scanId, t)),
      schema: {
        type: 'object',
        properties: {
          tiles: {
            type: 'array',
            items: {
              type: 'object',
              properties: { tileId: { type: 'string' }, proliferation: { type: 'number', minimum: 0, maximum: 1 } },
              required: ['tileId', 'proliferation'],
            },
          },
        },
        required: ['tiles'],
      },
    });
    return batch.map((t) => {
      const r = out.tiles.find((x) => x.tileId === t.id);
      if (!r) throw new Error(`model_2 omitted tile ${t.id}`);
      return { tileId: t.id, proliferation: clamp01(r.proliferation) };
    });
  });
}

/** [model_3 evaluate] tiles_1* -> mitosis_scores_1*  (mitosis classification model) */
export async function evaluateMitosis(scanId: string, tiles: Tile[], st: PipelineStatus): Promise<MitosisDetection[]> {
  type Out = { tiles: { tileId: string; detections: { x: number; y: number; probability: number; note: string }[] }[] };
  const perTile = await inBatches(tiles, st, 'evaluate_mitosis', async (batch) => {
    const out = await callModel<Out>({
      system:
        'You are model_3, a mitosis detection and classification model for H&E histopathology. You find candidate mitotic figures (condensed, very dark, irregular or bar-shaped chromatin; metaphase plates; paired anaphase bars; often with a clear halo) and output, for each candidate, its pixel location and the probability that it is a true mitosis. Mimics such as small round lymphocytes, apoptotic bodies and ordinary hyperchromatic nuclei should get low probabilities.',
      prompt:
        `For each of these ${batch.length} tiles, list every candidate mitotic figure, including doubtful ones (with low probability). ` +
        'Give x,y as the pixel coordinates of the figure centre within that tile (origin top-left, the tile size is given). ' +
        'Use an empty list when there are none.\n' +
        `Tiles (tileId: path):\n${tileListing(scanId, batch)}`,
      imagePaths: batch.map((t) => tilePath(scanId, t)),
      schema: {
        type: 'object',
        properties: {
          tiles: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                tileId: { type: 'string' },
                detections: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      x: { type: 'number' },
                      y: { type: 'number' },
                      probability: { type: 'number', minimum: 0, maximum: 1 },
                      note: { type: 'string' },
                    },
                    required: ['x', 'y', 'probability'],
                  },
                },
              },
              required: ['tileId', 'detections'],
            },
          },
        },
        required: ['tiles'],
      },
    });
    const result: MitosisDetection[][] = [];
    for (const t of batch) {
      const r = out.tiles.find((x) => x.tileId === t.id);
      if (!r) throw new Error(`model_3 omitted tile ${t.id}`);
      const dets: MitosisDetection[] = [];
      for (const [i, d] of (r.detections ?? []).entries()) {
        const lx = Number(d.x);
        const ly = Number(d.y);
        if (!Number.isFinite(lx) || !Number.isFinite(ly) || lx < 0 || ly < 0 || lx > t.w || ly > t.h) continue; // validation
        const snapped = await snapToDarkest(scanId, t, lx, ly);
        dets.push({ id: `${t.id}-m${i}`, tileId: t.id, x: t.x + snapped.x, y: t.y + snapped.y, probability: clamp01(d.probability), note: d.note });
      }
      result.push(dets);
    }
    return result;
  });
  return perTile.flat();
}

/** Output validation for model_3 coordinates: snap to the darkest blob within a small radius. */
async function snapToDarkest(scanId: string, t: Tile, x: number, y: number) {
  const R = 22;
  const left = Math.max(0, Math.round(x - R));
  const top = Math.max(0, Math.round(y - R));
  const width = Math.min(t.w - left, 2 * R);
  const height = Math.min(t.h - top, 2 * R);
  if (width < 4 || height < 4) return { x, y };
  const { data, info } = await sharp(tilePath(scanId, t)).extract({ left, top, width, height }).greyscale().blur(1.5).raw().toBuffer({ resolveWithObject: true });
  let min = 256;
  for (let i = 0; i < data.length; i++) min = Math.min(min, data[i]);
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let j = 0; j < info.height; j++)
    for (let i = 0; i < info.width; i++)
      if (data[j * info.width + i] <= min + 12) {
        sx += i;
        sy += j;
        n++;
      }
  return n ? { x: left + sx / n, y: top + sy / n } : { x, y };
}

export async function runPipeline(scanId: string, tileSize: number): Promise<void> {
  const prev = statuses.get(scanId);
  if (prev?.state === 'running') return;
  const st: PipelineStatus = { scanId, state: 'running', progress: {}, log: [] };
  statuses.set(scanId, st);
  try {
    setStep(st, 'decompose');
    const tiles = await decomposeScan(scanId, tileSize);
    st.progress.decompose = { done: 1, total: 1 };
    st.log.push(`${tiles.length} tiles`);

    setStep(st, 'extract', tiles.length);
    const counts = await extractCellCounts(scanId, tiles, st);

    setStep(st, 'evaluate_proliferation', tiles.length);
    const prolif = await evaluateProliferation(scanId, tiles, st);

    setStep(st, 'evaluate_mitosis', tiles.length);
    const mitosisScores = await evaluateMitosis(scanId, tiles, st);
    st.log.push(`${mitosisScores.length} mitosis candidates`);

    setStep(st, 'compose');
    const tileAnalyses: TileAnalysis[] = tiles.map((t) => {
      const c = counts.find((x) => x.tileId === t.id)!;
      const p = prolif.find((x) => x.tileId === t.id)!;
      return { tileId: t.id, cellCount: c.cellCount, tissue: c.tissue, proliferation: c.tissue ? p.proliferation : 0 };
    });
    const criteria = composeCriteria(tiles, tileAnalyses, mitosisScores);
    st.progress.compose = { done: 1, total: 1 };

    // select -> rank -> translate with default settings; the client re-runs them for process 5.
    for (const s of ['select', 'rank', 'translate'] as StepName[]) setStep(st, s), (st.progress[s] = { done: 1, total: 1 });
    const recommendations = recommend(criteria, tiles, mitosisScores, DEFAULT_SETTINGS);

    const analysis: Analysis & { recommendations: typeof recommendations } = {
      scanId,
      tiles,
      tileAnalyses,
      mitosisScores,
      criteria,
      createdAt: new Date().toISOString(),
      recommendations,
    };
    await fs.writeFile(path.join(scanDir(scanId), 'analysis.json'), JSON.stringify(analysis, null, 1));
    st.state = 'done';
    st.log.push('done');
  } catch (e) {
    st.state = 'error';
    st.error = (e as Error).message;
    st.log.push(`error: ${st.error}`);
  }
}
