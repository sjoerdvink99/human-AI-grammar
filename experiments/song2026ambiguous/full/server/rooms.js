// `room` (artifact record): the shared session family members join.
// Each room holds rounds; each round holds `images` (artifact visual)*, one
// `composite_image` (artifact visual) and `stories` (artifact audio)*.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newId = () => crypto.randomBytes(6).toString('hex');

export function roomDir(roomId) {
  return path.join(DATA_DIR, roomId);
}
export function roundDir(roomId, n) {
  const d = path.join(roomDir(roomId), `round-${n}`);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function roomFile(roomId) {
  return path.join(roomDir(roomId), 'room.json');
}

function newRound(n) {
  return {
    n,
    createdAt: new Date().toISOString(),
    images: [],
    composite_image: { status: 'idle', file: null, title: null, description: null, error: null, version: 0 },
    stories: [],
  };
}

export function createRoom(name) {
  let code;
  do {
    code = Array.from(crypto.randomBytes(6), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  } while (findRoomByCode(code));
  const room = {
    id: code.toLowerCase(),
    code,
    name: (name || 'Our family').slice(0, 80),
    createdAt: new Date().toISOString(),
    members: [],
    rounds: [newRound(1)],
  };
  fs.mkdirSync(roomDir(room.id), { recursive: true });
  saveRoom(room);
  return room;
}

export function findRoomByCode(code) {
  const id = String(code || '').trim().toLowerCase();
  if (!/^[a-z0-9]{6}$/.test(id)) return null;
  return loadRoom(id);
}

export function loadRoom(roomId) {
  if (!/^[a-z0-9]{6}$/.test(roomId)) return null;
  try {
    return JSON.parse(fs.readFileSync(roomFile(roomId), 'utf8'));
  } catch {
    return null;
  }
}

export function saveRoom(room) {
  const f = roomFile(room.id);
  fs.writeFileSync(f + '.tmp', JSON.stringify(room, null, 2));
  fs.renameSync(f + '.tmp', f);
}

/** Load-modify-save under a per-room in-process lock (single server process). */
const locks = new Map();
export async function updateRoom(roomId, fn) {
  const prev = locks.get(roomId) || Promise.resolve();
  let release;
  const mine = new Promise((r) => (release = r));
  locks.set(roomId, prev.then(() => mine));
  await prev;
  try {
    const room = loadRoom(roomId);
    if (!room) throw Object.assign(new Error('room not found'), { status: 404 });
    const result = await fn(room);
    saveRoom(room);
    return result ?? room;
  } finally {
    release();
  }
}

export function currentRound(room) {
  return room.rounds[room.rounds.length - 1];
}

export function addMember(room, name) {
  const member = { id: newId(), name: String(name || '').trim().slice(0, 40) || 'Family member', joinedAt: new Date().toISOString() };
  room.members.push(member);
  return member;
}

export function getMember(room, memberId) {
  return room.members.find((m) => m.id === memberId) || null;
}

/** [human select]: each member contributes one image per round (re-selecting replaces it). */
export function putImage(room, member, { file, mime, caption }) {
  const round = currentRound(room);
  const existing = round.images.find((i) => i.memberId === member.id);
  const img = {
    id: newId(),
    memberId: member.id,
    memberName: member.name,
    file,
    mime,
    caption: String(caption || '').trim().slice(0, 200),
    addedAt: new Date().toISOString(),
  };
  if (existing) {
    round.images[round.images.indexOf(existing)] = img;
    return { img, replaced: existing };
  }
  round.images.push(img);
  return { img, replaced: null };
}

export function removeImage(room, member) {
  const round = currentRound(room);
  const idx = round.images.findIndex((i) => i.memberId === member.id);
  if (idx < 0) return null;
  return round.images.splice(idx, 1)[0];
}

/** [human generate]: a recorded story attached to a round's composite. */
export function addStory(room, member, roundN, { file, mime, durationSec, title }) {
  const round = room.rounds.find((r) => r.n === roundN);
  if (!round) throw Object.assign(new Error('round not found'), { status: 404 });
  if (round.composite_image.status !== 'ready') {
    throw Object.assign(new Error('stories are told about a finished composite'), { status: 409 });
  }
  const story = {
    id: newId(),
    memberId: member.id,
    memberName: member.name,
    file,
    mime,
    durationSec: Number.isFinite(durationSec) ? Math.round(durationSec) : null,
    title: String(title || '').trim().slice(0, 120),
    createdAt: new Date().toISOString(),
  };
  round.stories.push(story);
  return story;
}

/** "Families can begin another round with new images." */
export function startRound(room) {
  const cur = currentRound(room);
  if (cur.composite_image.status !== 'ready') {
    throw Object.assign(new Error('finish the current composite before starting a new round'), { status: 409 });
  }
  const r = newRound(cur.n + 1);
  room.rounds.push(r);
  return r;
}
