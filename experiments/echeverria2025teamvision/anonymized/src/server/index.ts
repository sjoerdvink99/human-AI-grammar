import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { emptyState, type SessionState } from '../shared/types.ts';
import { parsePositionsCsv } from '../shared/csv.ts';
import { extractAudioFeatures, parseWav } from './tool1.ts';
import { classifyUtterances, transcribe } from './models.ts';

const ROOT = process.cwd();
const DIR = path.join(ROOT, 'data', 'session');
const AUDIO = path.join(DIR, 'audio');
const STATE = path.join(DIR, 'state.json');
const SAMPLE = path.join(ROOT, 'data', 'sample');
fs.mkdirSync(AUDIO, { recursive: true });

const load = (): SessionState => (fs.existsSync(STATE) ? { ...emptyState(), ...JSON.parse(fs.readFileSync(STATE, 'utf8')) } : emptyState());
const save = (s: SessionState) => fs.writeFileSync(STATE, JSON.stringify(s));

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use('/files', express.static(DIR));
const upload = multer({ dest: path.join(DIR, 'tmp') });

const wrap =
  (fn: (req: express.Request, res: express.Response) => Promise<void> | void) =>
  async (req: express.Request, res: express.Response) => {
    try {
      await fn(req, res);
    } catch (e) {
      console.error(e);
      res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
    }
  };

const stem = (f: string) => path.basename(f, path.extname(f));
const safe = (f: string) => path.basename(f).replace(/[^\w.\-]/g, '_');

app.get('/api/state', (_req, res) => res.json(load()));

// P1 / P2 — human assign / specify: persist r1, r2, r3
app.put(
  '/api/annotations',
  wrap((req, res) => {
    const s = load();
    const { categories, labels, episodes } = req.body as Pick<SessionState, 'categories' | 'labels' | 'episodes'>;
    if (categories) s.categories = categories;
    if (labels) s.labels = labels;
    if (episodes) s.episodes = episodes;
    save(s);
    res.json(s);
  }),
);

/** P3 — (r4)* -> [tool_1 extract] -> (r5). Runs whenever audio arrives. */
function runTool1(s: SessionState) {
  s.audioFeatures = s.audio.flatMap((t) => extractAudioFeatures(t.participant, parseWav(fs.readFileSync(path.join(AUDIO, t.file)))));
}

function addAudioFiles(s: SessionState, files: { name: string; tmpPath?: string; srcPath?: string }[]) {
  for (const f of files) {
    const name = safe(f.name);
    const dest = path.join(AUDIO, name);
    if (f.tmpPath) fs.renameSync(f.tmpPath, dest);
    else if (f.srcPath) fs.copyFileSync(f.srcPath, dest);
  }
  for (const f of files) {
    const name = safe(f.name);
    const ext = path.extname(name).toLowerCase();
    const participant = stem(name);
    if (ext === '.wav') {
      const pcm = parseWav(fs.readFileSync(path.join(AUDIO, name)));
      const existing = s.audio.find((a) => a.participant === participant);
      const track = { participant, file: name, duration: pcm.samples.length / pcm.sampleRate, sampleRate: pcm.sampleRate };
      if (existing) Object.assign(existing, track);
      else s.audio.push(track);
    }
  }
  for (const f of files) {
    const name = safe(f.name);
    if (['.json', '.srt', '.vtt'].includes(path.extname(name).toLowerCase())) {
      const t = s.audio.find((a) => a.participant === stem(name));
      if (t) t.transcriptFile = name;
    }
  }
}

app.post(
  '/api/audio',
  upload.array('files'),
  wrap((req, res) => {
    const s = load();
    const files = (req.files as Express.Multer.File[]).map((f) => ({ name: f.originalname, tmpPath: f.path }));
    addAudioFiles(s, files);
    runTool1(s);
    save(s);
    res.json(s);
  }),
);

// r6 — position log
app.post(
  '/api/positions',
  upload.single('file'),
  wrap((req, res) => {
    const s = load();
    s.positions = parsePositionsCsv(fs.readFileSync(req.file!.path, 'utf8'));
    fs.unlinkSync(req.file!.path);
    save(s);
    res.json(s);
  }),
);

// r9 — floor plan + extent
app.post(
  '/api/floorplan',
  upload.single('file'),
  wrap((req, res) => {
    const s = load();
    const widthM = Number(req.body.widthM) || 10;
    const heightM = Number(req.body.heightM) || 8;
    if (req.file) {
      const name = 'floorplan' + path.extname(req.file.originalname).toLowerCase();
      fs.renameSync(req.file.path, path.join(DIR, name));
      s.floorPlan = { file: name, widthM, heightM };
    } else if (s.floorPlan) {
      s.floorPlan = { ...s.floorPlan, widthM, heightM };
    }
    save(s);
    res.json(s);
  }),
);

// r17 — session video
app.post(
  '/api/video',
  upload.single('file'),
  wrap((req, res) => {
    const s = load();
    const name = 'video' + path.extname(req.file!.originalname).toLowerCase();
    fs.renameSync(req.file!.path, path.join(DIR, name));
    s.video = name;
    save(s);
    res.json(s);
  }),
);

/** P7 — [model_1 translate] then [model_2 assign]. Triggered by the "Transcribe & classify" button. */
app.post(
  '/api/speech',
  wrap(async (_req, res) => {
    const s = load();
    if (!s.audio.length) throw new Error('Upload audio first');
    const results = await Promise.all(s.audio.map((t) => transcribe(t, AUDIO)));
    s.utterances = results.flatMap((r) => r.utterances).sort((a, b) => a.start - b.start);
    s.transcriptionProvider = [...new Set(results.map((r) => r.provider))].join(', ');
    s.utteranceLabels = await classifyUtterances(s.utterances);
    save(s);
    res.json(s);
  }),
);

app.post(
  '/api/sample',
  wrap((_req, res) => {
    if (!fs.existsSync(SAMPLE)) throw new Error('No sample data. Run `npm run sample` first.');
    const s = emptyState();
    const audioFiles = fs.readdirSync(path.join(SAMPLE, 'audio')).map((f) => ({ name: f, srcPath: path.join(SAMPLE, 'audio', f) }));
    addAudioFiles(s, audioFiles);
    runTool1(s);
    s.positions = parsePositionsCsv(fs.readFileSync(path.join(SAMPLE, 'positions.csv'), 'utf8'));
    fs.copyFileSync(path.join(SAMPLE, 'floorplan.svg'), path.join(DIR, 'floorplan.svg'));
    s.floorPlan = { file: 'floorplan.svg', widthM: 12, heightM: 8 };
    save(s);
    res.json(s);
  }),
);

app.post(
  '/api/reset',
  wrap((_req, res) => {
    fs.rmSync(DIR, { recursive: true, force: true });
    fs.mkdirSync(AUDIO, { recursive: true });
    const s = emptyState();
    save(s);
    res.json(s);
  }),
);

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(ROOT, 'dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT || 3001);
const server = app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
server.requestTimeout = 15 * 60_000;
server.headersTimeout = 15 * 60_000 + 1000;
