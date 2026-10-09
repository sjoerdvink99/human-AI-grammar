// JSON-file persistence for the shared state of all six processes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = process.env.STORE_FILE || path.join(root, 'data', 'store.json');
const SAMPLE = path.join(root, 'data', 'sample');

const empty = () => ({
  rubric: null,            // rubric_1
  essays: [],              // essays_1*
  materials: [],           // learning_materials_1*
  considerations: [],      // considerations_1*
  evidenceSpans: {},       // evidence_spans_1*  essayId -> spans
  analyzedRubricHash: null,
  embeddings: {},          // essay_embeddings_1* essayId -> {hash, vector}
  baselineId: null,        // baseline_essay_1
  comparisons: {},         // comparison_1  "current|baseline" -> text
  scores: {},              // scores_1*  essayId -> {criterionId: number}
  feedback: {},            // recorded_feedback_1  essayId -> [entries]
});

let state = load();

function load() {
  try {
    return { ...empty(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
  } catch {
    return empty();
  }
}

export const getState = () => state;

export function save() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(state, null, 2));
}

export function reset(next = {}) {
  state = { ...empty(), ...next };
  save();
}

export function loadSample() {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(SAMPLE, f), 'utf8'));
  reset({ rubric: read('rubric.json'), essays: read('essays.json'), materials: read('materials.json') });
}
