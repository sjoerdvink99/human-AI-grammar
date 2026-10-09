// Project state: every representation of the design lives here, persisted to data/project.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_EXTRACTOR_CONFIG } from './extract.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
export const IMAGE_DIR = path.join(DATA_DIR, 'images');
const FILE = path.join(DATA_DIR, 'project.json');

export function emptyProject() {
  return {
    classes: [],
    images: [], // images_1: {id, file, name}
    holdoutImages: [], // holdout_images_1
    holdoutLabels: {}, // holdout_labels_1: id -> class
    predicateConfig: { predicates: [] }, // predicate_config_1
    extractorConfig: { ...DEFAULT_EXTRACTOR_CONFIG }, // extractor_config_1
    features: {}, // visual_features_1 (pool ids) + holdout_features_1 (holdout ids)
    featureErrors: {}, // id -> [validation errors]
    extraction: { status: 'idle', done: 0, total: 0, errors: [] },
    manualLabels: {}, // manual_labels_n: id -> class
    rulesText: '', // rules_n (formal), canonical text
    rules: [], // parsed rules_n
    autoLabels: {}, // auto_labels_n: id -> {label, rule}
    ruleAccuracy: null, // rule_accuracy_n
    recommended: [], // recommended_images_1
    importance: [], // predicate_importance_1
    rounds: [], // history of rule versions so rounds can be compared / restored
    nextId: 1,
  };
}

let project = null;

export function load() {
  if (project) return project;
  fs.mkdirSync(IMAGE_DIR, { recursive: true });
  project = fs.existsSync(FILE) ? { ...emptyProject(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) } : emptyProject();
  if (project.extraction.status === 'running') project.extraction.status = 'interrupted';
  return project;
}

let saveTimer = null;
export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(project, null, 1));
  }, 50);
}

export function reset() {
  fs.rmSync(IMAGE_DIR, { recursive: true, force: true });
  fs.mkdirSync(IMAGE_DIR, { recursive: true });
  project = emptyProject();
  save();
  return project;
}

/** Copy a file into the image store and register it. */
export function addImage(srcPath, originalName, set, label) {
  const p = load();
  const ext = (path.extname(originalName) || '.png').toLowerCase();
  const id = `${set === 'holdout' ? 'h' : 'p'}${p.nextId++}`;
  const file = `${id}${ext}`;
  fs.copyFileSync(srcPath, path.join(IMAGE_DIR, file));
  const rec = { id, file, name: originalName };
  if (set === 'holdout') { p.holdoutImages.push(rec); p.holdoutLabels[id] = label; }
  else p.images.push(rec);
  return rec;
}

export function imagePath(file) { return path.join(IMAGE_DIR, file); }
