import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, RECIPES_DIR, createSession, getMemory, getStatus, listRecipes, newId, recipeDir, saveStatus, updateStatus } from './store';
import { pcmFromBuffer, transcribeUtterance, warmAsr } from './asr';
import { extractTranscript, finishIngest } from './processes/ingest';
import { runMonitorCycle } from './processes/monitor';
import { ask, followup, matchClip, memoryQuery } from './processes/converse';
import type { Keyframe } from '../shared/types';

const app = express();
const upload = multer({ dest: path.join(DATA_DIR, 'tmp'), limits: { fileSize: 2 * 1024 ** 3 } });
const rawPcm = express.raw({ type: 'application/octet-stream', limit: '400mb' });
app.use(express.json({ limit: '2mb' }));

const wrap =
  (fn: (req: express.Request, res: express.Response) => Promise<unknown>) =>
  (req: express.Request, res: express.Response) =>
    fn(req, res).catch((e: Error) => {
      console.error(e);
      res.status(500).json({ error: e.message });
    });

app.use('/media/recipes', express.static(RECIPES_DIR));

// ---------------- process 1: ingest a video_recipe
app.get('/api/recipes', (_req, res) => res.json(listRecipes()));

app.post('/api/recipes', upload.single('video'), wrap(async (req, res) => {
  if (!req.file) throw new Error('no video uploaded');
  const id = newId();
  const dir = recipeDir(id);
  fs.mkdirSync(path.join(dir, 'keyframes'), { recursive: true });
  const ext = path.extname(req.file.originalname) || '.mp4';
  fs.renameSync(req.file.path, path.join(dir, `video${ext}`));
  const title = (req.body.title as string)?.trim() || path.basename(req.file.originalname, ext);
  saveStatus({ recipeId: id, title, videoUrl: `/media/recipes/${id}/video${ext}`, stage: 'uploaded', message: 'Video uploaded' });
  res.json(getStatus(id));
}));

app.get('/api/recipes/:id', wrap(async (req, res) => {
  const s = getStatus(req.params.id as string);
  if (!s) return res.status(404).json({ error: 'not found' });
  res.json(s);
}));

// tool_1 extract: recipe_audio (16 kHz PCM decoded in the browser) → transcript
app.post('/api/recipes/:id/audio', rawPcm, wrap(async (req, res) => {
  const id = req.params.id as string;
  if (!getStatus(id)) throw new Error('unknown recipe');
  const pcm = pcmFromBuffer(req.body as Buffer);
  res.json({ ok: true, seconds: pcm.length / 16000 });
  extractTranscript(id, pcm)
    .then(() => finishIngest(id))
    .catch((e) => updateStatus(id, { stage: 'error', error: `transcription failed: ${e.message}` }));
}));

// tool_2 extract: keyframes* (chosen in the browser) stored on the server
app.post('/api/recipes/:id/keyframes', upload.array('frames', 64), wrap(async (req, res) => {
  const id = req.params.id as string;
  const s = getStatus(id);
  if (!s) throw new Error('unknown recipe');
  const times = JSON.parse(req.body.times as string) as number[];
  const files = req.files as Express.Multer.File[];
  const keyframes: Keyframe[] = files.map((f, i) => {
    fs.renameSync(f.path, path.join(recipeDir(id), 'keyframes', `${i}.jpg`));
    return { index: i, time: times[i], url: `/media/recipes/${id}/keyframes/${i}.jpg` };
  });
  updateStatus(id, { keyframes, ...(s.transcript ? {} : { message: 'Keyframes ready; transcribing…' }) });
  res.json({ ok: true, count: keyframes.length });
  finishIngest(id);
}));

// ---------------- sessions (session_memory)
app.post('/api/sessions', wrap(async (req, res) => res.json(createSession(req.body.recipeId))));
app.get('/api/sessions/:sid', wrap(async (req, res) => res.json(getMemory(req.params.sid as string))));

// ---------------- process 2: one monitoring cycle on a camera frame
app.post('/api/sessions/:sid/observe', upload.single('frame'), wrap(async (req, res) => {
  if (!req.file) throw new Error('no frame');
  const sid = req.params.sid as string;
  const dir = path.join(DATA_DIR, 'frames', sid);
  fs.mkdirSync(dir, { recursive: true });
  const framePath = path.join(dir, `${Date.now()}.jpg`);
  fs.renameSync(req.file.path, framePath);
  res.json(await runMonitorCycle(sid, framePath));
}));

// ---------------- tool_3 translate: spoken instruction (16 kHz PCM) → text
app.post('/api/transcribe', rawPcm, wrap(async (req, res) => {
  res.json({ text: await transcribeUtterance(pcmFromBuffer(req.body as Buffer)) });
}));

// ---------------- processes 3–6
app.post('/api/sessions/:sid/ask', wrap(async (req, res) => res.json(await ask(req.params.sid as string, String(req.body.query ?? '').trim()))));
app.post('/api/sessions/:sid/followup', wrap(async (req, res) =>
  res.json(await followup(req.params.sid as string, String(req.body.followup_text ?? '').trim(), String(req.body.answer ?? '')))));
app.post('/api/sessions/:sid/memory', wrap(async (req, res) =>
  res.json(await memoryQuery(req.params.sid as string, String(req.body.memory_query ?? '').trim()))));
app.post('/api/recipes/:id/clip', wrap(async (req, res) =>
  res.json(await matchClip(req.params.id as string, String(req.body.clip_query ?? '').trim()))));

// ---------------- static frontend in production
const dist = path.resolve('web/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|media).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => {
  console.log(`System X server on http://localhost:${port}`);
  warmAsr();
});
