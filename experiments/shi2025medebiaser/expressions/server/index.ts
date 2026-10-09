import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import {
  MODEL_CHOICES,
  RANKING_CRITERIA,
  type ClassifierSummary,
  type Job,
  type MaskData,
  type ModelChoice,
  type RankingCriterion,
  type Round,
  type TrainingConfig,
} from '../shared/types.ts';
import { translateCooccurrence } from '../shared/translate.ts';
import { IMAGE_DIR, getClassifier, getRound, labelRow, load, nextId, patchesOf, pixels, save, setDataset, summary, ws, type ClassifierRecord } from './state.ts';
import { generateShapes, SHAPE_LABELS } from './data/synthetic.ts';
import { decodeImage, toModelImage } from './data/imageio.ts';
import { extractLabelStatistics } from './tools/extract.ts';
import { decomposeDataset } from './tools/decompose.ts';
import { trainClassifier } from './tools/train.ts';
import { computeHeatmaps } from './tools/heatmaps.ts';
import { rankCases } from './tools/rank.ts';
import { metricsFor } from './tools/evaluate.ts';
import { heatmapsToMasks, masksToTargets } from './tools/masks.ts';
import { compareAttention } from './tools/compare.ts';
import { assignLabels } from './model/assign.ts';

const app = express();
app.use(express.json({ limit: '50mb' }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// ---------------------------------------------------------------- jobs
const jobs = new Map<string, Job>();
let busy = false;

function runJob(kind: string, fn: (job: Job) => Promise<void>): Job {
  if (busy) throw new HttpError(409, 'Another job is still running');
  const job: Job = { id: nextId('job'), kind, status: 'running', message: 'starting', progress: 0, history: [] };
  jobs.set(job.id, job);
  busy = true;
  fn(job)
    .then(() => {
      job.status = 'done';
      job.progress = 1;
      job.message = 'done';
    })
    .catch((e) => {
      console.error(e);
      job.status = 'error';
      job.error = e instanceof Error ? e.message : String(e);
    })
    .finally(() => {
      busy = false;
      save();
    });
  return job;
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const route =
  (fn: (req: express.Request, res: express.Response) => unknown) =>
  async (req: express.Request, res: express.Response) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out ?? { ok: true });
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 400;
      res.status(status).json({ error: e instanceof Error ? e.message : String(e) });
    }
  };

function requireDataset() {
  if (!ws.labels || !ws.images.length) throw new HttpError(400, 'Load a dataset first');
  return ws.labels;
}

// ---------------------------------------------------------------- dataset (images_1 + labels_1)
app.get('/api/state', route(() => summary()));

app.get('/api/jobs/:id', route((req) => {
  const job = jobs.get(String(req.params.id));
  if (!job) throw new HttpError(404, 'unknown job');
  return job;
}));

app.get('/api/images/:id.png', (req, res) => {
  const file = path.join(IMAGE_DIR, `${path.basename(String(req.params.id))}.png`);
  if (!fs.existsSync(file)) return res.status(404).end();
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(file);
});

app.post('/api/dataset/synthetic', route((req) => {
  const count = Math.min(1000, Math.max(40, Number(req.body.count) || 400));
  const seed = Number(req.body.seed) || 1;
  setDataset(`Synthetic shapes (${count} images, seed ${seed})`, generateShapes(count, seed), SHAPE_LABELS);
  return summary();
}));

/** Upload: image files + a CSV with either `filename,labels` (labels separated by ; or |) or a wide 0/1 table. */
app.post('/api/dataset/upload', upload.fields([{ name: 'images' }, { name: 'labels', maxCount: 1 }]), route((req) => {
  const files = (req.files as Record<string, Express.Multer.File[]>) ?? {};
  const imgs = files.images ?? [];
  const csv = files.labels?.[0]?.buffer.toString('utf8');
  if (!imgs.length || !csv) throw new Error('Provide image files and a labels CSV');
  const lines = csv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const header = lines[0].split(',').map((s) => s.trim());
  const wide = header.length > 2;
  const byFile = new Map<string, string[]>();
  let labelNames: string[];
  if (wide) {
    labelNames = header.slice(1);
    for (const l of lines.slice(1)) {
      const cells = l.split(',').map((s) => s.trim());
      byFile.set(cells[0], labelNames.filter((_, i) => cells[i + 1] === '1' || cells[i + 1]?.toLowerCase() === 'true'));
    }
  } else {
    const set = new Set<string>();
    const start = /file|image|name/i.test(header[0]) ? 1 : 0;
    for (const l of lines.slice(start)) {
      const [f, ls = ''] = l.split(',');
      const labs = ls.split(/[;|]/).map((s) => s.trim()).filter(Boolean);
      labs.forEach((x) => set.add(x));
      byFile.set(f.trim(), labs);
    }
    labelNames = [...set].sort();
  }
  if (labelNames.length < 1) throw new Error('No labels found in CSV');
  const items = [];
  for (const f of imgs) {
    const labs = byFile.get(f.originalname) ?? byFile.get(f.originalname.replace(/\.[^.]+$/, ''));
    if (!labs) continue;
    items.push({ name: f.originalname, rgb: toModelImage(decodeImage(f.buffer)), labels: labelNames.map((l) => (labs.includes(l) ? 1 : 0)) });
  }
  if (items.length < 10) throw new Error(`Only ${items.length} images matched the CSV; need at least 10`);
  setDataset(`Upload (${items.length} images)`, items, labelNames);
  return summary();
}));

// ---------------------------------------------------------------- process 1
/** [tool extract] -> label_statistics_1, [tool translate] -> cooccurrence_view_1 */
app.get('/api/label-statistics', route(() => {
  const labels = requireDataset();
  const statistics = extractLabelStatistics(labels, ws.images.map((i) => i.id));
  return { statistics, view: translateCooccurrence(statistics) };
}));

/** [human_1 select] -> model_choice_1 */
app.put('/api/model-choice', route((req) => {
  const choice = req.body.modelChoice as ModelChoice;
  if (!MODEL_CHOICES.includes(choice)) throw new Error('unknown model choice');
  ws.modelChoice = choice;
  save();
  return summary();
}));

/** [human_1 specify] -> training_config_1 */
function validateConfig(c: Partial<TrainingConfig>): TrainingConfig {
  const n = (v: unknown, lo: number, hi: number, name: string) => {
    const x = Number(v);
    if (!Number.isFinite(x) || x < lo || x > hi) throw new Error(`${name} must be between ${lo} and ${hi}`);
    return x;
  };
  const cfg: TrainingConfig = {
    epochs: Math.round(n(c.epochs, 1, 200, 'epochs')),
    learningRate: n(c.learningRate, 1e-5, 1, 'learningRate'),
    batchSize: Math.round(n(c.batchSize, 1, 256, 'batchSize')),
    trainFraction: n(c.trainFraction, 0.1, 0.9, 'trainFraction'),
    valFraction: n(c.valFraction, 0, 0.5, 'valFraction'),
    seed: Math.round(n(c.seed, 0, 1e9, 'seed')),
    threshold: n(c.threshold, 0.01, 0.99, 'threshold'),
    attentionWeight: n(c.attentionWeight, 0, 100, 'attentionWeight'),
    refineFrom: c.refineFrom === 'scratch' ? 'scratch' : 'current',
  };
  if (cfg.trainFraction + cfg.valFraction >= 0.95) throw new Error('Leave at least 5% of the images for the test split');
  return cfg;
}

app.put('/api/training-config', route((req) => {
  ws.trainingConfig = validateConfig(req.body.trainingConfig ?? {});
  save();
  return summary();
}));

function addClassifier(c: Omit<ClassifierRecord, 'id' | 'version' | 'createdAt'>): ClassifierRecord {
  const rec: ClassifierRecord = { ...c, id: nextId('clf'), version: ws.classifiers.length + 1, createdAt: new Date().toISOString() };
  ws.classifiers.push(rec);
  return rec;
}

/** [tool decompose] -> splits, [tool train] -> classifier_1; then process 2 begins (model assign). */
app.post('/api/train', route(() => {
  const labels = requireDataset();
  if (!ws.modelChoice) throw new Error('Choose a model first');
  const config = ws.trainingConfig;
  const arch = ws.modelChoice;
  return runJob('train', async (job) => {
    job.message = 'Splitting dataset (tool decompose)';
    ws.split = decomposeDataset(ws.images.map((i) => i.id), config);
    job.message = 'Training classifier (tool train)';
    const out = await trainClassifier({
      arch,
      labelCount: labels.labelNames.length,
      config,
      trainIds: ws.split.train,
      valIds: ws.split.val,
      patches: patchesOf,
      labels: labelRow,
      onEpoch: (log, total) => {
        job.history.push(log);
        job.progress = (log.epoch / total) * 0.9;
        job.message = `Training classifier — epoch ${log.epoch}/${total}`;
      },
    });
    const rec = addClassifier({ arch, source: 'initial', parentId: null, history: out.history, bestEpoch: out.bestEpoch, maskCount: 0, weights: out.weights });
    ws.currentClassifierId = rec.id;
    await startRound(job);
  });
}));

// ---------------------------------------------------------------- process 2
async function predict(clf: ClassifierRecord, ids: string[], job?: Job) {
  return assignLabels({
    classifierId: clf.id,
    weights: clf.weights,
    imageIds: ids,
    labelNames: ws.labels!.labelNames,
    threshold: ws.trainingConfig.threshold,
    patches: patchesOf,
    imageDir: IMAGE_DIR,
    onProgress: (d, t) => job && (job.message = `Assigning labels (${d}/${t})`),
  });
}

/** Start of process 2: [model assign] -> predictions_1, [tool translate] -> heatmaps_1 */
async function startRound(job: Job) {
  const clf = getClassifier(ws.currentClassifierId!);
  const ids = ws.images.map((i) => i.id);
  job.message = 'Assigning labels (model assign)';
  const predictions = await predict(clf, ids, job);
  job.message = 'Computing heatmaps (tool translate)';
  const heatmaps = computeHeatmaps(clf.id, clf.weights, ids, patchesOf);
  const round: Round = {
    id: nextId('round'),
    index: ws.rounds.length + 1,
    classifierId: clf.id,
    predictions,
    heatmaps,
    focusLabel: null,
    rankingCriterion: null,
    rankedCases: null,
    selectedImages: [],
    annotationMasks: {},
    refinedClassifierId: null,
    updatedPredictions: null,
    performanceMetrics: null,
    attentionComparisons: null,
    technicalReview: null,
    decision: null,
    approvedHeatmaps: [],
    approvalClassifierId: null,
  };
  ws.rounds.push(round);
}

app.post('/api/rounds', route(() => {
  requireDataset();
  if (!ws.currentClassifierId) throw new Error('Train a classifier first');
  return runJob('round', startRound);
}));

app.get('/api/rounds/:id', route((req) => getRound(String(req.params.id))));

function openRound(id: string) {
  const r = getRound(id);
  if (r.decision || r.approvalClassifierId) throw new Error('This round is closed; start a new round');
  return r;
}

/** [human_1 select] -> focus_label_1 + ranking_criterion_1, then [tool rank] -> ranked_cases_1 */
app.post('/api/rounds/:id/rank', route((req) => {
  const r = openRound(String(req.params.id));
  const focusLabel = String(req.body.focusLabel);
  const criterion = req.body.rankingCriterion as RankingCriterion;
  const li = ws.labels!.labelNames.indexOf(focusLabel);
  if (li < 0) throw new Error('unknown focus label');
  if (!RANKING_CRITERIA.includes(criterion)) throw new Error('unknown ranking criterion');
  r.focusLabel = focusLabel;
  r.rankingCriterion = criterion;
  r.rankedCases = rankCases(r.predictions!, li, criterion, ws.split!.train, labelRow);
  r.selectedImages = [];
  r.annotationMasks = {};
  save();
  return r;
}));

/** [human_1 select] -> selected_images_1 */
app.put('/api/rounds/:id/selection', route((req) => {
  const r = openRound(String(req.params.id));
  const ids: string[] = Array.isArray(req.body.imageIds) ? req.body.imageIds : [];
  const allowed = new Set(r.rankedCases?.map((c) => c.imageId));
  r.selectedImages = ids.filter((id) => allowed.has(id));
  for (const k of Object.keys(r.annotationMasks)) if (!r.selectedImages.includes(k)) delete r.annotationMasks[k];
  save();
  return r;
}));

/** [human_1 specify] -> annotation_masks_1 */
app.put('/api/rounds/:id/masks', route((req) => {
  const r = openRound(String(req.params.id));
  const masks: Record<string, MaskData> = req.body.masks ?? {};
  r.annotationMasks = {};
  for (const [id, m] of Object.entries(masks)) if (r.selectedImages.includes(id) && typeof m === 'string') r.annotationMasks[id] = m;
  save();
  return r;
}));

/** [tool train] -> classifier_2, [model assign] -> updated_predictions_1, [tool evaluate] -> performance_metrics_1,
 *  [tool translate] -> attention_comparisons_1 */
app.post('/api/rounds/:id/retrain', route((req) => {
  const r = openRound(String(req.params.id));
  if (!r.focusLabel) throw new Error('Rank cases first');
  const li = ws.labels!.labelNames.indexOf(r.focusLabel);
  const maskEntries = Object.entries(r.annotationMasks);
  if (!maskEntries.length) throw new Error('Draw at least one annotation mask');
  return runJob('retrain', async (job) => {
    const base = getClassifier(r.classifierId);
    const config = ws.trainingConfig;
    const targets = masksToTargets(maskEntries.map(([imageId, mask]) => ({ imageId, labelIndex: li, mask })));
    const out = await trainClassifier({
      arch: base.arch,
      labelCount: ws.labels!.labelNames.length,
      config,
      trainIds: ws.split!.train,
      valIds: ws.split!.val,
      patches: patchesOf,
      labels: labelRow,
      targets,
      init: config.refineFrom === 'current' ? base.weights : undefined,
      onEpoch: (log, total) => {
        job.history.push(log);
        job.progress = (log.epoch / total) * 0.8;
        job.message = `Retraining with masks — epoch ${log.epoch}/${total}`;
      },
    });
    const c2 = addClassifier({ arch: base.arch, source: 'annotation-masks', parentId: base.id, history: out.history, bestEpoch: out.bestEpoch, maskCount: maskEntries.length, weights: out.weights });
    r.refinedClassifierId = c2.id;
    job.message = 'Assigning labels with the refined classifier (model assign)';
    r.updatedPredictions = await predict(c2, ws.images.map((i) => i.id), job);
    job.message = 'Evaluating on the test split (tool evaluate)';
    const test = ws.split!.test;
    r.performanceMetrics = {
      split: 'test',
      before: metricsFor(r.predictions!, ws.labels!.labelNames, test, labelRow),
      after: metricsFor(r.updatedPredictions, ws.labels!.labelNames, test, labelRow),
    };
    job.message = 'Comparing attention (tool translate)';
    const testPositives = test.filter((id) => labelRow(id)[li] === 1).slice(0, 8);
    const items = [
      ...maskEntries.map(([imageId, mask]) => ({ imageId, kind: 'annotated' as const, mask })),
      ...testPositives.map((imageId) => ({ imageId, kind: 'test' as const, mask: null })),
    ];
    const after = computeHeatmaps(c2.id, c2.weights, items.map((i) => i.imageId), patchesOf);
    r.attentionComparisons = compareAttention(items, r.focusLabel!, li, r.heatmaps!.grids, after.grids);
  });
}));

/** [human_2 evaluate] -> technical_review_1 */
app.put('/api/rounds/:id/review', route((req) => {
  const r = openRound(String(req.params.id));
  if (!r.performanceMetrics) throw new Error('Nothing to review yet');
  const text = String(req.body.text ?? '').trim();
  if (!text) throw new Error('Review text is empty');
  r.technicalReview = text;
  save();
  return r;
}));

/** [human_1 evaluate] -> back to the start of process 2 (loop). Accept promotes classifier_2. */
app.post('/api/rounds/:id/decision', route((req) => {
  const r = openRound(String(req.params.id));
  if (!r.technicalReview) throw new Error('Wait for the technical review');
  const decision = req.body.decision === 'accept' ? 'accept' : 'reject';
  r.decision = decision;
  if (decision === 'accept') ws.currentClassifierId = r.refinedClassifierId;
  save();
  return runJob('round', startRound);
}));

// ---------------------------------------------------------------- process 3
/** [human_1 select] -> approved_heatmaps_1, [tool translate] -> accepted_masks_1, [tool train] -> classifier_2 */
app.post('/api/rounds/:id/approve', route((req) => {
  const r = openRound(String(req.params.id));
  const items: { imageId: string; label: string }[] = Array.isArray(req.body.items) ? req.body.items : [];
  const train = new Set(ws.split!.train);
  const valid = items.filter((i) => train.has(i.imageId) && ws.labels!.labelNames.includes(i.label) && r.heatmaps!.grids[i.imageId]);
  if (!valid.length) throw new Error('Approve at least one heatmap of a training image');
  r.approvedHeatmaps = valid;
  return runJob('approve', async (job) => {
    job.message = 'Turning approved heatmaps into masks (tool translate)';
    const accepted = heatmapsToMasks(valid.map((v) => ({ ...v, grid: r.heatmaps!.grids[v.imageId][ws.labels!.labelNames.indexOf(v.label)] })));
    const targets = masksToTargets(accepted.map((a) => ({ imageId: a.imageId, labelIndex: ws.labels!.labelNames.indexOf(a.label), mask: a.mask })));
    const base = getClassifier(r.classifierId);
    const config = ws.trainingConfig;
    const out = await trainClassifier({
      arch: base.arch,
      labelCount: ws.labels!.labelNames.length,
      config,
      trainIds: ws.split!.train,
      valIds: ws.split!.val,
      patches: patchesOf,
      labels: labelRow,
      targets,
      init: config.refineFrom === 'current' ? base.weights : undefined,
      onEpoch: (log, total) => {
        job.history.push(log);
        job.progress = (log.epoch / total) * 0.8;
        job.message = `Training with approved heatmaps — epoch ${log.epoch}/${total}`;
      },
    });
    const c2 = addClassifier({ arch: base.arch, source: 'approved-heatmaps', parentId: base.id, history: out.history, bestEpoch: out.bestEpoch, maskCount: accepted.length, weights: out.weights });
    r.approvalClassifierId = c2.id;
    // connection 3 → 2: the new classifier becomes the current one and process 2 starts again
    ws.currentClassifierId = c2.id;
    await startRound(job);
  });
}));

// ---------------------------------------------------------------- static frontend (production)
const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

if (load()) console.log(`Loaded workspace: ${ws.datasetName}, ${pixels.size} images`);
const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));

export type { ClassifierSummary };
