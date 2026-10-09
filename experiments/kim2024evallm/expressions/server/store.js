// Shared application state, persisted to a JSON file. Field names follow design identifiers.
import fs from 'node:fs';
import path from 'node:path';

const FILE = process.env.STORE_FILE || path.resolve('data/store.json');

export function defaultState() {
  return {
    task: '', // task_1
    criteria: [], // criteria_1*  {id,name,description}
    templates: [], // prompt_templates_1* {id,name,text}
    settings: { scale: 5, generatorModel: 'sonnet', evaluatorModel: 'sonnet', shuffle: true }, // evaluation_settings_1
    dataset: [], // dataset_inputs_1* {id,text}
    embeddings: {}, // input_embeddings_1* id -> number[]
    clusters: {}, // input_clusters_1* id -> int
    sampledIds: [], // sampled_inputs_1* (ids into dataset)
    runs: [], // P1 rounds (each holds generation_prompts, outputs, evaluation_prompts, evaluations, comparisons, performance_overview)
    validation: { samples: [], judgments: [], result: null }, // P9
    experiments: [], // P10/P11
    uploads: [], // P15
  };
}

let state = null;
export function load() {
  if (state) return state;
  try { state = { ...defaultState(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; }
  catch { state = defaultState(); }
  return state;
}
let saveTimer = null;
export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(state, null, 1));
  }, 50);
}
export function reset() { state = defaultState(); save(); return state; }
