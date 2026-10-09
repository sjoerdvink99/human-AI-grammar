import express from 'express';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ASSET_BY_ID, ASSETS } from '../shared/assets';
import type { Action, ObjectParameters, SceneState, Suggestion } from '../shared/types';
import { annotateAsset, loadAssetLabels, saveThumbnail } from './annotate';
import { transcribe, warmLocalModels } from './local-models';
import { ROOT, SCENE_FILE, THUMB_DIR } from './paths';
import { generateSuggestions, saveSceneView, sceneViewPath, translateToActions } from './suggest';

const app = express();
app.use(express.json({ limit: '25mb' }));
app.use('/thumbnails', express.static(THUMB_DIR, { maxAge: 0 }));

type Handler = (req: express.Request, res: express.Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: express.Request, res: express.Response) =>
  fn(req, res).catch((e: Error) => {
    console.error(e);
    res.status(500).json({ error: e.message });
  });

// ---- Process 1: Annotate 3D Asset Library
app.get('/api/assets', (_req, res) => {
  const labels = new Map(loadAssetLabels().map((l) => [l.assetId, l]));
  res.json(ASSETS.map((a) => ({ assetId: a.id, hasThumbnail: existsSync(path.join(THUMB_DIR, `${a.id}.png`)), label: labels.get(a.id) ?? null })));
});
app.get('/api/asset-labels', (_req, res) => res.json(loadAssetLabels()));
app.post('/api/thumbnails/:assetId', (req, res) => {
  const assetId = String(req.params.assetId);
  if (!ASSET_BY_ID.has(assetId)) return res.status(404).json({ error: 'unknown asset' });
  saveThumbnail(assetId, req.body.png);
  res.json({ ok: true });
});
app.post(
  '/api/annotate/:assetId',
  wrap(async (req, res) => {
    const assetId = String(req.params.assetId);
    if (!ASSET_BY_ID.has(assetId)) return res.status(404).json({ error: 'unknown asset' });
    res.json(await annotateAsset(assetId));
  }),
);

// ---- Process 2: model_2 translate voice_request -> request
app.post(
  '/api/transcribe',
  express.raw({ type: 'application/octet-stream', limit: '20mb' }),
  wrap(async (req, res) => {
    const buf = req.body as Buffer;
    const samples = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    if (samples.length < 1600) return res.status(400).json({ error: 'recording too short' });
    res.json({ request: await transcribe(samples) });
  }),
);

// ---- Process 2: model_1 generate suggestions
app.post(
  '/api/suggest',
  wrap(async (req, res) => {
    const { request, sceneView, objectParameters, room } = req.body as {
      request: string;
      sceneView: string;
      objectParameters: ObjectParameters[];
      room: SceneState['room'];
    };
    if (!request?.trim()) return res.status(400).json({ error: 'empty request' });
    const sceneViewId = saveSceneView(sceneView);
    const suggestions = await generateSuggestions(request.trim(), sceneViewPath(sceneViewId), objectParameters, room);
    res.json({ sceneViewId, suggestions });
  }),
);

// ---- Process 2 (+3): model_1 translate suggestion -> actions, add actions resolved by process 3
app.post(
  '/api/actions',
  wrap(async (req, res) => {
    const { suggestion, sceneViewId, objectParameters, room } = req.body as {
      suggestion: Suggestion;
      sceneViewId: string;
      objectParameters: ObjectParameters[];
      room: SceneState['room'];
    };
    res.json(await translateToActions(suggestion, sceneViewPath(sceneViewId), objectParameters, room));
  }),
);

// ---- Process 5 (+3): Regenerate Suggestion Actions with scene_view_2 + object_parameters_2
app.post(
  '/api/regenerate',
  wrap(async (req, res) => {
    const { suggestion, sceneView, objectParameters, room, previousActions } = req.body as {
      suggestion: Suggestion;
      sceneView: string;
      objectParameters: ObjectParameters[];
      room: SceneState['room'];
      previousActions: Action[];
    };
    const id = saveSceneView(sceneView);
    res.json(await translateToActions(suggestion, sceneViewPath(id), objectParameters, room, previousActions));
  }),
);

// ---- scene persistence
app.get('/api/scene', (_req, res) => res.json(existsSync(SCENE_FILE) ? JSON.parse(readFileSync(SCENE_FILE, 'utf8')) : null));
app.put('/api/scene', (req, res) => {
  writeFileSync(SCENE_FILE, JSON.stringify(req.body, null, 2));
  res.json({ ok: true });
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(ROOT, 'dist');
  app.use(express.static(dist));
}

const PORT = Number(process.env.PORT || 3001);
app.listen(PORT, () => {
  console.log(`System X server on http://localhost:${PORT}`);
  warmLocalModels();
});
