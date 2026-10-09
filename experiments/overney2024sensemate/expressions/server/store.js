// JSON-file persistence for all shared state.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const STORE = process.env.STORE_PATH || join(root, 'data', 'store.json');
const SEED = join(root, 'data', 'seed.json');

function empty(seed) {
  return {
    snippets: seed.snippets, // snippets_1*
    codebook: seed.codebook, // codebook_1
    human_themes: {}, // snippetId -> human_themes_1*
    runs: {}, // snippetId -> {embeddings, rationales, theme_predictions, confidence_scores, recommendations, at}
    decisions: {}, // snippetId -> recId -> recommendation_decision_1
    accepted_themes: {}, // snippetId -> accepted_theme_1[]
    questions: {}, // snippetId -> recId -> questions_1*
    answers: {}, // snippetId -> recId -> answers_1*
    feedback: [], // rationale_feedback_1 and missed_theme_feedback_1 records
  };
}

let db;
export function load() {
  if (db) return db;
  const seed = JSON.parse(readFileSync(SEED, 'utf8'));
  db = existsSync(STORE) ? { ...empty(seed), ...JSON.parse(readFileSync(STORE, 'utf8')) } : empty(seed);
  return db;
}

export function save() {
  mkdirSync(dirname(STORE), { recursive: true });
  writeFileSync(STORE, JSON.stringify(db, null, 2));
}

export function reset(data) {
  const seed = JSON.parse(readFileSync(SEED, 'utf8'));
  db = empty(data ?? seed);
  save();
  return db;
}
