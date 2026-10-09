import express from 'express';
import multer from 'multer';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Project, VideoMetadata } from '../shared/types.ts';
import { DATA_DIR, listProjects, loadProject, projectDir, saveProject, updateProject } from './store.ts';
import { initialSteps, PERSONAS, runSimulation } from './pipeline.ts';
import { extractFirstFrame, probeDuration } from './tools/video.ts';
import { generatePersonaComment, generatePersonaReply } from './models/prompts.ts';
import { addTopLevelComment, appendExchange, findComment, personaNode } from './tools/threads.ts';

const app = express();
app.use(express.json({ limit: '1mb' }));
const upload = multer({ dest: path.resolve('data/uploads'), limits: { fileSize: 2 * 1024 ** 3 } });

const parseTags = (s: unknown) => String(s ?? '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 30);
const str = (s: unknown, max: number) => String(s ?? '').trim().slice(0, max);

app.get('/api/personas', (_req, res) => res.json(PERSONAS));
app.get('/api/projects', async (_req, res) => res.json(await listProjects()));
app.get('/api/projects/:id', async (req, res) => {
  const p = await loadProject(String(req.params.id));
  return p ? res.json(p) : res.status(404).json({ error: 'not found' });
});
app.use('/api/files', express.static(DATA_DIR, { fallthrough: false }));

async function storeThumbnail(file: Express.Multer.File | undefined, dir: string, videoPath: string) {
  const out = path.join(dir, 'thumbnail.jpg');
  if (file) {
    const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
    const name = `thumbnail${ext}`;
    await fs.rename(file.path, path.join(dir, name));
    return name;
  }
  await extractFirstFrame(videoPath, out);
  return 'thumbnail.jpg';
}

// Start of process 1: video + video_metadata + thumbnail (+ the predefined personas pool)
app.post('/api/projects', upload.fields([{ name: 'video', maxCount: 1 }, { name: 'thumbnail', maxCount: 1 }]), async (req, res) => {
  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  const video = files?.video?.[0];
  const thumb = files?.thumbnail?.[0];
  try {
    if (!video) return res.status(400).json({ error: 'A video file is required.' });
    const title = str(req.body.title, 200);
    if (!title) return res.status(400).json({ error: 'A title is required.' });
    if (thumb && !thumb.mimetype.startsWith('image/')) return res.status(400).json({ error: 'Thumbnail must be an image.' });

    const id = randomUUID();
    const dir = projectDir(id);
    await fs.mkdir(dir, { recursive: true });
    const videoFile = `video${path.extname(video.originalname).toLowerCase() || '.mp4'}`;
    await fs.rename(video.path, path.join(dir, videoFile));
    let durationSec: number;
    try {
      durationSec = await probeDuration(path.join(dir, videoFile));
    } catch (e) {
      await fs.rm(dir, { recursive: true, force: true });
      return res.status(400).json({ error: (e as Error).message });
    }
    const thumbnailFile = await storeThumbnail(thumb, dir, path.join(dir, videoFile));
    const video_metadata: VideoMetadata = {
      title,
      description: str(req.body.description, 5000),
      tags: parseTags(req.body.tags),
      category: str(req.body.category, 60),
      channelName: str(req.body.channelName, 60) || 'You',
      durationSec,
    };
    const project: Project = {
      id, createdAt: new Date().toISOString(), videoFile, thumbnailFile, video_metadata,
      status: 'processing', steps: initialSteps(), commentsVersion: 0, customPersonas: [], simulationRound: 0,
    };
    await saveProject(project);
    void runSimulation(id, { reuseMedia: false });
    res.json(project);
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  } finally {
    for (const f of [video, thumb]) if (f) await fs.rm(f.path, { force: true }).catch(() => {});
  }
});

// Process 1 again from process 2's state (video_metadata, thumbnail possibly edited): re-simulate comments
app.post('/api/projects/:id/resimulate', upload.single('thumbnail'), async (req, res) => {
  const p = await loadProject(String(req.params.id));
  if (!p) return res.status(404).json({ error: 'not found' });
  if (p.status === 'processing') return res.status(409).json({ error: 'A simulation is already running.' });
  const dir = projectDir(p.id);
  const thumbnailFile = req.file ? await storeThumbnail(req.file, dir, path.join(dir, p.videoFile)) : p.thumbnailFile;
  const updated = await updateProject(p.id, (q) => {
    const m = q.video_metadata;
    if (req.body.title !== undefined && str(req.body.title, 200)) m.title = str(req.body.title, 200);
    if (req.body.description !== undefined) m.description = str(req.body.description, 5000);
    if (req.body.tags !== undefined) m.tags = parseTags(req.body.tags);
    if (req.body.category !== undefined) m.category = str(req.body.category, 60);
    q.thumbnailFile = thumbnailFile;
    q.status = 'processing';
    q.steps = initialSteps();
  });
  void runSimulation(p.id, { reuseMedia: true });
  res.json(updated);
});

// Process 2 — Thread Expansion: selected_comment + user_reply -> generated_reply -> comments
app.post('/api/projects/:id/reply', async (req, res) => {
  const p = await loadProject(String(req.params.id));
  if (!p?.comments || !p.summary) return res.status(404).json({ error: 'comments not ready' });
  const commentId = String(req.body.commentId ?? '');
  const userReply = str(req.body.text, 2000);
  if (!userReply) return res.status(400).json({ error: 'Reply text is required.' });
  const found = findComment(p.comments, commentId);
  if (!found) return res.status(404).json({ error: 'comment not found' });
  if (found.comment.isCreator) return res.status(400).json({ error: 'Select a viewer comment to reply to.' });
  try {
    const dir = projectDir(p.id);
    const text = await generatePersonaReply(found.root, found.comment, userReply, p.video_metadata.channelName, p.summary, p.video_metadata, path.join(dir, p.thumbnailFile), dir);
    const generated = personaNode(text, { id: found.comment.personaId ?? 'custom', name: found.comment.author, description: found.comment.persona ?? '' }, { isCustomPersona: found.comment.isCustomPersona });
    const updated = await updateProject(p.id, (q) => {
      q.comments = appendExchange(q.comments!, commentId, userReply, q.video_metadata.channelName, generated);
      q.commentsVersion += 1;
    });
    res.json(updated);
  } catch (e) {
    res.status(502).json({ error: `Model call failed: ${(e as Error).message}` });
  }
});

// Process 3 — Persona Crafting: custom_persona -> persona_comment -> comments_2
app.post('/api/projects/:id/persona-comment', async (req, res) => {
  const p = await loadProject(String(req.params.id));
  if (!p?.comments || !p.summary) return res.status(404).json({ error: 'comments not ready' });
  const description = str(req.body.persona, 1500);
  if (description.length < 10) return res.status(400).json({ error: 'Describe the persona in at least a few words.' });
  const name = str(req.body.name, 40) || `viewer_${(p.customPersonas.length + 1).toString().padStart(2, '0')}`;
  try {
    const dir = projectDir(p.id);
    const text = await generatePersonaComment(description, p.comments, p.summary, p.video_metadata, path.join(dir, p.thumbnailFile), dir);
    const persona = { id: `custom-${randomUUID().slice(0, 8)}`, name, description };
    const updated = await updateProject(p.id, (q) => {
      q.customPersonas.push(persona);
      q.comments = addTopLevelComment(q.comments!, personaNode(text, persona, { isCustomPersona: true }));
      q.commentsVersion += 1;
    });
    res.json(updated);
  } catch (e) {
    res.status(502).json({ error: `Model call failed: ${(e as Error).message}` });
  }
});

app.delete('/api/projects/:id', async (req, res) => {
  await fs.rm(projectDir(String(req.params.id)), { recursive: true, force: true });
  res.json({ ok: true });
});

// Production: serve built client
if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// Mark projects interrupted by a server restart as failed so the UI can offer a retry.
for (const p of await listProjects()) {
  if (p.status === 'processing') {
    await updateProject(p.id, (q) => { q.status = 'error'; q.error = 'Interrupted by a server restart — re-run the simulation.'; });
  }
}

const PORT = Number(process.env.PORT || 3001);
app.listen(PORT, () => console.log(`server on http://localhost:${PORT}`));
