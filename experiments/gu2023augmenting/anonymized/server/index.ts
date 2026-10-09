// Express backend: runs process 1 as a background job and serves crops for the [tool translate] steps.
import express from 'express';
import multer from 'multer';
import sharp from 'sharp';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { AnalysisResult, DEFAULT_CRITERIA, SessionStatus, SourceImage, StepInfo } from '../shared/types.ts';
import { composeTable, describeRegions, rankRegions, regionBBox, selectRegions } from '../shared/tools.ts';
import { cropRegion, decomposeImage, writeSampleImage } from './tools/image.ts';
import { evaluateTiles, extractFeatures, prioritizeTiles } from './models.ts';
import { PROVIDER } from './model.ts';

const ROOT = process.cwd();
const DATA = path.join(ROOT, 'data');
const PORT = Number(process.env.PORT ?? 3001);

interface Session extends SessionStatus {
  dir: string;
  imagePath: string;
  grid: number;
}
const sessions = new Map<string, Session>();

const STEPS: [string, string][] = [
  ['decompose', 'tool decompose — cut image into tiles'],
  ['extract', 'model_1 extract — tile features'],
  ['evaluate2', 'model_2 evaluate — interest per tile'],
  ['evaluate3', 'model_3 evaluate — calibrated priority'],
  ['compose', 'tool compose — tile table'],
  ['select', 'tool select — candidate regions (3 levels)'],
  ['rank', 'tool rank — rank regions'],
  ['translate', 'tool translate — region descriptions'],
];

async function step<T>(s: Session, key: string, fn: () => Promise<T> | T): Promise<T> {
  const info = s.steps.find((x) => x.key === key)!;
  info.status = 'running';
  const t0 = Date.now();
  try {
    const out = await fn();
    info.status = 'done';
    info.detail = `${((Date.now() - t0) / 1000).toFixed(1)}s`;
    return out;
  } catch (e) {
    info.status = 'error';
    info.detail = (e as Error).message;
    throw e;
  }
}

/** Process 1. */
async function runAnalysis(s: Session) {
  s.status = 'running';
  s.error = undefined;
  s.result = undefined;
  s.steps = STEPS.map(([key, label]): StepInfo => ({ key, label, status: 'pending' }));
  const urlBase = `/data/${s.id}`;
  try {
    const tiles = await step(s, 'decompose', () => decomposeImage(s.imagePath, s.dir, urlBase, s.grid));
    const features = await step(s, 'extract', () => extractFeatures(tiles, s.dir));
    const tileScores = await step(s, 'evaluate2', () => evaluateTiles(tiles, features, s.dir));
    const priorities = await step(s, 'evaluate3', () => prioritizeTiles(tiles, features, tileScores));
    const table = await step(s, 'compose', () => composeTable(tiles, features, tileScores, priorities));
    const regions = await step(s, 'select', () => selectRegions(table, s.grid, DEFAULT_CRITERIA, 1));
    const ranks = await step(s, 'rank', () => rankRegions(regions));
    const descriptions = await step(s, 'translate', () => describeRegions(table, s.grid));
    const result: AnalysisResult = { image: s.image!, grid: s.grid, tiles, features, tileScores, priorities, table, regions, ranks, descriptions };
    s.result = result;
    s.status = 'done';
  } catch (e) {
    s.status = 'error';
    s.error = (e as Error).message;
    console.error(e);
  }
}

async function createSession(srcPath: string, name: string, grid: number): Promise<Session> {
  const id = randomUUID().slice(0, 8);
  const dir = path.join(DATA, id);
  await fs.mkdir(dir, { recursive: true });
  const imagePath = path.join(dir, 'source.png');
  // normalise orientation/format; cap very large images to keep crops fast
  await sharp(srcPath).rotate().resize(6000, 6000, { fit: 'inside', withoutEnlargement: true }).png().toFile(imagePath);
  const meta = await sharp(imagePath).metadata();
  const image: SourceImage = { url: `/data/${id}/source.png`, width: meta.width!, height: meta.height!, name };
  const s: Session = { id, dir, imagePath, grid, image, steps: [], status: 'running', provider: PROVIDER };
  sessions.set(id, s);
  runAnalysis(s);
  return s;
}

const app = express();
const upload = multer({ dest: path.join(DATA, 'uploads'), limits: { fileSize: 60 * 1024 * 1024 } });

const publicView = (s: Session): SessionStatus => ({
  id: s.id, steps: s.steps, status: s.status, error: s.error, result: s.result, image: s.image, provider: s.provider,
});

const parseGrid = (v: unknown) => {
  const g = Number(v ?? 4);
  return [4, 5, 6].includes(g) ? g : 4;
};

app.post('/api/sessions', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'image required' });
    const s = await createSession(req.file.path, req.file.originalname, parseGrid(req.body.grid));
    res.json(publicView(s));
  } catch (e) {
    res.status(400).json({ error: `could not read image: ${(e as Error).message}` });
  }
});

app.post('/api/sessions/sample', express.json(), async (req, res) => {
  const file = path.join(DATA, 'sample.png');
  await fs.mkdir(DATA, { recursive: true });
  await writeSampleImage(file);
  const s = await createSession(file, 'sample.png', parseGrid(req.body?.grid));
  res.json(publicView(s));
});

app.get('/api/sessions/:id', (req, res) => {
  const s = sessions.get(req.params.id);
  if (!s) return res.status(404).json({ error: 'not found' });
  res.json(publicView(s));
});

// Regenerate: re-run process 1 (all generative steps) on the same image.
app.post('/api/sessions/:id/rerun', (req, res) => {
  const s = sessions.get(req.params.id);
  if (!s) return res.status(404).json({ error: 'not found' });
  if (s.status === 'running') return res.status(409).json({ error: 'already running' });
  runAnalysis(s);
  res.json(publicView(s));
});

// [tool translate]: crop a region (row/col/span in tiles) of r1 into a zoomed view.
app.get('/api/sessions/:id/crop', async (req, res) => {
  const s = sessions.get(req.params.id);
  if (!s?.image) return res.status(404).end();
  const row = Number(req.query.row), col = Number(req.query.col), span = Number(req.query.span);
  const max = Math.min(2400, Number(req.query.max ?? 1200));
  if (![row, col, span].every(Number.isInteger) || row < 0 || col < 0 || span < 1 || row + span > s.grid || col + span > s.grid)
    return res.status(400).end();
  const box = regionBBox({ row, col, span }, s.grid, s.image.width, s.image.height);
  const png = await cropRegion(s.imagePath, box, max);
  res.type('png').set('Cache-Control', 'max-age=3600').send(png);
});

app.use('/data', express.static(DATA));

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(ROOT, 'dist')));
  app.get('/{*path}', (_req, res) => res.sendFile(path.join(ROOT, 'dist', 'index.html')));
}

app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT} (model provider: ${PROVIDER})`));
