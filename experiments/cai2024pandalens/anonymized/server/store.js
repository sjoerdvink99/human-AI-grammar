// JSON-file persistence for the profile (r5, r9, r12), memories (r28*) and stories (r41).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
const DB = path.join(DATA_DIR, 'db.json');
fs.mkdirSync(MEDIA_DIR, { recursive: true });

const empty = () => ({
  profile: { triggers: [], journalGoal: '', styleGuide: '', purpose: '', style: null, savedPlaces: [], settings: { intervalSec: 20, cooldownSec: 90 } },
  memories: [], stories: [], senseLog: [],
});

let db = fs.existsSync(DB) ? { ...empty(), ...JSON.parse(fs.readFileSync(DB, 'utf8')) } : empty();
export const getDb = () => db;
export function save() { fs.writeFileSync(DB + '.tmp', JSON.stringify(db, null, 2)); fs.renameSync(DB + '.tmp', DB); }
export function setMemories(memories) { db.memories = memories; save(); }

export const newId = (p) => `${p}_${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/mpeg': 'mp3' };
/** Save a data: URL to the media dir; returns the file name or null. */
export function saveDataUrl(dataUrl, prefix) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const m = dataUrl.match(/^data:([\w/+.-]+)(?:;[^,]*)?;base64,(.+)$/s);
  if (!m) throw new Error('Invalid media data');
  const mime = m[1].split(';')[0];
  const ext = EXT[mime];
  if (!ext) throw new Error(`Unsupported media type ${mime}`);
  const name = `${newId(prefix)}.${ext}`;
  fs.writeFileSync(path.join(MEDIA_DIR, name), Buffer.from(m[2], 'base64'));
  return name;
}
export const mediaPath = (name) => path.join(MEDIA_DIR, path.basename(name));
