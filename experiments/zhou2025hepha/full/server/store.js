// Application state: one labeling project, persisted to data/project.json.
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
export const FILES_DIR = path.join(DATA_DIR, 'files');
const FILE = path.join(DATA_DIR, 'project.json');

export function emptyState() {
  return {
    images: [], // images_1: artifact visual*
    holdoutImages: [], // holdout_images_1: artifact visual*
    holdoutLabels: {}, // holdout_labels_1: label categorical*
    predicateConfig: { classes: [], objectTypes: [], attributes: [], relations: [], sceneAttributes: [] }, // predicate_config_1
    extractorConfig: { model: 'haiku', batchSize: 4, concurrency: 3, extractAttributes: true, extractRelations: true, extractScene: true, notes: '' }, // extractor_config_1
    visualFeatures: {}, // visual_features_1: artifact record*
    holdoutFeatures: {}, // holdout_features_1: artifact record*
    featureErrors: {},
    manualLabels: {}, // manual_labels_n: label categorical*
    rules: [], // rules_n: artifact formal*
    banned: [], // banned clause signatures (rule editor "ban")
    autoLabels: {}, // auto_labels_n: label categorical*
    ruleAccuracy: null, // rule_accuracy_n: evaluation numeric*
    recommendedImages: [], // recommended_images_1: selection record*
    predicateImportance: null, // predicate_importance_1: evaluation numeric*
    history: [], // earlier rounds (versions) for comparison and revert
    job: null,
  };
}

export function load() {
  try {
    return { ...emptyState(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')), job: null };
  } catch {
    return emptyState();
  }
}

export function save(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const { job, ...rest } = state;
  fs.writeFileSync(FILE, JSON.stringify(rest));
}
