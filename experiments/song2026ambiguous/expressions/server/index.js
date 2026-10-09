import express from 'express';
import path from 'node:path';
import { createRoom, getRoom, saveRoom, listRooms, newId, writeFile, filePath } from './store.js';
import { listImages, getImage, addUpload } from './library.js';
import { composeScene } from './compose.js';

export const MIN_PICTURES = 2, MAX_PICTURES = 6;

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(express.static(path.resolve('public')));
  app.get('/files/:name', (req, res, next) => {
    try { res.sendFile(filePath(req.params.name)); } catch (e) { next(e); }
  });

  const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

  // ---- room_1 -------------------------------------------------------------
  app.get('/api/rooms', (req, res) => res.json(listRooms()));
  app.post('/api/rooms', (req, res) => res.status(201).json(createRoom(req.body || {})));
  app.get('/api/rooms/:id', wrap((req, res) => res.json(getRoom(req.params.id))));

  // ---- images (collection to select from) -------------------------------
  app.get('/api/images', (req, res) => res.json(listImages()));
  app.post('/api/images', express.raw({ type: 'image/*', limit: '8mb' }), wrap((req, res) => {
    const img = addUpload({
      title: decodeURIComponent(req.get('x-title') || ''), mime: req.get('content-type'),
      buffer: req.body, width: req.get('x-width'), height: req.get('x-height'),
    });
    res.status(201).json(img);
  }));

  // ---- [human select] : room_1 -> room_1 + images_1* --------------------
  app.put('/api/rooms/:id/images', wrap((req, res) => {
    const room = getRoom(req.params.id);
    if (room.stories.length) throw httpErr(409, 'Stories were already told about this scene; start a new room to pick other pictures.');
    const ids = [...new Set(Array.isArray(req.body?.imageIds) ? req.body.imageIds : [])];
    if (ids.length < MIN_PICTURES || ids.length > MAX_PICTURES) throw httpErr(400, `Pick ${MIN_PICTURES} to ${MAX_PICTURES} pictures`);
    ids.forEach(getImage);
    room.selectedImageIds = ids;
    room.compositeImage = null; // a new selection invalidates the accepted scene
    res.json(saveRoom(room));
  }));

  // ---- [model compose]~ : room_1 + images_1* -> room_1 + composite_image_1
  // Produces a draft version; a human accepts it (or regenerates) before stories start.
  app.post('/api/rooms/:id/compose', wrap(async (req, res) => {
    const room = getRoom(req.params.id);
    if (room.stories.length) throw httpErr(409, 'This room already has stories about its scene.');
    if (room.selectedImageIds.length < MIN_PICTURES) throw httpErr(400, 'Pick pictures first');
    const images = room.selectedImageIds.map(getImage);
    const scene = await composeScene(room, images);
    const id = newId('comp');
    writeFile(`${id}.svg`, Buffer.from(scene.svg));
    const version = {
      id, title: scene.title, caption: scene.caption, src: `/files/${id}.svg`,
      imageIds: room.selectedImageIds, placements: scene.placements, createdAt: new Date().toISOString(),
    };
    const fresh = getRoom(room.id); // re-read: the call may have taken a while
    fresh.compositeVersions.push(version);
    res.json(saveRoom(fresh));
  }));

  app.post('/api/rooms/:id/composite/accept', wrap((req, res) => {
    const room = getRoom(req.params.id);
    const v = room.compositeVersions.find(c => c.id === req.body?.versionId);
    if (!v) throw httpErr(404, 'Unknown scene version');
    if (room.stories.length) throw httpErr(409, 'The scene is fixed once stories exist.');
    if (v.imageIds.join() !== room.selectedImageIds.join()) throw httpErr(409, 'That scene was made from a different picture selection.');
    room.compositeImage = v.id;
    res.json(saveRoom(room));
  }));

  // ---- [human generate] : + stories_1* (recorded spoken stories) ---------
  app.post('/api/rooms/:id/stories', express.raw({ type: 'audio/*', limit: '30mb' }), wrap((req, res) => {
    const room = getRoom(req.params.id);
    if (!room.compositeImage) throw httpErr(409, 'Accept a scene before telling stories');
    const mime = (req.get('content-type') || '').split(';')[0];
    const ext = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' }[mime];
    if (!ext || !req.body?.length) throw httpErr(400, 'Expected an audio recording');
    const id = newId('story');
    writeFile(`${id}.${ext}`, req.body);
    room.stories.push({
      id, teller: decodeURIComponent(req.get('x-teller') || '').slice(0, 40) || 'Someone',
      durationSec: Math.round(Number(req.get('x-duration')) || 0), mime,
      src: `/files/${id}.${ext}`, compositeImage: room.compositeImage, createdAt: new Date().toISOString(),
    });
    res.status(201).json(saveRoom(room));
  }));

  app.delete('/api/rooms/:id/stories/:storyId', wrap((req, res) => {
    const room = getRoom(req.params.id);
    room.stories = room.stories.filter(s => s.id !== req.params.storyId);
    res.json(saveRoom(room));
  }));

  app.use((err, req, res, _next) => {
    res.status(err.status || 500).json({ error: err.message });
  });
  return app;
}

const httpErr = (status, message) => Object.assign(new Error(message), { status });

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, () => console.log(`Story room running at http://localhost:${port}`));
}
