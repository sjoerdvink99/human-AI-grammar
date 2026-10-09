import fs from 'node:fs';
import path from 'node:path';
import type { Artwork } from '../shared/types.js';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const ART_DIR = path.join(DATA_DIR, 'artworks');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(ART_DIR, { recursive: true });

const file = (id: string) => path.join(ART_DIR, `${id.replace(/[^a-z0-9-]/gi, '')}.json`);

export function getArtwork(id: string): Artwork | null {
  try {
    return JSON.parse(fs.readFileSync(file(id), 'utf8')) as Artwork;
  } catch {
    return null;
  }
}

export function saveArtwork(a: Artwork): Artwork {
  const tmp = `${file(a.id)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(a, null, 2));
  fs.renameSync(tmp, file(a.id));
  return a;
}

export function updateArtwork(id: string, fn: (a: Artwork) => void): Artwork {
  const a = getArtwork(id);
  if (!a) throw new Error('not found');
  fn(a);
  return saveArtwork(a);
}

export function listArtworks(): Artwork[] {
  return fs
    .readdirSync(ART_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => getArtwork(f.slice(0, -5)))
    .filter((a): a is Artwork => !!a)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function photoPath(a: Artwork): string {
  return path.join(UPLOAD_DIR, a.artwork_photo.fileName);
}
