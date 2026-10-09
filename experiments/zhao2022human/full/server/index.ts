import express from "express";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DATA_DIR, IMAGES_DIR, ROOT, STATE_FILE } from "./paths.ts";
import type { AppState, Concept, LabeledPatch } from "./types.ts";
import { decomposePatches, imagesOfPatches, loadDataset, cropPatch } from "./tools/images.ts";
import { COMPARISON_MODELS, DEFAULT_TASK_MODEL, LAYERS, classifyImages, extractEmbeddings } from "./taskModel.ts";
import { gridLayout, tsne } from "./tools/layout.ts";
import { computeModelMetrics, confusionMatrix, differenceMatrix, selectConceptPatches, tcavScores } from "./tools/metrics.ts";
import { augmentPatch } from "./tools/augment.ts";
import { scoreConcept, trainConceptExtractor } from "./conceptModel.ts";

// ---------- persisted state ----------
let state: AppState = fs.existsSync(STATE_FILE)
  ? JSON.parse(fs.readFileSync(STATE_FILE, "utf8"))
  : { config: { model: DEFAULT_TASK_MODEL, layer: "all" }, images: [], patches: [], embeddings: {}, layout: {}, grid: { cols: 0, rows: 0 }, concepts: [] };
const save = () => {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state));
};
const abs = (rel: string) => path.join(DATA_DIR, rel);
const classesOf = () => [...new Set(state.images.map((i) => i.gt))].sort();

// ---------- background job (model calls take a while) ----------
interface Job { name: string; step: string; done: number; total: number; error?: string; running: boolean }
let job: Job = { name: "", step: "", done: 0, total: 0, running: false };
function runJob(name: string, fn: (set: (step: string, done?: number, total?: number) => void) => Promise<void>) {
  if (job.running) throw new Error(`busy: ${job.name}`);
  job = { name, step: "starting", done: 0, total: 0, running: true };
  const set = (step: string, done = 0, total = 0) => Object.assign(job, { step, done, total });
  fn(set)
    .then(() => Object.assign(job, { running: false, step: "done" }))
    .catch((e) => {
      console.error(e);
      Object.assign(job, { running: false, error: String(e.message ?? e) });
    });
}

// ---------- process 1: preprocess and visualise image patches ----------
async function preprocess(model: string, layer: string, set: (s: string, d?: number, t?: number) => void) {
  const images = loadDataset(); // images_1 + ground_truth_labels_1
  if (!images.length) throw new Error(`no images in ${IMAGES_DIR}; run "npm run gen-data"`);
  const classes = [...new Set(images.map((i) => i.gt))].sort();
  set("model_1 assign: classifying images", 0, images.length);
  const preds = await classifyImages(images.map((i) => abs(i.file)), classes, model, "model_1 assign", (d, t) => set("model_1 assign: classifying images", d, t));
  images.forEach((img, i) => (img.pred = preds[i])); // predicted_labels_1
  set("tool_1 decompose: cutting patches");
  const patches = await decomposePatches(images); // patches_1
  set("model_1 extract: patch embeddings", 0, patches.length);
  const vecs = await extractEmbeddings(patches.map((p) => abs(p.file)), layer, model, "patches", (d, t) => set("model_1 extract: patch embeddings", d, t));
  const embeddings: Record<string, number[]> = {};
  patches.forEach((p, i) => (embeddings[p.id] = vecs[i])); // embeddings_1
  set("tool_2 translate: t-SNE + grid layout");
  const pts = tsne(vecs);
  const { cells, cols, rows } = gridLayout(pts);
  const layout: AppState["layout"] = {};
  patches.forEach((p, i) => (layout[p.id] = cells[i])); // layout_1
  const sameEmbeddings = state.config.layer === layer && state.config.model === model;
  state = { ...state, config: { model, layer }, images, patches, embeddings, layout, grid: { cols, rows }, concepts: sameEmbeddings ? state.concepts : [] };
  save();
}

// ---------- process 4: train and refine a concept classifier ----------
async function trainConcept(concept: Concept, set: (s: string, d?: number, t?: number) => void) {
  const byId = new Map(state.patches.map((p) => [p.id, p]));
  const labeled = concept.labeled.filter((l) => byId.has(l.patchId));
  if (!labeled.some((l) => l.label === "positive") || !labeled.some((l) => l.label === "negative"))
    throw new Error("label at least one positive and one negative example");
  set("tool_3 expand: augmenting labeled patches");
  const augFiles: string[] = [];
  const augLabels: LabeledPatch["label"][] = [];
  for (const l of labeled) {
    const p = byId.get(l.patchId)!;
    const src = l.crop ? await cropPatch(p, l.crop) : abs(p.file);
    const key = l.crop ? path.basename(src, ".png") : p.id;
    const files = await augmentPatch(src, key); // augmented_patches_1
    augFiles.push(...files);
    augLabels.push(...files.map(() => l.label));
  }
  set("model_1 extract: augmented embeddings", 0, augFiles.length);
  const augEmb = await extractEmbeddings(augFiles, state.config.layer, state.config.model, `aug`, (d, t) => set("model_1 extract: augmented embeddings", d, t));
  set("model_2 train: fitting concept classifier");
  const dims = LAYERS[state.config.layer] ?? LAYERS.all;
  const extractor = await trainConceptExtractor(augEmb, augLabels, dims, state.config.layer); // concept_extractor_1
  set("model_2 evaluate: scoring all patches");
  concept.scores = scoreConcept(extractor, state.embeddings); // concept_scores_1
  concept.rounds.push({ round: concept.rounds.length + 1, labeled: structuredClone(labeled), augmentedCount: augFiles.length, extractor, createdAt: new Date().toISOString() });
  concept.diagnosis = undefined; // stale once the extractor changes
  save();
}

// ---------- process 5: diagnose ----------
function diagnose(concept: Concept, threshold: number, maxCount: number) {
  const last = concept.rounds.at(-1);
  if (!last || !concept.scores) throw new Error("train the concept first");
  const classes = classesOf();
  const conceptPatches = selectConceptPatches(concept.scores, threshold, maxCount); // [tool_4 select]
  const conceptImages = imagesOfPatches(conceptPatches, state.patches); // [tool_1 extract]
  const imgById = new Map(state.images.map((i) => [i.id, i]));
  const ci = conceptImages.map((id) => imgById.get(id)!);
  const confusion = confusionMatrix(ci.map((i) => i.gt), ci.map((i) => i.pred ?? ""), classes); // [tool_4 evaluate]
  const byImage = new Map<string, number[][]>();
  for (const p of state.patches) {
    const e = state.embeddings[p.id];
    if (!e) continue;
    if (!byImage.has(p.imageId)) byImage.set(p.imageId, []);
    byImage.get(p.imageId)!.push(e);
  }
  const acts = state.images.map((img) => {
    const es = byImage.get(img.id) ?? [];
    return last.extractor.weights.map((_, d) => es.reduce((s, e) => s + e[d], 0) / (es.length || 1));
  });
  const tcav = tcavScores(acts, state.images.map((i) => i.pred ?? ""), classes, last.extractor.weights);
  concept.diagnosis = { conceptPatches, conceptImages, confusion, tcav, classes };
  save();
}

// ---------- process 6: compare ----------
async function compare(concept: Concept, model: string, set: (s: string, d?: number, t?: number) => void) {
  const d = concept.diagnosis;
  if (!d) throw new Error("run the diagnosis first");
  const imgById = new Map(state.images.map((i) => [i.id, i]));
  const ci = d.conceptImages.map((id) => imgById.get(id)!);
  set(`model_3 assign: ${model} classifying concept images`, 0, ci.length);
  const preds = await classifyImages(ci.map((i) => abs(i.file)), d.classes, model, "model_3 assign", (x, t) => set(`model_3 assign: ${model}`, x, t));
  const predictions: Record<string, string> = {};
  ci.forEach((img, i) => (predictions[img.id] = preds[i])); // comparison_predictions_1
  const otherConfusion = confusionMatrix(ci.map((i) => i.gt), preds, d.classes); // [tool_4 evaluate]
  const difference = differenceMatrix(d.confusion, otherConfusion); // [tool_4 evaluate]
  concept.comparisons.push({ model, predictions, confusion: d.confusion, otherConfusion, difference, classes: d.classes });
  save();
}

// ---------- HTTP ----------
const app = express();
app.use(express.json({ limit: "5mb" }));
app.use("/files", express.static(DATA_DIR));

const findConcept = (id: unknown) => {
  const c = state.concepts.find((x) => x.id === id);
  if (!c) throw new Error("unknown concept");
  return c;
};
const route = (fn: (req: express.Request, res: express.Response) => unknown) => (req: express.Request, res: express.Response) => {
  try {
    const out = fn(req, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
};

app.get("/api/state", route(() => {
  const classes = classesOf();
  const ready = state.images.length > 0 && state.images.every((i) => i.pred);
  return {
    config: state.config,
    layers: Object.fromEntries(Object.entries(LAYERS).map(([k, v]) => [k, v])),
    comparisonModels: COMPARISON_MODELS,
    datasetSize: loadDataset().length,
    classes,
    images: state.images,
    patches: state.patches,
    layout: state.layout,
    grid: state.grid,
    concepts: state.concepts,
    // process 2: model_metrics_1
    metrics: ready ? computeModelMetrics(state.images.map((i) => i.gt), state.images.map((i) => i.pred!), classes) : null,
  };
}));
app.get("/api/job", route(() => job));

app.post("/api/pipeline", route((req) => {
  const model = String(req.body.model ?? state.config.model);
  const layer = LAYERS[req.body.layer] ? String(req.body.layer) : "all";
  runJob("preprocess", (set) => preprocess(model, layer, set));
}));

const LabeledSchema = (l: any): LabeledPatch => {
  if (typeof l?.patchId !== "string" || !["positive", "negative"].includes(l.label)) throw new Error("bad labeled patch");
  const crop = l.crop && ["x", "y", "w", "h"].every((k) => typeof l.crop[k] === "number") ? { x: l.crop.x, y: l.crop.y, w: l.crop.w, h: l.crop.h } : undefined;
  return { patchId: l.patchId, label: l.label, ...(crop ? { crop } : {}) };
};

// process 3 → concept_name_1 + labeled_patches_1 + concept_labels_1
app.post("/api/concepts", route((req) => {
  const name = String(req.body.name ?? "").trim();
  if (!name) throw new Error("concept name is required");
  const concept: Concept = { id: randomUUID().slice(0, 8), name, labeled: (req.body.labeled ?? []).map(LabeledSchema), rounds: [], comparisons: [] };
  state.concepts.push(concept);
  save();
  return concept;
}));
app.put("/api/concepts/:id", route((req) => {
  const c = findConcept(req.params.id);
  if (typeof req.body.name === "string" && req.body.name.trim()) c.name = req.body.name.trim();
  if (Array.isArray(req.body.labeled)) {
    const seen = new Map<string, LabeledPatch>();
    for (const l of req.body.labeled.map(LabeledSchema)) seen.set(l.patchId, l);
    c.labeled = [...seen.values()];
  }
  save();
  return c;
}));
app.delete("/api/concepts/:id", route((req) => {
  state.concepts = state.concepts.filter((c) => c.id !== req.params.id);
  save();
}));
app.post("/api/concepts/:id/train", route((req) => {
  const c = findConcept(req.params.id);
  runJob(`train ${c.name}`, (set) => trainConcept(c, set));
}));
app.post("/api/concepts/:id/rounds/:n/judgment", route((req) => {
  const r = findConcept(req.params.id).rounds.find((x) => x.round === Number(req.params.n));
  if (!r) throw new Error("unknown round");
  r.judgment = String(req.body.text ?? "");
  save();
}));
app.post("/api/concepts/:id/diagnose", route((req) => {
  const c = findConcept(req.params.id);
  diagnose(c, Number(req.body.threshold ?? 0.5), Number(req.body.maxCount ?? 40));
  return c;
}));
app.post("/api/concepts/:id/diagnosis", route((req) => {
  const c = findConcept(req.params.id);
  if (!c.diagnosis) throw new Error("no diagnosis yet");
  c.diagnosis.diagnosis = String(req.body.text ?? "");
  save();
}));
app.post("/api/concepts/:id/compare", route((req) => {
  const c = findConcept(req.params.id);
  const model = String(req.body.model ?? "");
  if (!COMPARISON_MODELS.includes(model)) throw new Error("unknown model");
  runJob(`compare ${c.name} with ${model}`, (set) => compare(c, model, set));
}));
app.post("/api/concepts/:id/comparisons/:i/judgment", route((req) => {
  const cmp = findConcept(req.params.id).comparisons[Number(req.params.i)];
  if (!cmp) throw new Error("unknown comparison");
  cmp.judgment = String(req.body.text ?? "");
  save();
}));

if (process.env.NODE_ENV === "production") {
  app.use(express.static(path.join(ROOT, "dist")));
}

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => console.log(`server on http://localhost:${PORT}`));
