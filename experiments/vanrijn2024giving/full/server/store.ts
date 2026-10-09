// JSON-file persistence for all application state.
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SETTINGS,
  type MatchChain,
  type PerceptualFactors,
  type RawRating,
  type Robot,
  type Settings,
  type TagChain,
} from '../shared/types.ts';

export const DATA_DIR = process.env.DATA_DIR ?? path.resolve('data');
export const AUDIO_DIR = path.join(DATA_DIR, 'audio');
export const IMAGE_DIR = path.join(DATA_DIR, 'images');
const DB_FILE = path.join(DATA_DIR, 'db.json');

export interface DB {
  settings: Settings;
  robots: Robot[]; // robot_images_1
  sentences: string[]; // sentences_1
  literatureLabels: string[]; // literature_labels_1
  matchChains: Record<string, MatchChain>; // voice_configs_1 (+ history) per robot
  tagChains: Record<string, TagChain>; // key `${modality}:${itemId}` — image_tags / voice_tags
  attributes: string[]; // attributes_1
  imageRatingsRaw: RawRating[]; // image_ratings_raw_1
  voiceRatingsRaw: RawRating[]; // voice_ratings_raw_1
  perceptualFactors: PerceptualFactors | null; // perceptual_factors_1
  imageFeatures: Record<string, number[]>; // cache for tool_3 match
}

let db: DB | null = null;

export function emptyDB(): DB {
  return {
    settings: { ...DEFAULT_SETTINGS },
    robots: [],
    sentences: [],
    literatureLabels: [],
    matchChains: {},
    tagChains: {},
    attributes: [],
    imageRatingsRaw: [],
    voiceRatingsRaw: [],
    perceptualFactors: null,
    imageFeatures: {},
  };
}

export function getDB(): DB {
  if (db) return db;
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  fs.mkdirSync(IMAGE_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    db = { ...emptyDB(), ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) } as DB;
    db.settings = { ...DEFAULT_SETTINGS, ...db.settings };
  } else {
    db = emptyDB();
  }
  return db;
}

let saveTimer: NodeJS.Timeout | null = null;
export function save(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, DB_FILE);
  }, 50);
}

export function saveNow(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 1));
}
