// Persistence for room records (room_1) and their stored files.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const ROOMS_DIR = path.join(DATA_DIR, 'rooms');
export const FILES_DIR = path.join(DATA_DIR, 'files');
fs.mkdirSync(ROOMS_DIR, { recursive: true });
fs.mkdirSync(FILES_DIR, { recursive: true });

export const newId = (prefix) => `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
const roomPath = (id) => {
  if (!/^room_[a-f0-9]+$/.test(id)) throw Object.assign(new Error('Bad room id'), { status: 400 });
  return path.join(ROOMS_DIR, `${id}.json`);
};

/**
 * room: { id, name, theme, participants[], createdAt,
 *         selectedImageIds[]            -- images_1 (human select)
 *         compositeVersions[], compositeImage  -- composite_image_1 (+ earlier attempts)
 *         stories[] }                   -- stories_1 (human generate)
 */
export function createRoom({ name, theme, participants }) {
  const room = {
    id: newId('room'),
    name: String(name || '').trim().slice(0, 80) || 'Untitled room',
    theme: String(theme || '').trim().slice(0, 200),
    participants: (Array.isArray(participants) ? participants : [])
      .map(p => String(p).trim().slice(0, 40)).filter(Boolean).slice(0, 12),
    createdAt: new Date().toISOString(),
    selectedImageIds: [],
    compositeVersions: [],
    compositeImage: null,
    stories: [],
  };
  saveRoom(room);
  return room;
}

export function saveRoom(room) {
  fs.writeFileSync(roomPath(room.id), JSON.stringify(room, null, 2));
  return room;
}

export function getRoom(id) {
  const p = roomPath(id);
  if (!fs.existsSync(p)) throw Object.assign(new Error('Room not found'), { status: 404 });
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function listRooms() {
  return fs.readdirSync(ROOMS_DIR).filter(f => f.endsWith('.json'))
    .map(f => JSON.parse(fs.readFileSync(path.join(ROOMS_DIR, f), 'utf8')))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(r => ({ id: r.id, name: r.name, theme: r.theme, createdAt: r.createdAt, stories: r.stories.length }));
}

export function writeFile(name, buf) {
  fs.writeFileSync(path.join(FILES_DIR, name), buf);
}
export function filePath(name) {
  if (!/^[a-z]+_[a-f0-9]+\.[a-z0-9]+$/.test(name)) throw Object.assign(new Error('Bad file'), { status: 400 });
  return path.join(FILES_DIR, name);
}
