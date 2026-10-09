// Filesystem persistence: data/artworks/<id>/{photo.<ext>, audio.<ext>, artwork.json}
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data/artworks');

const IMAGE_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const AUDIO_EXT = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/mpeg': 'mp3' };

const isId = (id) => /^[a-f0-9-]{36}$/.test(id);
const dir = (id) => {
  if (!isId(id)) throw Object.assign(new Error('Invalid id'), { status: 400 });
  return path.join(DATA_DIR, id);
};

export function imageExt(mime) { return IMAGE_EXT[mime]; }
export function audioExt(mime) { return AUDIO_EXT[String(mime).split(';')[0]]; }

export async function createArtwork(photoBuffer, mime) {
  const ext = imageExt(mime);
  if (!ext) throw Object.assign(new Error('Unsupported image type'), { status: 415 });
  const id = crypto.randomUUID();
  await fs.mkdir(dir(id), { recursive: true });
  const photo = `photo.${ext}`;
  await fs.writeFile(path.join(dir(id), photo), photoBuffer);
  const artwork = {
    id,
    created_at: new Date().toISOString(),
    artwork_photo: { file: photo, mime },
    status: 'new',
    title: null,
    descriptive_description: null,
    creative_description: null,
    questions: null,
    version: 0,
    audio_recording: null,
    transcript: null,
    history: [],
  };
  await saveArtwork(artwork);
  return artwork;
}

export async function getArtwork(id) {
  try {
    return JSON.parse(await fs.readFile(path.join(dir(id), 'artwork.json'), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') throw Object.assign(new Error('Artwork not found'), { status: 404 });
    throw e;
  }
}

export async function saveArtwork(artwork) {
  const file = path.join(dir(artwork.id), 'artwork.json');
  await fs.writeFile(file + '.tmp', JSON.stringify(artwork, null, 2));
  await fs.rename(file + '.tmp', file);
}

export function photoPath(artwork) { return path.join(dir(artwork.id), artwork.artwork_photo.file); }
export function audioPath(artwork) { return artwork.audio_recording && path.join(dir(artwork.id), artwork.audio_recording.file); }

export async function saveRecording(artwork, audioBuffer, mime) {
  const ext = audioExt(mime);
  if (!ext) throw Object.assign(new Error('Unsupported audio type'), { status: 415 });
  const file = `audio-${Date.now()}.${ext}`;
  await fs.writeFile(path.join(dir(artwork.id), file), audioBuffer);
  return { file, mime: String(mime).split(';')[0], recorded_at: new Date().toISOString() };
}
