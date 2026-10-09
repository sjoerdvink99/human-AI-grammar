// Process 5 — fix the model.
// (r1 + r2 + r3 + r7 + r10 + r20 + r21) -> [tool_7 select] -> r22 -> [tool_7 modify] -> r23
// -> [tool_7 train] -> r3_2
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { augmentedDir, imageDir, loadRawCache } from '../store.ts';
import { GRID, type Analysis, type Annotation, type AnnotationScore, type DatasetInfo, type ModelVersion, type RawConcepts, type TrainLog } from '../types.ts';
import { backbone } from './process1.ts';

type Log = (msg: string) => void;

export interface FixSelection {
  imageId: string;
  /** concept indices to suppress, from the annotations covering the image's cluster */
  concepts: number[];
}

/**
 * [tool_7 select]: r22 — images in clusters annotated as spurious. Annotations whose scores show
 * no reliance on the named concepts (conceptReliance and saliencyShare both ~0) are skipped.
 */
export function tool7Select(a: Analysis, info: DatasetInfo, anns: Annotation[], scores: AnnotationScore[]): FixSelection[] {
  const active = anns.filter((ann) => {
    const s = scores.find((x) => x.annotationId === ann.id);
    return ann.verdict === 'spurious' && s && (s.conceptReliance > 0.01 || s.saliencyShare > 0.01);
  });
  const out: FixSelection[] = [];
  a.imageIds.forEach((id, i) => {
    const ks = new Set<number>();
    for (const ann of active) if (ann.cluster === a.clusters[i]) ann.concepts.forEach((c) => ks.add(info.concepts.indexOf(c)));
    if (ks.size) out.push({ imageId: id, concepts: [...ks].filter((k) => k >= 0) });
  });
  return out;
}

/** Cells of the 4×4 grid whose evidence is dominated by the flagged concepts. */
export function cellsToMask(raw: RawConcepts, flagged: number[], saliency?: number[]): number[] {
  const K = raw.activations.length;
  // Diffuse concepts (present in most cells) are background-like; they do not protect a cell.
  const diffuse = new Set(Array.from({ length: K }, (_, k) => k).filter((k) => raw.grids[k].filter((v) => v >= 0.5).length > 0.75 * GRID * GRID));
  const cells: number[] = [];
  for (let c = 0; c < GRID * GRID; c++) {
    const f = Math.max(...flagged.map((k) => raw.grids[k][c]));
    const other = Math.max(0, ...Array.from({ length: K }, (_, k) => k).filter((k) => !flagged.includes(k) && !diffuse.has(k)).map((k) => raw.grids[k][c]));
    const salient = saliency ? saliency[c] >= 0.2 : true;
    // A cell where any other (object-like) concept is present is kept, so the object survives.
    if (f >= 0.5 && other < 0.5 && salient) cells.push(c);
  }
  // Never blank the whole image: that would remove the evidence for the true class too.
  return cells.length === GRID * GRID ? [] : cells;
}

/** [tool_7 modify]: r23 — copies of the selected images with the spurious evidence greyed out. */
export async function tool7Augment(
  info: DatasetInfo,
  a: Analysis,
  sel: FixSelection[],
  log: Log,
): Promise<{ imageId: string; file: string; masked: number[] }[]> {
  const raw = loadRawCache(info.name);
  const outDir = path.join(augmentedDir(info.name), `from-v${a.modelVersion}`);
  fs.mkdirSync(outDir, { recursive: true });
  const res: { imageId: string; file: string; masked: number[] }[] = [];
  for (const s of sel) {
    const im = info.images.find((x) => x.id === s.imageId)!;
    const i = a.imageIds.indexOf(s.imageId);
    const cells = cellsToMask(raw[im.file], s.concepts, a.saliency[i]);
    const src = sharp(path.join(imageDir(info.name), im.file));
    const { width = 256, height = 256 } = await src.metadata();
    const cw = Math.ceil(width / GRID);
    const ch = Math.ceil(height / GRID);
    const tiles = cells.map((c) => ({
      input: { create: { width: cw, height: ch, channels: 3 as const, background: '#808080' } },
      left: Math.min(width - cw, (c % GRID) * cw),
      top: Math.min(height - ch, Math.floor(c / GRID) * ch),
    }));
    const file = `${s.imageId}_aug.png`;
    await src.composite(tiles).png().toFile(path.join(outDir, file));
    res.push({ imageId: s.imageId, file: `from-v${a.modelVersion}/${file}`, masked: cells });
  }
  log(`augment: wrote ${res.length} masked images`);
  return res;
}

/**
 * [tool_7 train]: r3 + r23 + r2 -> r3_2. The frozen backbone is run on the augmented images and each
 * concept's reliance weight is re-fitted to how well the concept separates the true classes (r2) on
 * that augmented data: w_new = w · (1 − lr + lr · relevance).
 */
export async function tool7Train(
  info: DatasetInfo,
  model: ModelVersion,
  a: Analysis,
  augmented: { imageId: string; file: string }[],
  nextVersion: number,
  log: Log,
  lr = 0.9,
): Promise<ModelVersion> {
  const dir = augmentedDir(info.name);
  const rawAug = await backbone(
    info.name,
    info.concepts,
    augmented.map((x) => ({ key: `aug:${x.file}`, path: path.join(dir, x.file), cwd: dir })),
    log,
  );
  const K = info.concepts.length;
  // Training set: the augmented images' features under the current model, with their r2 labels.
  const rows = augmented.map((x) => ({
    x: rawAug[`aug:${x.file}`].activations.map((v, k) => v * model.weights[k]),
    y: info.images.find((i) => i.id === x.imageId)!.label,
  }));
  const classes = [...new Set(rows.map((r) => r.y))];
  const mean = (rs: typeof rows, k: number) => (rs.length ? rs.reduce((s, r) => s + r.x[k], 0) / rs.length : 0);
  // Discriminative relevance of each concept on the augmented data: the largest one-vs-rest
  // difference of class means. Concepts that only "worked" through the masked spurious evidence
  // no longer separate the classes and get low relevance.
  const sep = Array.from({ length: K }, (_, k) =>
    classes.length < 2
      ? 0
      : Math.max(0, ...classes.map((c) => mean(rows.filter((r) => r.y === c), k) - mean(rows.filter((r) => r.y !== c), k))),
  );
  const maxSep = Math.max(...sep) || 1;
  const relevance = sep.map((v) => v / maxSep);
  const weights = model.weights.map((w, k) => Math.max(0, Math.min(1, w * (1 - lr + lr * relevance[k]))));
  const trainLog: TrainLog = {
    fromRun: a.modelVersion,
    selected: augmented.map((x) => x.imageId),
    augmented: augmented.map((x) => x.file),
    relevance,
    before: model.weights,
    after: weights,
  };
  log(`train: new weights ${weights.map((w) => w.toFixed(2)).join(', ')}`);
  return { version: nextVersion, weights, createdAt: new Date().toISOString(), parent: model.version, trainLog };
}
