import express from 'express';
import multer from 'multer';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AudioClip, Detection, FrameAnnotation, FrameRef, Project, SoundPrediction, VideoMeta } from '../shared/types.js';
import { SOUND_TYPES } from '../shared/types.js';
import {
  DATA_DIR, framePath, listProjects, loadProject, pad, projectDir, readCache, saveProject, spectrogramPath,
  updateProject, writeCache,
} from './store.js';
import { detectObjects } from './model/detect.js';
import { tagAudio } from './model/tag.js';
import { groundSounds, trainGrounding } from './model/grounding.js';

const app = express();
app.use(express.json({ limit: '20mb' }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 500_000_000, files: 1200 } });

const wrap =
  (fn: (req: express.Request<{ id: string }>, res: express.Response) => Promise<unknown>) =>
  (req: express.Request<{ id: string }>, res: express.Response) =>
    fn(req, res).catch((e: Error) => {
      console.error(e);
      res.status(500).json({ error: e.message });
    });

app.use('/data', express.static(DATA_DIR));

app.get('/api/projects', wrap(async (_req, res) => res.json(await listProjects())));
app.get('/api/projects/:id', wrap(async (req, res) => res.json(await loadProject(req.params.id))));

/** Stores the output of tool decompose (frames_1* + audio_clips_1*), done in the browser. */
app.post('/api/projects', upload.any(), wrap(async (req, res) => {
  const meta = JSON.parse(String(req.body.meta)) as {
    video: Omit<VideoMeta, 'id' | 'url'>;
    frames: Omit<FrameRef, 'url'>[];
    audioClips: Omit<AudioClip, 'spectrogramUrl'>[];
  };
  const id = crypto.randomUUID().slice(0, 8);
  const dir = projectDir(id);
  await fs.mkdir(path.join(dir, 'frames'), { recursive: true });
  await fs.mkdir(path.join(dir, 'spec'), { recursive: true });
  let videoFile = '';
  for (const f of (req.files as Express.Multer.File[]) ?? []) {
    if (f.fieldname === 'video') {
      await fs.writeFile(path.join(dir, 'video' + (path.extname(f.originalname) || '.mp4')), f.buffer);
      videoFile = 'video' + (path.extname(f.originalname) || '.mp4');
      continue;
    }
    const m = /^(frame|spec)_(\d+)$/.exec(f.fieldname);
    if (!m) continue;
    const i = Number(m[2]);
    await fs.writeFile(m[1] === 'frame' ? framePath(id, i) : spectrogramPath(id, i), f.buffer);
  }
  const project: Project = {
    video: { ...meta.video, id, url: videoFile ? `/data/${id}/${videoFile}` : '' },
    frames: meta.frames.map((f) => ({ ...f, url: `/data/${id}/frames/${pad(f.index)}.jpg` })),
    audioClips: meta.audioClips.map((a) => ({ ...a, spectrogramUrl: `/data/${id}/spec/${pad(a.index)}.png` })),
    vocabulary: [...SOUND_TYPES],
    keyframeAnnotations: [],
    frameAnnotationsHistory: [[]],
    grounding: null,
  };
  await saveProject(project);
  res.json(project);
}));

/** tool compose: persist keyframe_annotations*, frame_annotations* (new version) and vocabulary. */
app.put('/api/projects/:id/annotations', wrap(async (req, res) => {
  const { keyframeAnnotations, frameAnnotations, vocabulary } = req.body as {
    keyframeAnnotations?: FrameAnnotation[];
    frameAnnotations?: FrameAnnotation[];
    vocabulary?: string[];
  };
  let keyframesChanged = false;
  const p = await updateProject(req.params.id, (p) => {
    if (keyframeAnnotations) {
      keyframesChanged = JSON.stringify(keyframeAnnotations) !== JSON.stringify(p.keyframeAnnotations);
      p.keyframeAnnotations = keyframeAnnotations;
    }
    if (frameAnnotations) {
      p.frameAnnotationsHistory.push(frameAnnotations);
      if (p.frameAnnotationsHistory.length > 50) p.frameAnnotationsHistory.shift();
    }
    if (vocabulary) p.vocabulary = [...new Set(vocabulary)];
  });
  if (keyframesChanged) scheduleTraining(req.params.id);
  res.json({ ok: true, versions: p.frameAnnotationsHistory.length });
}));

/** Undo: drop the latest frame_annotations version (earlier versions are kept for this). */
app.post('/api/projects/:id/undo', wrap(async (req, res) => {
  const p = await updateProject(req.params.id, (p) => {
    if (p.frameAnnotationsHistory.length > 1) p.frameAnnotationsHistory.pop();
  });
  res.json(p.frameAnnotationsHistory.at(-1));
}));

async function frameContext(id: string, frameIndex: number) {
  const p = await loadProject(id);
  const clip = p.audioClips[frameIndex];
  if (!p.frames[frameIndex] || !clip) throw new Error('frame out of range');
  return { p, clip };
}

/** model_1 extract */
app.post('/api/projects/:id/detect', wrap(async (req, res) => {
  const { id } = req.params;
  const { frameIndex, force } = req.body as { frameIndex: number; force?: boolean };
  const key = `detect:${frameIndex}`;
  const cache = await readCache(id);
  if (!force && cache[key]) return res.json(cache[key]);
  const { p } = await frameContext(id, frameIndex);
  const detections = await detectObjects(framePath(id, frameIndex), p.video.width, p.video.height);
  await writeCache(id, key, detections);
  res.json(detections);
}));

/** model_2 assign */
app.post('/api/projects/:id/tag', wrap(async (req, res) => {
  const { id } = req.params;
  const { frameIndex, objectTypes, force } = req.body as { frameIndex: number; objectTypes: string[]; force?: boolean };
  const key = `tag:${frameIndex}`;
  const cache = await readCache(id);
  if (!force && cache[key]) return res.json(cache[key]);
  const { p, clip } = await frameContext(id, frameIndex);
  const preds = await tagAudio(spectrogramPath(id, frameIndex), clip.features, objectTypes ?? [], p.vocabulary);
  await writeCache(id, key, preds);
  res.json(preds);
}));

/** model_3 evaluate */
app.post('/api/projects/:id/ground', wrap(async (req, res) => {
  const { id } = req.params;
  const { frameIndex, detections, soundPredictions, force } = req.body as {
    frameIndex: number; detections: Detection[]; soundPredictions: SoundPrediction[]; force?: boolean;
  };
  const { p, clip } = await frameContext(id, frameIndex);
  const key = `ground:${frameIndex}:v${p.grounding?.version ?? 0}`;
  const cache = await readCache(id);
  if (!force && cache[key]) return res.json(cache[key]);
  const scores = await groundSounds(framePath(id, frameIndex), clip.features, detections, soundPredictions, p.grounding);
  await writeCache(id, key, scores);
  res.json(scores);
}));

// ---- model_3 train: triggered whenever confirmed keyframe labels change (debounced, single-flight).
const training = new Map<string, { timer?: NodeJS.Timeout; pending?: boolean; running: boolean; again: boolean; error?: string }>();
function scheduleTraining(id: string) {
  const t = training.get(id) ?? { running: false, again: false };
  training.set(id, t);
  if (t.running) { t.again = true; return; }
  clearTimeout(t.timer);
  t.pending = true;
  t.timer = setTimeout(() => void runTraining(id), 1500);
}
async function runTraining(id: string) {
  const t = training.get(id)!;
  t.pending = false;
  t.running = true;
  t.error = undefined;
  try {
    const p = await loadProject(id);
    const confirmed = p.keyframeAnnotations.filter((k) => k.confirmed);
    if (confirmed.length) {
      const features = new Map(p.audioClips.map((a) => [a.index, a.features]));
      const params = await trainGrounding(confirmed, features, p.grounding);
      await updateProject(id, (q) => { q.grounding = params; });
    }
  } catch (e) {
    t.error = (e as Error).message;
    console.error('training failed', e);
  } finally {
    t.running = false;
    if (t.again) { t.again = false; scheduleTraining(id); }
  }
}
app.post('/api/projects/:id/train', wrap(async (req, res) => {
  scheduleTraining(req.params.id);
  res.json({ scheduled: true });
}));
app.get('/api/projects/:id/training', wrap(async (req, res) => {
  const p = await loadProject(req.params.id);
  const t = training.get(req.params.id);
  res.json({ running: !!t?.running || !!t?.pending, error: t?.error ?? null, grounding: p.grounding });
}));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
