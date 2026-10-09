import { mkdirSync } from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DATA_DIR = path.join(ROOT, 'data');
export const THUMB_DIR = path.join(DATA_DIR, 'thumbnails');
export const VIEW_DIR = path.join(DATA_DIR, 'scene_views');
export const LABELS_FILE = path.join(DATA_DIR, 'asset_labels.json');
export const SCENE_FILE = path.join(DATA_DIR, 'scene.json');

for (const d of [DATA_DIR, THUMB_DIR, VIEW_DIR]) mkdirSync(d, { recursive: true });
