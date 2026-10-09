import express from 'express';
import multer from 'multer';
import sharp from 'sharp';
import path from 'node:path';
import * as store from './store.js';
import { FILES_DIR, save, id, filePath } from './store.js';
import { tool4Compose } from './tools.js';
import { process1, process4, process5, process6, model2ExpandKeywords, cleanKeyword } from './pipeline.js';

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.resolve('public')));
app.use('/files', express.static(FILES_DIR));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const S = () => store.state;

// ---------- background jobs (generative steps can take a while) ----------
const jobs = new Map();
function startJob(kind, fn) {
  const job = { id: id('job'), kind, status: 'running', stage: 'starting', error: null };
  jobs.set(job.id, job);
  fn((stage) => { job.stage = stage; })
    .then((result) => { job.status = 'done'; job.result = result?.id || null; })
    .catch((e) => { job.status = 'error'; job.error = e.message; console.error(e); })
    .finally(save);
  return job;
}
app.get('/api/jobs/:id', (req, res) => {
  const j = jobs.get(req.params.id);
  j ? res.json(j) : res.status(404).json({ error: 'no such job' });
});
app.get('/api/state', (_req, res) => res.json(S()));
app.post('/api/reset', (_req, res) => res.json(store.reset()));

// ---------- Process 1 ----------
app.post('/api/references', upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'image required' });
  const file = `${id('ref')}.png`;
  try {
    await sharp(req.file.buffer).rotate().resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).png().toFile(filePath(file));
  } catch {
    return res.status(400).json({ error: 'not a readable image' });
  }
  const ref = { id: id('ref'), file, name: req.file.originalname, status: 'processing', patches: [], captions: [], keywords: [], segments: [], arrangement: null };
  S().references.push(ref);
  save();
  const job = startJob('process1', (step) => process1(ref, step).catch((e) => { ref.status = 'error'; ref.error = e.message; throw e; }));
  res.json({ job: job.id, ref: ref.id });
});
app.delete('/api/references/:id', (req, res) => {
  S().references = S().references.filter((r) => r.id !== req.params.id);
  save();
  res.json(S());
});

// human select / human specify -> tool_4 compose (processes 1, 2, 3)
app.post('/api/board/compose', (req, res) => {
  const { keywords = [], source = 'reference', refId = null } = req.body;
  const state = S();
  const extras = {};
  let added = 0;
  for (const raw of keywords) {
    const text = cleanKeyword(raw);
    if (!text) continue;
    if (!state.selectedKeywords.some((k) => k.text === text)) {
      state.selectedKeywords.push({ text, source, refId });
      added++;
    }
    const ref = state.references.find((r) => r.id === refId);
    const seg = ref?.segments.find((s) => s.label === text);
    if (seg?.crop) extras[text] = seg.crop;
  }
  if (!added) return res.status(400).json({ error: 'no new valid keywords (1-3 words, letters/digits)' });
  state.selectedKeywordsVersion++;
  state.moodBoard = tool4Compose(state.moodBoard, state.selectedKeywords, extras);
  if (source === 'recommended') state.recommendedKeywords = state.recommendedKeywords.filter((k) => !state.selectedKeywords.some((s) => s.text === k));
  save();
  res.json(state);
});

// human modify: move / remove cards
app.patch('/api/board/items/:id', (req, res) => {
  const it = S().moodBoard.items.find((i) => i.id === req.params.id);
  if (!it) return res.status(404).json({ error: 'no such card' });
  it.x = Math.max(0, Number(req.body.x) || 0);
  it.y = Math.max(0, Number(req.body.y) || 0);
  S().moodBoard.version++;
  save();
  res.json(S().moodBoard);
});
app.delete('/api/board/items/:id', (req, res) => {
  const state = S();
  const it = state.moodBoard.items.find((i) => i.id === req.params.id);
  if (!it) return res.status(404).json({ error: 'no such card' });
  state.moodBoard.items = state.moodBoard.items.filter((i) => i !== it);
  state.moodBoard.version++;
  state.selectedKeywords = state.selectedKeywords.filter((k) => k.text !== it.keyword);
  state.selectedKeywordsVersion++;
  save();
  res.json(state);
});

// ---------- Process 2: model_2 expand ----------
app.post('/api/recommend', async (_req, res) => {
  const state = S();
  if (!state.selectedKeywords.length) return res.status(400).json({ error: 'add keywords to the board first' });
  try {
    state.recommendedKeywords = await model2ExpandKeywords(state.selectedKeywords, state.moodBoard.items);
    save();
    res.json(state);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

// ---------- Processes 4 & 5 ----------
app.post('/api/merge', (req, res) => {
  const state = S();
  const merge = (req.body.keywords || []).map(cleanKeyword).filter((k) => k && state.selectedKeywords.some((s) => s.text === k));
  if (merge.length < 2) return res.status(400).json({ error: 'select at least two keywords on the board to merge' });
  const { arrangementRefId } = req.body;
  const job = arrangementRefId
    ? startJob('process4', (step) => process4(merge, arrangementRefId, step))
    : startJob('process5', (step) => process5(merge, step));
  res.json({ job: job.id });
});

// ---------- Process 6 ----------
app.post('/api/more', (req, res) => {
  const { genId, ideaId } = req.body;
  const job = startJob('process6', (step) => process6(genId, ideaId, step));
  res.json({ job: job.id });
});

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => console.log(`System X running on http://localhost:${PORT}`));
