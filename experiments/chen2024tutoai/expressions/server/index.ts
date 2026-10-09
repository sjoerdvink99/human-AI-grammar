import express from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { current } from './current.ts';
import { isRunning, startPipeline } from './pipeline.ts';
import { emptyProject, framesDir, listProjects, loadProject, projectDir, saveProject, updateProject } from './store.ts';
import { composeDependencies } from './tools.ts';
import { parseTranscript } from './transcript.ts';
import { renderTutorial } from './tutorial.ts';
import type { Frame, Project } from './types.ts';

const app = express();
app.use(express.json({ limit: '5mb' }));
const upload = multer({ dest: resolve('data/uploads'), limits: { fileSize: 2 * 1024 ** 3 } });

const getProject = (id: string): Project => {
  const p = loadProject(id);
  if (!p) throw Object.assign(new Error('project not found'), { status: 404 });
  return p;
};
const view = (p: Project) => ({ ...p, running: isRunning(p.id) });

app.get('/api/projects', (_req, res) => res.json(listProjects()));

/** Starting state of processes 1 and 2: video_1 (+ frames sampled in the browser) and transcript_1.
 *  Creating a project triggers the pipeline. */
app.post(
  '/api/projects',
  upload.fields([{ name: 'video', maxCount: 1 }, { name: 'frames', maxCount: 200 }]),
  (req, res) => {
    const files = req.files as Record<string, Express.Multer.File[]>;
    const video = files?.video?.[0];
    const frames = files?.frames ?? [];
    const meta = JSON.parse(req.body.meta ?? '{}') as {
      name?: string;
      duration: number;
      width: number;
      height: number;
      frameTimes: number[];
    };
    const transcriptRaw = String(req.body.transcript ?? '');
    if (!video) return res.status(400).json({ error: 'video file is required' });
    if (!transcriptRaw.trim()) return res.status(400).json({ error: 'transcript is required' });
    if (frames.length === 0) return res.status(400).json({ error: 'no frames were sampled from the video' });

    const id = randomUUID().slice(0, 8);
    const dir = projectDir(id);
    mkdirSync(framesDir(id), { recursive: true });
    const videoFile = `video${extname(video.originalname) || '.mp4'}`;
    renameSync(video.path, join(dir, videoFile));
    const frameList: Frame[] = frames.map((f, i) => {
      const fid = `f${String(i).padStart(3, '0')}`;
      renameSync(f.path, join(framesDir(id), `${fid}.jpg`));
      return { id: fid, t: Number(meta.frameTimes?.[i] ?? i), file: `frames/${fid}.jpg` };
    });

    const p = emptyProject(id, meta.name?.trim() || video.originalname.replace(/\.[^.]+$/, ''));
    p.video_1 = { file: videoFile, mime: video.mimetype, duration: meta.duration, width: meta.width, height: meta.height };
    p.frames = frameList;
    p.transcript_1 = parseTranscript(transcriptRaw, meta.duration);
    if (p.transcript_1.length === 0) return res.status(400).json({ error: 'could not read any transcript text' });
    saveProject(p);
    startPipeline(id, 'all');
    res.json(view(loadProject(id)!));
  },
);

app.get('/api/projects/:id', (req, res) => res.json(view(getProject(req.params.id))));

/** Regenerate a generative process (~): p1 = steps + thumbnails, p2 = objects + regions. Process 3 reruns after. */
app.post('/api/projects/:id/run', (req, res) => {
  const p = getProject(req.params.id);
  const which = (req.body?.which ?? 'all') as 'all' | 'p1' | 'p2';
  if (!['all', 'p1', 'p2'].includes(which)) return res.status(400).json({ error: 'bad process' });
  if (!startPipeline(p.id, which)) return res.status(409).json({ error: 'already running' });
  res.json(view(loadProject(p.id)!));
});

/** Process 4 human edits. Only the human-owned representations can be written. */
const EDITABLE = [
  'name',
  'steps_2',
  'thumbnails_1',
  'objects_2',
  'step_objects_2',
  'object_images_1',
  'object_regions_2',
  'dependencies_3',
] as const;
app.patch('/api/projects/:id', (req, res) => {
  getProject(req.params.id);
  const p = updateProject(req.params.id, (q) => {
    for (const k of EDITABLE) if (k in req.body) (q as unknown as Record<string, unknown>)[k] = req.body[k];
  });
  res.json(view(p));
});

/** [tool_2 compose] in process 4: step_objects_2 -> dependencies_2 (replaces the human-edited dependencies_3). */
app.post('/api/projects/:id/compose', (req, res) => {
  const p = updateProject(req.params.id, (q) => {
    const c = current(q);
    q.dependencies_2 = composeDependencies(c.steps, c.stepObjects);
    q.dependencies_3 = null;
  });
  res.json(view(p));
});

/** [tool_3 translate]: -> tutorial_1 */
app.get('/api/projects/:id/tutorial', (req, res) => {
  const p = getProject(req.params.id);
  const html = renderTutorial(p);
  if (req.query.download) {
    const fname = p.name.replace(/[^\w.-]+/g, '_') || 'tutorial';
    res.setHeader('Content-Disposition', `attachment; filename="${fname}.html"`);
  }
  res.type('html').send(html);
});

app.get('/api/projects/:id/video', (req, res) => {
  const p = getProject(req.params.id);
  if (!p.video_1) return res.sendStatus(404);
  res.sendFile(join(projectDir(p.id), p.video_1.file));
});
app.get('/api/projects/:id/frames/:frame', (req, res) => {
  if (!/^f\d{3}$/.test(req.params.frame)) return res.sendStatus(400);
  res.setHeader('Cache-Control', 'max-age=86400');
  res.sendFile(join(framesDir(req.params.id), `${req.params.frame}.jpg`));
});

const dist = resolve('dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(dist, 'index.html')));
}

app.use((err: Error & { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(err.status ?? 500).json({ error: err.message });
});

const port = Number(process.env.PORT || 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
