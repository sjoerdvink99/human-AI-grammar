import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { DEFAULT_SETTINGS, customPersonaComment, replyToComment, startRun } from './pipeline.ts';
import { defaultPersonas, loadPersonas, savePersonas } from './personas.ts';
import { PROJECTS_DIR, getProject, listProjects, projectDir, saveProject } from './store.ts';
import type { Project, VideoMetadata } from './types.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));
fs.mkdirSync(PROJECTS_DIR, { recursive: true });

const upload = multer({ dest: path.join(PROJECTS_DIR, '_incoming'), limits: { fileSize: 1024 * 1024 * 1024 } });

const MetadataIn = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  description: z.string().max(5000).default(''),
  tags: z.array(z.string().trim().min(1)).max(30).default([]),
  channel: z.string().trim().max(80).default(''),
  category: z.string().trim().max(80).default(''),
});

function parseMetadata(raw: unknown): VideoMetadata {
  const m = MetadataIn.parse(typeof raw === 'string' ? JSON.parse(raw) : raw);
  return { ...m, duration: 0 };
}

const SettingsIn = z.object({
  maxFrames: z.coerce.number().int().min(1).max(24).default(DEFAULT_SETTINGS.maxFrames),
  topK: z.coerce.number().int().min(1).max(20).default(DEFAULT_SETTINGS.topK),
  threads: z.coerce.number().int().min(0).max(10).default(DEFAULT_SETTINGS.threads),
  repliesPerThread: z.coerce.number().int().min(1).max(6).default(DEFAULT_SETTINGS.repliesPerThread),
});
const parseSettings = (raw: unknown) => SettingsIn.parse(raw ? JSON.parse(String(raw)) : {});

const ext = (name: string, fallback: string) => (path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, '') || fallback);

const wrap =
  (fn: (req: express.Request, res: express.Response) => Promise<unknown> | unknown) =>
  async (req: express.Request, res: express.Response) => {
    try {
      const v = await fn(req, res);
      if (!res.headersSent) res.json(v);
    } catch (e) {
      const msg = e instanceof z.ZodError ? e.issues.map((i) => i.message).join('; ') : (e as Error).message;
      res.status(400).json({ error: msg });
    }
  };

app.get('/api/projects', wrap(() => listProjects().map((p) => ({ id: p.id, title: p.video_metadata.title, createdAt: p.createdAt, thumbnail: p.thumbnail, runs: p.runs.length }))));

app.get('/api/projects/:id', wrap((req) => {
  const p = getProject(String(req.params.id));
  if (!p) throw new Error('Project not found');
  return p;
}));

// Create a project: video_1 + video_metadata_1 + thumbnail_1, then start process 1.
app.post(
  '/api/projects',
  upload.fields([{ name: 'video', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]),
  wrap(async (req) => {
    const files = req.files as Record<string, Express.Multer.File[]>;
    const video = files?.video?.[0];
    if (!video) throw new Error('A video file is required');
    if (!video.mimetype.startsWith('video/')) throw new Error('The uploaded file is not a video');
    const metadata = parseMetadata(req.body.metadata);
    const id = randomUUID().slice(0, 8);
    const dir = projectDir(id);
    fs.mkdirSync(dir, { recursive: true });
    const videoName = `video${ext(video.originalname, '.mp4')}`;
    fs.renameSync(video.path, path.join(dir, videoName));
    let thumbnail: string | null = null;
    const thumb = files.thumbnail?.[0];
    if (thumb) {
      if (!thumb.mimetype.startsWith('image/')) throw new Error('The thumbnail must be an image');
      thumbnail = `thumbnail_${Date.now()}${ext(thumb.originalname, '.jpg')}`;
      fs.renameSync(thumb.path, path.join(dir, thumbnail));
    }
    const project: Project = { id, createdAt: new Date().toISOString(), video: videoName, videoMime: video.mimetype, video_metadata: metadata, thumbnail, runs: [] };
    saveProject(project);
    const settings = parseSettings(req.body.settings);
    startRun(project, settings);
    return project;
  }),
);

// Edit metadata / thumbnail and run process 1 again (earlier runs are kept).
app.post(
  '/api/projects/:id/runs',
  upload.single('thumbnail'),
  wrap(async (req) => {
    const project = getProject(String(req.params.id));
    if (!project) throw new Error('Project not found');
    if (project.runs.some((r) => r.status === 'running')) throw new Error('A simulation is already running');
    if (req.body.metadata) project.video_metadata = { ...parseMetadata(req.body.metadata), duration: project.video_metadata.duration };
    if (req.file) {
      if (!req.file.mimetype.startsWith('image/')) throw new Error('The thumbnail must be an image');
      const name = `thumbnail_${Date.now()}${ext(req.file.originalname, '.jpg')}`;
      fs.renameSync(req.file.path, path.join(projectDir(project.id), name));
      project.thumbnail = name;
    }
    const settings = parseSettings(req.body.settings);
    return startRun(project, settings);
  }),
);

// Process 2: human select + human specify → model_5 generate → tool_3 compose
app.post('/api/projects/:id/runs/:runId/replies', wrap(async (req) => {
  const body = z.object({ commentId: z.string().min(1), text: z.string().trim().min(1, 'Write a reply first').max(2000) }).parse(req.body);
  return replyToComment(String(req.params.id), String(req.params.runId), body.commentId, body.text);
}));

// Process 3: human specify custom persona → model_5 generate → tool_3 compose
app.post('/api/projects/:id/runs/:runId/custom-comments', wrap(async (req) => {
  const body = z.object({ persona: z.string().trim().min(10, 'Describe the viewer in at least a few words').max(2000) }).parse(req.body);
  return customPersonaComment(String(req.params.id), String(req.params.runId), body.persona);
}));

// Persona library (personas_1)
app.get('/api/personas', wrap(() => loadPersonas()));
app.put('/api/personas', wrap((req) => {
  const list = z.array(z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(40), description: z.string().trim().min(10).max(1000) })).min(1).parse(req.body);
  savePersonas(list);
  return list;
}));
app.post('/api/personas/reset', wrap(() => {
  savePersonas(defaultPersonas());
  return loadPersonas();
}));

// Media files (video, frames, thumbnails)
app.get('/media/:id/*rest', (req, res) => {
  try {
    const dir = projectDir(String(req.params.id));
    const rest = (req.params as unknown as { rest: string[] }).rest;
    const file = path.resolve(dir, ...rest);
    if (!file.startsWith(dir + path.sep) || file.endsWith('.json')) return res.sendStatus(403);
    res.sendFile(file);
  } catch {
    res.sendStatus(404);
  }
});

const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('/*splat', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT || 3001);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
