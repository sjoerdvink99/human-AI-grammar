// Application state, named after the design's identifiers (without version suffix).
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const FILE = path.join(DATA_DIR, 'state.json');

export function emptyState() {
  return {
    prompt: '',                    // prompt_1
    pipeline_pairs: [],            // pipeline_pairs_1*
    preliminary_grades: {},        // preliminary_grades_1*
    criteria_suggestions: [],      // criteria_1* (model_1 output, under human review)
    criteria: [],                  // current criteria (criteria_2, later criteria_3)
    criteria_history: [],          // every committed criteria version {version, source, at, items}
    code_assertions: [],           // code_assertions_1*
    grader_prompts: [],            // grader_prompts_1*
    code_results: [],              // code_results_1 (rows)
    llm_results: [],               // llm_results_1 (rows)
    human_grades: {},              // human_grades_n*
    false_failure_threshold: 0.2,  // false_failure_threshold_1
    selected_assertions: [],       // selected_assertions_1*
    evaluation_results: [],        // evaluation_results_1
    evaluation_table: null,        // evaluation_table_1
    run_request: null,             // run_request_1
  };
}

let state = load();

function load() {
  try { return { ...emptyState(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; }
  catch { return emptyState(); }
}

export function getState() { return state; }

export function setState(patch) {
  state = { ...state, ...patch };
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(state, null, 2));
  return state;
}

export function resetState() { return setState(emptyState()); }
