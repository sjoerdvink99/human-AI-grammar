import express, { NextFunction, Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import * as agent from './agent.js';
import { enqueue, frameDir, resumePending } from './preprocess.js';
import {
  addVideo,
  deleteVideo,
  FOOTAGE_DIR,
  FRAMES_DIR,
  getGallery,
  getVideo,
  OUTPUT_DIR,
  resetGalleryOrder,
  videos,
} from './store.js';
import { timeline, vectorStore } from './state.js';
import { synthesize } from './synth.js';
import { trimWithLanguage } from './trim.js';

const app = express();
app.use(express.json());

const upload = multer({
  storage: multer.diskStorage({
    destination: FOOTAGE_DIR,
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${path.extname(file.originalname) || '.mp4'}`),
  }),
  fileFilter: (_req, file, cb) => cb(null, file.mimetype.startsWith('video/')),
});

const wrap =
  (fn: (req: Request, res: Response) => unknown) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out ?? fullState());
    } catch (e) {
      next(e);
    }
  };

/** Everything the UI needs, in one snapshot. */
function fullState() {
  return {
    videos: videos(),
    gallery: getGallery(),
    timeline: timeline.current,
    canUndo: timeline.canUndo,
    lastEdit: timeline.lastLabel,
    agent: agent.getAgentState(),
  };
}

app.get('/api/state', wrap(() => fullState()));

/* ---- Process 1: upload footage → preprocessing ---- */
app.post(
  '/api/videos',
  upload.array('files', 50),
  wrap((req) => {
    const files = (req.files as Express.Multer.File[]) ?? [];
    if (!files.length) throw Object.assign(new Error('No video files received'), { status: 400 });
    for (const f of files) enqueue(addVideo(f.originalname, f.filename).id);
  }),
);
app.post('/api/videos/:id/reprocess', wrap((req) => void enqueue(Number(req.params.id))));
app.delete(
  '/api/videos/:id',
  wrap((req) => {
    const id = Number(req.params.id);
    const v = getVideo(id);
    if (!v) return;
    deleteVideo(id);
    vectorStore.remove(id);
    fs.rmSync(path.join(FOOTAGE_DIR, v.file), { force: true });
    fs.rmSync(frameDir(id), { recursive: true, force: true });
    timeline.prune(new Set(videos().map((x) => x.id)));
  }),
);
app.post('/api/gallery/reset', wrap(() => void resetGalleryOrder()));

/* ---- Processes 3 & 4: agent ---- */
app.post('/api/agent/command', wrap((req) => void agent.command(String(req.body.text ?? ''))));
app.post('/api/agent/revise', wrap((req) => void agent.revise(String(req.body.text ?? ''))));
app.post('/api/agent/accept', wrap(() => void agent.accept()));
app.post('/api/agent/abandon', wrap(() => void agent.abandon()));
app.post('/api/agent/approve', wrap(() => void agent.approve()));
app.post('/api/agent/cancel', wrap(() => void agent.cancel()));
app.post('/api/agent/clear', wrap(() => void agent.clearConversation()));

/* ---- Timeline: processes 8, 10, 12, 13, 14 ---- */
app.post(
  '/api/timeline/add',
  wrap((req) => {
    const ids: number[] = req.body.videoIds ?? [];
    const vs = ids.map((id) => getVideo(Number(id))).filter((v) => v && v.status === 'ready');
    timeline.add(vs.map((v) => ({ id: v!.id, frameCount: v!.frameCount })));
  }),
);
app.post('/api/timeline/reorder', wrap((req) => void timeline.reorder((req.body.order ?? []).map(Number))));
app.post(
  '/api/timeline/trim',
  wrap((req) => {
    const v = getVideo(Number(req.body.videoId));
    if (!v) throw new Error('Unknown video');
    timeline.setTrim(v.id, Number(req.body.startFrame), Number(req.body.endFrame), v.frameCount, 'Trimmed clip manually');
  }),
);
app.post('/api/timeline/remove', wrap((req) => void timeline.remove((req.body.videoIds ?? []).map(Number))));
app.post('/api/timeline/clear', wrap(() => void timeline.clear()));
app.post('/api/timeline/undo', wrap(() => void timeline.undo()));

/* ---- Process 11 ---- */
app.post(
  '/api/trim/language',
  wrap(async (req) => {
    const r = await trimWithLanguage(Number(req.body.videoId), String(req.body.command ?? ''));
    return { startFrame: r.startFrame, endFrame: r.endFrame, rationale: r.rationale, state: fullState() };
  }),
);

/* ---- Process 15 ---- */
app.post(
  '/api/preview',
  wrap(async () => ({ url: `/media/output/${await synthesize(timeline.current)}` })),
);

/* ---- media ---- */
app.use('/media/footage', express.static(FOOTAGE_DIR));
app.use('/media/frames', express.static(FRAMES_DIR));
app.use('/media/output', express.static(OUTPUT_DIR));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(err.status ?? 400).json({ error: String(err?.message ?? err) });
});

const PORT = Number(process.env.PORT ?? 3001);
app.listen(PORT, () => {
  console.log(`System X server on http://localhost:${PORT}`);
  resumePending();
});
