import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  DATA_DIR, createRoom, findRoomByCode, loadRoom, updateRoom, currentRound,
  addMember, getMember, putImage, removeImage, addStory, startRound, roundDir,
} from './rooms.js';
import { composeImages } from './compose.js';

const app = express();
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.resolve('public')));

const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const AUDIO_TYPES = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-m4a': 'm4a' };
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  res.status(e.status || 500).json({ error: e.message });
});
const fail = (status, message) => Object.assign(new Error(message), { status });

function requireMember(room, req) {
  const m = getMember(room, req.get('x-member') || '');
  if (!m) throw fail(403, 'join the room first');
  return m;
}

// ---- room_1: create / join -------------------------------------------------
app.post('/api/rooms', wrap(async (req, res) => {
  const room = createRoom(req.body.roomName);
  const member = await updateRoom(room.id, (r) => addMember(r, req.body.memberName));
  res.json({ room: loadRoom(room.id), member });
}));

app.post('/api/rooms/join', wrap(async (req, res) => {
  const found = findRoomByCode(req.body.code);
  if (!found) throw fail(404, 'no room with that code');
  const member = await updateRoom(found.id, (r) => addMember(r, req.body.memberName));
  res.json({ room: loadRoom(found.id), member });
}));

app.get('/api/rooms/:id', wrap(async (req, res) => {
  const room = loadRoom(req.params.id);
  if (!room) throw fail(404, 'room not found');
  res.json({ room });
}));

// ---- [human select] -> images_1* -------------------------------------------
app.post('/api/rooms/:id/images', upload.single('image'), wrap(async (req, res) => {
  if (!req.file) throw fail(400, 'no image');
  const ext = IMAGE_TYPES[req.file.mimetype];
  if (!ext) throw fail(415, 'please choose a JPEG, PNG, WebP or GIF image');
  const room = await updateRoom(req.params.id, (room) => {
    const member = requireMember(room, req);
    const round = currentRound(room);
    if (round.composite_image.status === 'composing') throw fail(409, 'the images are being combined right now');
    if (round.composite_image.status === 'ready') throw fail(409, 'this round is already combined — begin another round for new images');
    const file = `img-${crypto.randomBytes(5).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(roundDir(room.id, round.n), file), req.file.buffer);
    putImage(room, member, { file, mime: req.file.mimetype, caption: req.body.caption });
    return room;
  });
  res.json({ room });
}));

app.delete('/api/rooms/:id/images', wrap(async (req, res) => {
  const room = await updateRoom(req.params.id, (room) => {
    const member = requireMember(room, req);
    if (currentRound(room).composite_image.status !== 'idle' && currentRound(room).composite_image.status !== 'error') {
      throw fail(409, 'this round is already being combined');
    }
    removeImage(room, member);
    return room;
  });
  res.json({ room });
}));

// ---- [model compose]~ -> composite_image_1 ---------------------------------
const STALE_MS = 15 * 60 * 1000;
app.post('/api/rooms/:id/compose', wrap(async (req, res) => {
  const { room, round, images } = await updateRoom(req.params.id, (room) => {
    requireMember(room, req);
    const round = currentRound(room);
    const c = round.composite_image;
    if (c.status === 'composing' && Date.now() - Date.parse(c.startedAt) < STALE_MS) throw fail(409, 'already combining');
    if (round.images.length < 2) throw fail(409, 'at least two family members need to add an image');
    if (round.stories.length > 0) throw fail(409, 'stories have been told about this composite — begin another round instead');
    Object.assign(c, { status: 'composing', error: null, startedAt: new Date().toISOString() });
    return { room, round, images: round.images.slice() };
  });
  res.json({ room });

  const dir = roundDir(room.id, round.n);
  try {
    const result = await composeImages(room, images, dir);
    await updateRoom(room.id, (r) => {
      const c = r.rounds.find((x) => x.n === round.n).composite_image;
      const version = (c.version || 0) + 1;
      const file = `composite-v${version}.svg`;
      fs.writeFileSync(path.join(dir, file), result.svg);
      Object.assign(c, {
        status: 'ready', file, version, title: result.title, description: result.description,
        storyPrompts: result.storyPrompts, error: null, composedAt: new Date().toISOString(),
        fromImages: images.map((i) => i.id),
      });
    });
  } catch (e) {
    console.error('compose failed:', e.message);
    await updateRoom(room.id, (r) => {
      const c = r.rounds.find((x) => x.n === round.n).composite_image;
      Object.assign(c, { status: c.file ? 'ready' : 'error', error: e.message });
    }).catch(() => {});
  }
}));

// ---- [human generate] -> stories_1* ----------------------------------------
app.post('/api/rooms/:id/rounds/:n/stories', upload.single('audio'), wrap(async (req, res) => {
  if (!req.file) throw fail(400, 'no recording');
  const mime = req.file.mimetype.split(';')[0];
  const ext = AUDIO_TYPES[mime];
  if (!ext) throw fail(415, `unsupported audio type ${mime}`);
  const n = Number(req.params.n);
  const room = await updateRoom(req.params.id, (room) => {
    const member = requireMember(room, req);
    if (!room.rounds.some((r) => r.n === n)) throw fail(404, 'round not found');
    const file = `story-${crypto.randomBytes(5).toString('hex')}.${ext}`;
    addStory(room, member, n, { file, mime, durationSec: Number(req.body.durationSec), title: req.body.title });
    fs.writeFileSync(path.join(roundDir(room.id, n), file), req.file.buffer);
    return room;
  });
  res.json({ room });
}));

// ---- another round ---------------------------------------------------------
app.post('/api/rooms/:id/rounds', wrap(async (req, res) => {
  const room = await updateRoom(req.params.id, (room) => {
    requireMember(room, req);
    startRound(room);
    return room;
  });
  res.json({ room });
}));

// ---- media files -----------------------------------------------------------
app.get('/media/:id/:n/:file', (req, res) => {
  const { id, n, file } = req.params;
  if (!/^[a-z0-9]{6}$/.test(id) || !/^\d+$/.test(n) || !/^[\w.-]+$/.test(file)) return res.sendStatus(400);
  const p = path.join(DATA_DIR, id, `round-${n}`, file);
  if (!fs.existsSync(p)) return res.sendStatus(404);
  res.set('Content-Security-Policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline'; media-src 'self'");
  res.set('X-Content-Type-Options', 'nosniff');
  res.sendFile(p);
});

// A crash mid-compose leaves "composing" in the file; clear it at start-up.
for (const id of fs.readdirSync(DATA_DIR)) {
  const room = loadRoom(id);
  if (!room) continue;
  let dirty = false;
  for (const r of room.rounds) {
    if (r.composite_image.status === 'composing') {
      Object.assign(r.composite_image, { status: r.composite_image.file ? 'ready' : 'error', error: 'interrupted by a server restart' });
      dirty = true;
    }
  }
  if (dirty) updateRoom(id, (x) => { x.rounds = room.rounds; });
}

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => console.log(`Family composite stories on http://localhost:${PORT}`));
