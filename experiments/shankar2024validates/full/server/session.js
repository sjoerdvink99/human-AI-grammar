// Session store: one JSON file per session under data/sessions/.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DIR = process.env.DATA_DIR || path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'data', 'sessions');
const cache = new Map();

export const newId = (prefix) => `${prefix}_${crypto.randomBytes(4).toString('hex')}`;

export function createSession({ name, prompt, pipeline_pairs, criteria = [], parent_id = null }) {
  const s = {
    id: newId('s'),
    name: name || 'Untitled session',
    created_at: new Date().toISOString(),
    parent_id,
    prompt,                      // prompt_1
    pipeline_pairs,              // pipeline_pairs_1*
    preliminary_grades: [],      // preliminary_grades_1*
    preliminary_pair_id: null,   // preliminary_pair_1
    criteria_1: [],              // model_1 suggestions, kept for comparison
    criteria,                    // criteria_2 (or criteria_3 carried into a new session)
    criteria_source: criteria.length ? 'refined' : null,
    code_assertions: [],         // code_assertions_1*
    grader_prompts: [],          // grader_prompts_1*
    code_results: [],            // code_results_1
    llm_results: [],             // llm_results_1
    human_grades: [],            // human_grades_1*
    sampled_pair_id: null,       // sampled_pair_1
    grading_stopped: false,
    false_failure_threshold: null, // false_failure_threshold_1
    selected_assertions: [],     // selected_assertions_1*
    evaluation_results: [],      // evaluation_results_1
    jobs: {},                    // background job status for UI
  };
  save(s);
  return s;
}

export function save(s) {
  cache.set(s.id, s);
  fs.mkdirSync(DIR, { recursive: true });
  const file = path.join(DIR, `${s.id}.json`);
  fs.writeFileSync(file + '.tmp', JSON.stringify(s, null, 1));
  fs.renameSync(file + '.tmp', file);
}

export function load(id) {
  if (!/^s_[0-9a-f]+$/.test(id)) return null;
  if (cache.has(id)) return cache.get(id);
  const file = path.join(DIR, `${id}.json`);
  if (!fs.existsSync(file)) return null;
  const s = JSON.parse(fs.readFileSync(file, 'utf8'));
  // Jobs cannot survive a restart.
  for (const j of Object.values(s.jobs || {})) if (j.status === 'running') { j.status = 'error'; j.error = 'server restarted'; }
  cache.set(id, s);
  return s;
}

export function list() {
  fs.mkdirSync(DIR, { recursive: true });
  return fs.readdirSync(DIR).filter((f) => f.endsWith('.json'))
    .map((f) => load(f.replace(/\.json$/, '')))
    .filter(Boolean)
    .map((s) => ({ id: s.id, name: s.name, created_at: s.created_at, parent_id: s.parent_id, n_pairs: s.pipeline_pairs.length, n_criteria: s.criteria.length }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}
