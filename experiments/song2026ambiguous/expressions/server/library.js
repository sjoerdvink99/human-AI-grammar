// The picture collection that images_1 is selected from: built-in SVG cards + uploads.
import fs from 'node:fs';
import path from 'node:path';
import { FILES_DIR, DATA_DIR, newId, writeFile } from './store.js';

const LIB_DIR = path.resolve('public/library');
const UPLOADS_INDEX = path.join(DATA_DIR, 'uploads.json');

// Each card: transparent-background SVG drawn on a 200x200 canvas.
export const BUILTIN = [
  { id: 'lib_cat', title: 'Cat', tags: ['animal', 'character'] },
  { id: 'lib_dog', title: 'Dog', tags: ['animal', 'character'] },
  { id: 'lib_dragon', title: 'Little dragon', tags: ['creature', 'character'] },
  { id: 'lib_robot', title: 'Robot', tags: ['character', 'machine'] },
  { id: 'lib_child', title: 'Child', tags: ['person', 'character'] },
  { id: 'lib_castle', title: 'Castle', tags: ['place', 'building'] },
  { id: 'lib_house', title: 'House', tags: ['place', 'building'] },
  { id: 'lib_tree', title: 'Tree', tags: ['nature'] },
  { id: 'lib_rocket', title: 'Rocket', tags: ['vehicle', 'space'] },
  { id: 'lib_boat', title: 'Sailboat', tags: ['vehicle', 'water'] },
  { id: 'lib_moon', title: 'Moon', tags: ['sky', 'night'] },
  { id: 'lib_treasure', title: 'Treasure chest', tags: ['object'] },
  { id: 'lib_balloon', title: 'Balloons', tags: ['object', 'party'] },
  { id: 'lib_cake', title: 'Birthday cake', tags: ['object', 'party'] },
].map(c => ({ ...c, width: 200, height: 200, src: `/library/${c.id.slice(4)}.svg`, kind: 'library' }));

function loadUploads() {
  try { return JSON.parse(fs.readFileSync(UPLOADS_INDEX, 'utf8')); } catch { return []; }
}

export function listImages() {
  return [...BUILTIN, ...loadUploads()];
}

export function getImage(id) {
  const img = listImages().find(i => i.id === id);
  if (!img) throw Object.assign(new Error(`Unknown image ${id}`), { status: 400 });
  return img;
}

const MIME_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

/** Add an uploaded picture to the collection. Width/height come from the client. */
export function addUpload({ title, mime, buffer, width, height }) {
  const ext = MIME_EXT[mime];
  if (!ext) throw Object.assign(new Error('Only PNG, JPEG, WEBP or GIF pictures'), { status: 400 });
  const id = newId('img');
  const file = `${id}.${ext}`;
  writeFile(file, buffer);
  const img = {
    id, title: String(title || 'My picture').trim().slice(0, 60) || 'My picture', tags: ['uploaded'],
    width: Math.max(1, Number(width) || 200), height: Math.max(1, Number(height) || 200),
    src: `/files/${file}`, file, mime, kind: 'upload',
  };
  const all = loadUploads(); all.push(img);
  fs.writeFileSync(UPLOADS_INDEX, JSON.stringify(all, null, 2));
  return img;
}

/** data: URI for an image so the composite SVG is self-contained. */
export function imageDataUri(img) {
  if (img.kind === 'library') {
    const svg = fs.readFileSync(path.join(LIB_DIR, path.basename(img.src)));
    return `data:image/svg+xml;base64,${svg.toString('base64')}`;
  }
  const buf = fs.readFileSync(path.join(FILES_DIR, img.file));
  return `data:${img.mime};base64,${buf.toString('base64')}`;
}
