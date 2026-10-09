// @ts-check
// File-based persistence: rendered media and the music library.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DATA_DIR = process.env.SYSTEMX_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');

/** Save a media file and return its public URL. */
export async function saveMedia(name, buf) {
  await fs.mkdir(MEDIA_DIR, { recursive: true });
  await fs.writeFile(path.join(MEDIA_DIR, name), buf);
  return `/media/${name}`;
}

/** Load a saved media file from its public URL. */
export async function loadMedia(url) {
  const name = path.basename(url);
  return fs.readFile(path.join(MEDIA_DIR, name));
}
