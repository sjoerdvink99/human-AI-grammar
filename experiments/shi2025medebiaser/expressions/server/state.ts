// Workspace state shared by all three processes, persisted as JSON + PNGs under data/.
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_CONFIG,
  type ClassifierSummary,
  type ImageItem,
  type LabelTable,
  type ModelChoice,
  type Round,
  type Split,
  type TrainingConfig,
  type WorkspaceSummary,
} from '../shared/types.ts';
import { deserializeWeights, imageToPatches, serializeWeights, type ClassifierWeights } from './ml/classifier.ts';
import { decodeStoredPng, encodePng } from './data/imageio.ts';
import { providerName } from './model/assign.ts';

export const DATA_DIR = process.env.DATA_DIR ?? path.resolve('data');
export const IMAGE_DIR = path.join(DATA_DIR, 'images');

export interface ClassifierRecord extends ClassifierSummary {
  weights: ClassifierWeights;
}

export interface Workspace {
  datasetName: string | null;
  images: ImageItem[];
  labels: LabelTable | null;
  modelChoice: ModelChoice | null;
  trainingConfig: TrainingConfig;
  split: Split | null;
  classifiers: ClassifierRecord[];
  currentClassifierId: string | null;
  rounds: Round[];
}

export const ws: Workspace = emptyWorkspace();
export const pixels = new Map<string, Float32Array>(); // imageId -> rgb
const patchCache = new Map<string, Float32Array>();

function emptyWorkspace(): Workspace {
  return {
    datasetName: null,
    images: [],
    labels: null,
    modelChoice: null,
    trainingConfig: { ...DEFAULT_CONFIG },
    split: null,
    classifiers: [],
    currentClassifierId: null,
    rounds: [],
  };
}

export function patchesOf(id: string): Float32Array {
  let p = patchCache.get(id);
  if (!p) {
    const rgb = pixels.get(id);
    if (!rgb) throw new Error(`unknown image ${id}`);
    p = imageToPatches(rgb);
    patchCache.set(id, p);
  }
  return p;
}

export function getClassifier(id: string): ClassifierRecord {
  const c = ws.classifiers.find((c) => c.id === id);
  if (!c) throw new Error(`unknown classifier ${id}`);
  return c;
}

export function getRound(id: string): Round {
  const r = ws.rounds.find((r) => r.id === id);
  if (!r) throw new Error(`unknown round ${id}`);
  return r;
}

export function labelRow(id: string): number[] {
  return ws.labels!.rows[id];
}

/** Replace the dataset (images + labels_1). Everything derived from the old dataset is reset. */
export function setDataset(name: string, items: { name: string; rgb: Float32Array; labels: number[] }[], labelNames: string[]) {
  Object.assign(ws, emptyWorkspace(), { trainingConfig: ws.trainingConfig });
  pixels.clear();
  patchCache.clear();
  fs.rmSync(IMAGE_DIR, { recursive: true, force: true });
  fs.mkdirSync(IMAGE_DIR, { recursive: true });
  ws.datasetName = name;
  ws.labels = { labelNames, rows: {} };
  items.forEach((it, i) => {
    const id = `img${String(i).padStart(4, '0')}`;
    ws.images.push({ id, name: it.name });
    ws.labels!.rows[id] = it.labels;
    pixels.set(id, it.rgb);
    fs.writeFileSync(path.join(IMAGE_DIR, `${id}.png`), encodePng(it.rgb));
  });
  save();
}

export function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const json = {
    ...ws,
    classifiers: ws.classifiers.map((c) => ({ ...c, weights: serializeWeights(c.weights) })),
  };
  fs.writeFileSync(path.join(DATA_DIR, 'workspace.json'), JSON.stringify(json));
}

export function load() {
  const file = path.join(DATA_DIR, 'workspace.json');
  if (!fs.existsSync(file)) return false;
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  Object.assign(ws, emptyWorkspace(), json, {
    classifiers: json.classifiers.map((c: any) => ({ ...c, weights: deserializeWeights(c.weights) })),
  });
  for (const img of ws.images) pixels.set(img.id, decodeStoredPng(fs.readFileSync(path.join(IMAGE_DIR, `${img.id}.png`))));
  return true;
}

export function summary(): WorkspaceSummary {
  return {
    datasetName: ws.datasetName,
    images: ws.images,
    labels: ws.labels,
    modelChoice: ws.modelChoice,
    trainingConfig: ws.trainingConfig,
    split: ws.split,
    classifiers: ws.classifiers.map(({ weights: _w, ...rest }) => rest),
    currentClassifierId: ws.currentClassifierId,
    // only the latest round carries its (large) predictions and heatmaps; older ones are fetched on demand
    rounds: ws.rounds.map((r, i) =>
      i === ws.rounds.length - 1 ? r : { ...r, predictions: null, heatmaps: null, updatedPredictions: null, full: false },
    ),
    provider: providerName(),
  };
}

export function nextId(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
}
