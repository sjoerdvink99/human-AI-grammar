// JSON-file persistence for all shared state named in the design.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
export const AUDIO_DIR = path.join(DATA_DIR, 'audio');
export const IMAGE_DIR = path.join(DATA_DIR, 'images');
const DB_FILE = path.join(DATA_DIR, 'db.json');

export const DEFAULT_SENTENCES = [
  'Hello, I am here to help you today.',
  'The package will arrive in about ten minutes.',
  'Please step back, I am opening the door.',
];

// Adjectives commonly used in robot-perception questionnaires (default, editable in the UI).
export const DEFAULT_LITERATURE_LABELS = [
  'humanlike', 'machinelike', 'natural', 'artificial', 'friendly', 'unfriendly', 'competent', 'incompetent',
  'warm', 'cold', 'intelligent', 'safe', 'threatening', 'feminine', 'masculine', 'childlike', 'mature',
  'cute', 'creepy', 'trustworthy', 'calm', 'energetic', 'large', 'small',
];

function emptyDb() {
  return {
    robot_images: [],
    sentences: [...DEFAULT_SENTENCES],
    voice_configs: [],
    slider_rounds: {}, // config_id -> current round's candidate voices (voices_1 of the loop)
    slider_choices: [],
    tags: [], // image_tags + voice_tags, distinguished by `kind`
    tag_feedback: [], // image_tag_feedback + voice_tag_feedback
    literature_labels: [...DEFAULT_LITERATURE_LABELS],
    attributes: [],
    ratings_raw: { image: [], voice: [] },
    image_features: {},
  };
}

let db = null;
export function getDb() {
  if (db) return db;
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  fs.mkdirSync(IMAGE_DIR, { recursive: true });
  db = fs.existsSync(DB_FILE) ? { ...emptyDb(), ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) } : emptyDb();
  return db;
}

let saveTimer = null;
export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db, null, 1));
    fs.renameSync(DB_FILE + '.tmp', DB_FILE);
  }, 50);
}

let counter = 0;
export function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}
