import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { ANIMATION_LIBRARY } from '../shared/animations';
import { CMAS_ACTIONS, getAction, isValidGrade } from '../shared/cmas';
import { PIPELINE_STEPS, type Assessment, type StepId, type TrainingVideo } from '../shared/types';
import { runPipeline } from './pipeline';
import { FRAME_DIR, getDb, newId, removeVideoFiles, save, storeVideo, VIDEO_DIR, type UploadMeta } from './store';

const app = express();
app.use('/media/videos', express.static(VIDEO_DIR));
app.use('/media/frames', express.static(FRAME_DIR));

const wrap = (fn: (req: express.Request, res: express.Response) => unknown) =>
  async (req: express.Request, res: express.Response) => {
    try { await fn(req, res); } catch (e) { res.status(400).json({ error: (e as Error).message }); }
  };

/** Two-part upload: the client posts JSON metadata (incl. keyframe data URLs) and gets an upload id,
 *  then posts the raw video body to the training-video or assessment endpoint with that id. */
const pendingMeta = new Map<string, UploadMeta & Record<string, unknown>>();

app.post('/api/uploads', express.json({ limit: '30mb' }), wrap((req, res) => {
  const id = newId();
  pendingMeta.set(id, req.body);
  res.json({ id });
}));

function takeUpload(req: express.Request) {
  const id = String(req.params.uploadId);
  const meta = pendingMeta.get(id);
  if (!meta) throw new Error('unknown upload id');
  pendingMeta.delete(id);
  const ext = path.extname(meta.originalName).slice(1) || 'mp4';
  return { id, meta, asset: storeVideo(id, ext, req.body as Buffer, meta) };
}

app.get('/api/meta', (_req, res) => {
  res.json({ actions: CMAS_ACTIONS, animations: ANIMATION_LIBRARY, steps: PIPELINE_STEPS });
});

// ---------- process 1: training_videos → [human_1 select] → exemplar_videos ----------
app.get('/api/training-videos', (_req, res) => res.json(getDb().trainingVideos));

app.post('/api/training-videos/:uploadId', express.raw({ type: '*/*', limit: '1gb' }), wrap((req, res) => {
  const { meta, asset } = takeUpload(req);
  const actionId = String(meta.actionId);
  getAction(actionId);
  const knownGrade = Number(meta.knownGrade);
  if (!isValidGrade(actionId, knownGrade)) throw new Error('known grade out of range for this action');
  const tv: TrainingVideo = { ...asset, actionId, knownGrade, exemplar: false };
  getDb().trainingVideos.push(tv);
  save();
  res.json(tv);
}));

/** human_1 select: set which training videos are exemplars */
app.put('/api/exemplars', express.json(), wrap((req, res) => {
  const ids = new Set<string>(req.body.ids ?? []);
  for (const t of getDb().trainingVideos) t.exemplar = ids.has(t.id);
  save();
  res.json(getDb().trainingVideos);
}));

app.delete('/api/training-videos/:id', wrap((req, res) => {
  const db = getDb();
  const tv = db.trainingVideos.find((t) => t.id === req.params.id);
  if (!tv) throw new Error('not found');
  db.trainingVideos = db.trainingVideos.filter((t) => t !== tv);
  removeVideoFiles(tv);
  save();
  res.json({ ok: true });
}));

// ---------- process 2 ----------
app.get('/api/assessments', (_req, res) => res.json(getDb().assessments));
app.get('/api/assessments/:id', wrap((req, res) => {
  const a = getDb().assessments.find((x) => x.id === req.params.id);
  if (!a) throw new Error('not found');
  res.json(a);
}));

app.post('/api/assessments/:uploadId', express.raw({ type: '*/*', limit: '1gb' }), wrap((req, res) => {
  const { id, meta, asset } = takeUpload(req);
  const cmasAction = String(meta.cmasAction);
  getAction(cmasAction);
  const exemplarIds = getDb().trainingVideos.filter((t) => t.exemplar && t.actionId === cmasAction).map((t) => t.id);
  const steps = Object.fromEntries(PIPELINE_STEPS.map((s) => [s.id, { state: 'pending' }])) as Assessment['steps'];
  const a: Assessment = {
    id, createdAt: new Date().toISOString(), status: 'running', cmasAction, patientVideo: asset, exemplarIds, steps,
  };
  getDb().assessments.unshift(a);
  save();
  void runPipeline(a);
  res.json(a);
}));

app.post('/api/assessments/:id/retry', wrap((req, res) => {
  const a = getDb().assessments.find((x) => x.id === req.params.id);
  if (!a) throw new Error('not found');
  if (a.status === 'running') throw new Error('already running');
  for (const s of Object.keys(a.steps) as StepId[]) if (a.steps[s].state !== 'done') a.steps[s] = { state: 'pending' };
  void runPipeline(a);
  res.json(a);
}));

/** human_2 evaluate → final_grade */
app.post('/api/assessments/:id/final-grade', express.json(), wrap((req, res) => {
  const a = getDb().assessments.find((x) => x.id === req.params.id);
  if (!a) throw new Error('not found');
  if (a.status !== 'review' && a.status !== 'final') throw new Error('assessment is not ready for review');
  const g = Number(req.body.grade);
  if (!isValidGrade(a.cmasAction, g)) throw new Error('grade out of range for this action');
  a.finalGrade = g;
  a.finalizedAt = new Date().toISOString();
  a.status = 'final';
  save();
  res.json(a);
}));

app.delete('/api/assessments/:id', wrap((req, res) => {
  const db = getDb();
  const a = db.assessments.find((x) => x.id === req.params.id);
  if (!a) throw new Error('not found');
  if (a.status === 'running') throw new Error('cannot delete while running');
  db.assessments = db.assessments.filter((x) => x !== a);
  removeVideoFiles(a.patientVideo);
  save();
  res.json({ ok: true });
}));

// mark interrupted runs as errors so they can be retried
for (const a of getDb().assessments) if (a.status === 'running') {
  a.status = 'error';
  for (const s of Object.keys(a.steps) as StepId[]) if (a.steps[s].state === 'running') a.steps[s] = { state: 'error', error: 'server restarted' };
}
save();

const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/media).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
