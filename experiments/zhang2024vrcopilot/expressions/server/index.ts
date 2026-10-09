import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from './prompts.js';

const app = express();
app.use(express.json({ limit: '1mb' }));

type Handler = (body: any) => Promise<unknown>;
const route = (url: string, fn: Handler) =>
  app.post(url, async (req, res) => {
    try {
      res.json(await fn(req.body ?? {}));
    } catch (e: any) {
      console.error(url, e?.message);
      res.status(500).json({ error: e?.message || String(e) });
    }
  });

const text = (v: unknown) => {
  if (typeof v !== 'string' || !v.trim()) throw new Error('Empty command.');
  return v.trim().slice(0, 2000);
};

// P1
route('/api/extract/object', (b) => P.extractObjectRequest(text(b.objectCommand)));
route('/api/generate/candidates', (b) => P.generateObjectCandidates(b.room, b.layout ?? [], b.objectRequest, b.location));
// P3
route('/api/extract/room', (b) => P.extractRoomRequest(text(b.roomCommand)));
route('/api/generate/room-layout', (b) => P.generateRoomLayout(b.room, b.roomRequest));
// P4
route('/api/extract/wireframe', (b) => P.extractWireframeRequest(text(b.wireframeCommand)));
route('/api/generate/wireframes', (b) => P.generateWireframes(b.room, b.wireframeRequest));
// P5
route('/api/extract/type', (b) => P.extractTypeRequest(text(b.typeText)));
// P6
route('/api/generate/zone-furniture', (b) => P.generateZoneFurniture(b.furnitureConstraints ?? []));

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT || 3001);
app.listen(port, () => console.log(`API on http://localhost:${port}`));
