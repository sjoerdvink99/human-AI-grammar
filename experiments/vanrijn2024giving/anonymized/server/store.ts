// JSON-file persistence for all application state.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Db } from '../shared/types.ts';
import { SEED_VOCABULARY, seedItems } from './seed.ts';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
export const FILES_DIR = path.join(DATA_DIR, 'files');
const DB_FILE = path.join(DATA_DIR, 'db.json');

export const newId = (prefix: string) => `${prefix}-${crypto.randomBytes(5).toString('hex')}`;

export function writeDataFile(name: string, data: string | Buffer): string {
  fs.mkdirSync(FILES_DIR, { recursive: true });
  fs.writeFileSync(path.join(FILES_DIR, name), data);
  return `/files/${name}`;
}
export function readDataFile(url: string): Buffer {
  return fs.readFileSync(path.join(FILES_DIR, path.basename(url)));
}

function empty(): Db {
  return {
    items: seedItems(writeDataFile),
    features: [],
    rawAudio: [],
    sounds: [],
    selections: [],
    labels: { image: [], sound: [] },
    reviews: { image: [], sound: [] },
    vocabulary: [...SEED_VOCABULARY],
    descriptors: [],
    sessions: [],
    aggregates: {},
    profile: null,
  };
}

let db: Db | null = null;
export function getDb(): Db {
  if (db) return db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) as Db;
  else {
    db = empty();
    save();
  }
  return db;
}
export function save() {
  if (!db) return;
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}
