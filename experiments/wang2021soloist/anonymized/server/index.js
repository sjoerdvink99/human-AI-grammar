// HTTP server + process 1 pipeline orchestration.
import express from 'express';
import multer from 'multer';
import fs from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { extractAudio, extractSegments, readPcm, probeDuration } from './tools1.js';
import { decompose, extractPitch } from './model.js';
import { contourToNotes } from '../shared/analysis.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
mkdirSync(DATA, { recursive: true });

const projDir = (id) => path.join(DATA, id);
const projFile = (id) => path.join(projDir(id), 'project.json');
async function load(id) { return JSON.parse(await fs.readFile(projFile(id), 'utf8')); }
async function save(p) { await fs.writeFile(projFile(p.id), JSON.stringify(p)); }
const validId = (id) => /^[a-f0-9]{12}$/.test(id);

const STEPS = [
  ['extractAudio', 'tool_1 extract — audio track (r1 → r2)'],
  ['decompose', 'model_1 decompose — vocals + accompaniment (r2 → r3, r4)'],
  ['extractSegments', 'tool_1 extract — phrase segments (→ r5*)'],
  ['extractPitch', 'model_2 extract — pitch contours (→ r6*)'],
  ['translateNotes', 'tool_1 translate — notes (r6* → r7*)'],
];

/** Process 1: r1 → r2 → r3+r4 → r5* → r6* → r7*. tool_2 compose (r8) happens in the browser. */
async function runPipeline(id) {
  const p = await load(id);
  const dir = projDir(id);
  const step = async (key, fn) => {
    const s = p.steps.find((x) => x.key === key);
    s.state = 'running'; await save(p);
    const t = Date.now();
    try {
      const info = await fn();
      s.state = 'done'; s.ms = Date.now() - t; if (info) s.info = info;
      await save(p);
    } catch (e) {
      s.state = 'error'; s.info = String(e.message || e); p.status = 'error';
      await save(p); throw e;
    }
  };
  try {
    await step('extractAudio', async () => {
      await extractAudio(path.join(dir, p.files.source), path.join(dir, 'mixture.wav'));
      p.files.mixture = 'mixture.wav';
      p.duration = await probeDuration(path.join(dir, 'mixture.wav'));
    });
    await step('decompose', async () => {
      const r = await decompose(path.join(dir, 'mixture.wav'), path.join(dir, 'vocals.wav'), path.join(dir, 'accompaniment.wav'));
      p.files.vocals = 'vocals.wav'; p.files.accompaniment = 'accompaniment.wav';
      p.separation = r;
      return `${r.provider}${r.degraded ? ' (fallback: ' + r.degraded + ')' : ''} — ${r.plan.rationale}`;
    });
    await step('extractSegments', async () => {
      const pcm = await readPcm(path.join(dir, 'vocals.wav'), { sampleRate: 16000 });
      p.segments = extractSegments(pcm, 16000);
      return `${p.segments.length} segments`;
    });
    await step('extractPitch', async () => {
      const r = await extractPitch(path.join(dir, 'vocals.wav'), p.segments);
      p.contours = r.contours;
      return `${r.provider}${r.degraded ? ' (fallback: ' + r.degraded + ')' : ''}`;
    });
    await step('translateNotes', async () => {
      p.notes = contourToNotes(p.contours);
      return `${p.notes.length} notes`;
    });
    p.status = 'ready';
    await save(p);
  } catch (e) {
    console.error('pipeline failed', e);
  }
}

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/shared', express.static(path.join(ROOT, 'shared')));

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      req.projectId = crypto.randomBytes(6).toString('hex');
      const d = projDir(req.projectId); mkdirSync(d, { recursive: true }); cb(null, d);
    },
    filename: (req, file, cb) => cb(null, 'source' + (path.extname(file.originalname).toLowerCase() || '.mp4')),
  }),
  limits: { fileSize: 1024 * 1024 * 1024 },
});

app.get('/api/projects', async (req, res) => {
  const ids = (await fs.readdir(DATA)).filter((d) => existsSync(projFile(d)));
  const list = await Promise.all(ids.map(async (id) => { const p = await load(id); return { id, name: p.name, status: p.status, created: p.created }; }));
  res.json(list.sort((a, b) => b.created - a.created));
});

app.post('/api/projects', upload.single('video'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'no video uploaded' });
  const p = {
    id: req.projectId, name: req.file.originalname, created: Date.now(), status: 'processing',
    files: { source: req.file.filename },
    steps: STEPS.map(([key, label]) => ({ key, label, state: 'pending' })),
    segments: [], contours: [], notes: [],
  };
  await save(p);
  runPipeline(p.id);
  res.json({ id: p.id });
});

app.get('/api/projects/:id', async (req, res) => {
  if (!validId(req.params.id) || !existsSync(projFile(req.params.id))) return res.status(404).json({ error: 'not found' });
  res.json(await load(req.params.id));
});

// Process 2 — human modify: persist edited segments (r5_2).
app.put('/api/projects/:id/segments', async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).end();
  const p = await load(req.params.id);
  const segs = req.body.segments;
  if (!Array.isArray(segs)) return res.status(400).json({ error: 'segments must be an array' });
  p.segments = segs
    .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end - s.start >= 0.1)
    .map((s) => ({ id: String(s.id), start: +Math.max(0, s.start).toFixed(2), end: +Math.min(p.duration ?? Infinity, s.end).toFixed(2) }))
    .sort((a, b) => a.start - b.start);
  p.segmentsVersion = (p.segmentsVersion || 1) + 1;
  await save(p);
  res.json({ segments: p.segments, version: p.segmentsVersion });
});

// Process 4 — model_2 extract on a processed take (r16 → r17).
app.post('/api/projects/:id/takes', express.raw({ type: 'audio/wav', limit: '50mb' }), async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).end();
  const dir = path.join(projDir(req.params.id), 'takes');
  mkdirSync(dir, { recursive: true });
  const takeId = Date.now().toString(36);
  const f = path.join(dir, `${takeId}.wav`);
  await fs.writeFile(f, req.body);
  try {
    const dur = await probeDuration(f);
    const r = await extractPitch(f, [{ id: 'take', start: 0, end: dur }]);
    res.json({ takeId, contour: r.contours[0], provider: r.provider, degraded: r.degraded });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.use('/files/:id', (req, res, next) => {
  if (!validId(req.params.id)) return res.status(404).end();
  express.static(projDir(req.params.id))(req, res, next);
});

const PORT = Number(process.env.PORT || 5173);
app.listen(PORT, () => console.log(`System X running on http://localhost:${PORT}  (model provider: ${process.env.MODEL_PROVIDER || 'claude'})`));
