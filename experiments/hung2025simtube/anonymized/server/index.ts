import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { STAGES, type Frame, type Metadata, type Project } from '../shared/types.ts';
import { DATA_DIR, listProjects, loadProject, projectDir, saveProject } from './store.ts';
import { parseComments } from './tools.ts';
import { runProcess1 } from './pipeline.ts';
import { answerFollowUp, answerQuestion } from './interact.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use('/data', express.static(DATA_DIR));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024 * 1024 } });

const busy = new Set<string>();

app.get('/api/projects', (_req, res) => res.json(listProjects()));

app.get('/api/projects/:id', (req, res) => {
  const p = loadProject(req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  res.json(p);
});

/**
 * Create a project from the input state r1 + r2 + r3 + r4.
 * The browser has already performed tool_1 decompose (r1 → r5 + r6) and uploads the results with it.
 */
app.post(
  '/api/projects',
  upload.fields([
    { name: 'video', maxCount: 1 },
    { name: 'thumbnail', maxCount: 1 },
    { name: 'frames' },
    { name: 'audio', maxCount: 1 },
    { name: 'subtitles', maxCount: 1 },
  ]),
  (req, res) => {
    try {
      const files = req.files as Record<string, Express.Multer.File[]>;
      const video = files.video?.[0];
      const frames = files.frames ?? [];
      if (!video) throw new Error('video is required');
      if (frames.length === 0) throw new Error('no keyframes were extracted from the video');
      const metadata: Metadata = { title: '', channel: '', url: '', description: '', publishedAt: '', ...JSON.parse(req.body.metadata || '{}') };
      if (!metadata.title?.trim()) throw new Error('title is required');
      const comments = parseComments(req.body.comments || '');
      const frameTimes: number[] = JSON.parse(req.body.frameTimes || '[]');
      const duration = Number(req.body.duration) || 0;

      const id = crypto.randomUUID().slice(0, 8);
      const dir = projectDir(id);
      fs.mkdirSync(path.join(dir, 'frames'), { recursive: true });
      const ext = path.extname(video.originalname) || '.mp4';
      fs.writeFileSync(path.join(dir, `video${ext}`), video.buffer);
      const frameList: Frame[] = frames.map((f, i) => {
        const name = `frames/${String(i).padStart(3, '0')}.jpg`;
        fs.writeFileSync(path.join(dir, name), f.buffer);
        return { index: i, time: frameTimes[i] ?? 0, file: `/data/${id}/${name}` };
      });
      let thumbnail = frameList[0].file;
      if (files.thumbnail?.[0]) {
        fs.writeFileSync(path.join(dir, 'thumbnail.jpg'), files.thumbnail[0].buffer);
        thumbnail = `/data/${id}/thumbnail.jpg`;
      }
      let audioFile: string | null = null;
      if (files.audio?.[0]) {
        fs.writeFileSync(path.join(dir, 'audio.f32'), files.audio[0].buffer);
        audioFile = `/data/${id}/audio.f32`;
      }
      if (files.subtitles?.[0]) fs.writeFileSync(path.join(dir, 'subtitles.txt'), files.subtitles[0].buffer);

      const p: Project = {
        id,
        createdAt: new Date().toISOString(),
        videoFile: `/data/${id}/video${ext}`,
        duration,
        metadata,
        thumbnail,
        comments,
        frames: frameList,
        audioFile,
        stages: STAGES.map((s) => ({
          ...s,
          status: s.key === 'decompose' ? 'done' : 'pending',
          detail: s.key === 'decompose' ? `${frameList.length} keyframes, ${audioFile ? 'audio track' : 'no audio'} (in browser)` : undefined,
        })),
        status: 'created',
      };
      saveProject(p);
      startProcess1(p);
      res.json({ id });
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
    }
  },
);

function startProcess1(p: Project) {
  if (busy.has(p.id)) return;
  busy.add(p.id);
  runProcess1(p).finally(() => busy.delete(p.id));
}

/** Re-run process 1 on the same inputs (the design lets process 1 restart from r2, r3). */
app.post('/api/projects/:id/analyze', (req, res) => {
  const p = loadProject(req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  if (busy.has(p.id)) return res.status(409).json({ error: 'analysis already running' });
  startProcess1(p);
  res.json({ ok: true });
});

async function withGraph(id: string, res: express.Response, fn: (p: Project) => Promise<unknown>) {
  const p = loadProject(id);
  if (!p) return res.status(404).json({ error: 'not found' });
  if (!p.graph) return res.status(409).json({ error: 'the question map is not ready yet' });
  if (busy.has(p.id)) return res.status(409).json({ error: 'busy — wait for the current step to finish' });
  busy.add(p.id);
  try {
    await fn(p);
    saveProject(p);
    res.json(p);
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  } finally {
    busy.delete(p.id);
  }
}

// Process 2: follow-up on a selected node.
app.post('/api/projects/:id/followup', (req, res) => {
  const { nodeId, text } = req.body ?? {};
  if (typeof nodeId !== 'string' || typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'nodeId and text are required' });
  withGraph(req.params.id, res, (p) => answerFollowUp(p, nodeId, text.trim()));
});

// Process 3: a new question about the whole video.
app.post('/api/projects/:id/ask', (req, res) => {
  const { text } = req.body ?? {};
  if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'text is required' });
  withGraph(req.params.id, res, (p) => answerQuestion(p, text.trim()));
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT || 3001);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
