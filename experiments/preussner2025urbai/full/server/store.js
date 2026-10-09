// JSON-file persistence for submissions (community_ideas), reactions, comments and idea versions.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
export const IMAGE_DIR = path.join(DATA_DIR, 'images');
const DB_FILE = path.join(DATA_DIR, 'db.json');

fs.mkdirSync(IMAGE_DIR, { recursive: true });

let db = null;
export function load() {
  if (db) return db;
  db = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) : { ideas: [], clusters: null };
  return db;
}
export function save() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}
export const newId = () => crypto.randomBytes(6).toString('hex');
export const imagePath = (id) => path.join(IMAGE_DIR, `${id}.png`);
export const imageUrl = (id) => `/images/${id}.png`;
export function assertImageId(id) {
  if (typeof id !== 'string' || !/^[a-z0-9_-]{4,40}$/i.test(id) || !fs.existsSync(imagePath(id))) {
    throw Object.assign(new Error('Unknown image id'), { status: 400 });
  }
  return id;
}
