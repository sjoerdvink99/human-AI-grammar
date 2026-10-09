// Persistent application state (single user). Keys are named after design identifiers without versions.
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
export const PHOTO_DIR = path.join(DATA_DIR, 'photos');
fs.mkdirSync(PHOTO_DIR, { recursive: true });
const FILE = path.join(DATA_DIR, 'state.json');

const EMPTY = () => ({
  // process 1
  travel_preferences: '',
  interest_questions: [],
  interest_answers: [],
  interest_options: { objects: [], sounds: [] },
  interest_categories: { objects: [], sounds: [] },
  // process 2
  style_preferences: '',
  writing_examples: [],
  writing_choice: null,
  writing_style: '',
  question_examples: [],
  question_choice: null,
  question_style: '',
  // processes 3–6
  moment_records: [],
  // processes 7–9
  moment_options: [],
  selected_moments: [],
  blog: { versions: [], revisions: [], accepted: false },
});

let state = EMPTY();
try { state = { ...EMPTY(), ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { /* fresh */ }

export function getState() { return state; }
export function save() { fs.writeFileSync(FILE, JSON.stringify(state, null, 2)); }
export function reset() {
  state = EMPTY(); save();
  for (const f of fs.readdirSync(PHOTO_DIR)) fs.rmSync(path.join(PHOTO_DIR, f), { force: true });
}
