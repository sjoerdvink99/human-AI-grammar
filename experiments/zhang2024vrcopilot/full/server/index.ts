import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  extractObjectRequest, extractRoomRequest, extractWireframeRequest, extractTypeRequest,
  generateObjectCandidates, generateRoomFurniture, generateWireframeLayout, generateFromConstraints,
} from './models.ts';

const app = express();
app.use(express.json({ limit: '1mb' }));

const route = (p: string, fn: (body: any) => Promise<unknown>) =>
  app.post(p, async (req, res) => {
    try { res.json(await fn(req.body)); }
    catch (e) { console.error(e); res.status(502).json({ error: (e as Error).message }); }
  });

const text = (v: unknown) => {
  if (typeof v !== 'string' || !v.trim()) throw new Error('empty transcript');
  return v.trim().slice(0, 500);
};

// process 1
route('/api/object-request', (b) => extractObjectRequest(text(b.object_command)));
route('/api/object-candidates', (b) => generateObjectCandidates(b.manual_layout, b.object_request, b.location));
// process 3
route('/api/room-request', (b) => extractRoomRequest(text(b.room_command)));
route('/api/room-furniture', (b) => generateRoomFurniture(b.room, b.room_request));
// process 4
route('/api/wireframe-request', (b) => extractWireframeRequest(text(b.wireframe_command)));
route('/api/wireframe-layout', (b) => generateWireframeLayout(b.room, b.wireframe_request));
// process 5
route('/api/type-request', (b) => extractTypeRequest(text(b.type_text)));
// process 6
route('/api/constraint-furniture', (b) => generateFromConstraints(b.room, b.furniture_constraints));

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  app.use(express.static(dist));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
