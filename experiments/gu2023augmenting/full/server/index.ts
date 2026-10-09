import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import sharp from 'sharp';
import { DATA_DIR, TILE_SIZE, listScans, readJson, scanDir } from './store';
import { generateSyntheticScan } from './synth';
import { getStatus, runPipeline } from './pipeline';
import { composeEvidenceCard } from './evidence';
import type { Analysis, MitosisJudgment, Scan } from '../shared/types';

sharp.cache(false);
const app = express();
app.use(express.json());
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 200 * 1024 * 1024 } });

async function createScan(name: string, png: Buffer): Promise<Scan> {
  const id = crypto.randomBytes(5).toString('hex');
  const dir = scanDir(id);
  await fs.mkdir(dir, { recursive: true });
  // Keep within a size the browser viewer and the model batches handle comfortably.
  const img = sharp(png).rotate().resize(4096, 4096, { fit: 'inside', withoutEnlargement: true }).removeAlpha();
  await img.clone().png().toFile(path.join(dir, 'scan.png'));
  await img.clone().jpeg({ quality: 88 }).toFile(path.join(dir, 'view.jpg'));
  const meta = await sharp(path.join(dir, 'scan.png')).metadata();
  const scan: Scan = { id, name, width: meta.width!, height: meta.height!, tileSize: TILE_SIZE, url: `/files/${id}/view.jpg` };
  await fs.writeFile(path.join(dir, 'scan.json'), JSON.stringify(scan));
  return scan;
}

app.get('/api/scans', async (_req, res) => res.json(await listScans()));

app.post('/api/scans/synthetic', async (req, res, next) => {
  try {
    const seed = Number(req.body?.seed ?? Math.floor(Math.random() * 1e6));
    const png = await generateSyntheticScan(seed);
    res.json(await createScan(`Synthetic H&E #${seed}`, png));
  } catch (e) {
    next(e);
  }
});

app.post('/api/scans/upload', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'no file' });
    res.json(await createScan(req.file.originalname, req.file.buffer));
  } catch (e) {
    next(e);
  }
});

app.get('/api/scans/:id', async (req, res, next) => {
  try {
    const dir = scanDir(req.params.id);
    const scan = await readJson<Scan>(path.join(dir, 'scan.json'));
    if (!scan) return res.status(404).json({ error: 'not found' });
    const analysis = await readJson<Analysis>(path.join(dir, 'analysis.json'));
    res.json({ scan, analysis, status: getStatus(scan.id) });
  } catch (e) {
    next(e);
  }
});

// Process 1 trigger: the client calls this when a scan without analysis is loaded.
app.post('/api/scans/:id/analyze', async (req, res, next) => {
  try {
    const scan = await readJson<Scan>(path.join(scanDir(req.params.id), 'scan.json'));
    if (!scan) return res.status(404).json({ error: 'not found' });
    void runPipeline(scan.id, scan.tileSize);
    res.json(getStatus(scan.id));
  } catch (e) {
    next(e);
  }
});

app.get('/api/scans/:id/status', (req, res) => res.json(getStatus(req.params.id)));

// Process 4: evidence card for a cell recommendation.
app.get('/api/scans/:id/evidence/:cellId', async (req, res, next) => {
  try {
    const analysis = await readJson<Analysis>(path.join(scanDir(req.params.id), 'analysis.json'));
    const cell = analysis?.mitosisScores.find((m) => m.id === req.params.cellId);
    if (!cell) return res.status(404).json({ error: 'cell not found' });
    res.json(await composeEvidenceCard(req.params.id, cell));
  } catch (e) {
    next(e);
  }
});

// Process 3: mitosis_judgment persistence.
app.get('/api/scans/:id/judgments', async (req, res) => {
  res.json((await readJson<Record<string, MitosisJudgment>>(path.join(scanDir(req.params.id), 'judgments.json'))) ?? {});
});
app.put('/api/scans/:id/judgments/:cellId', async (req, res) => {
  const file = path.join(scanDir(req.params.id), 'judgments.json');
  const all = (await readJson<Record<string, MitosisJudgment | null>>(file)) ?? {};
  const j = req.body?.judgment as MitosisJudgment | null;
  if (j !== null && j !== 'mitotic' && j !== 'non_mitotic') return res.status(400).json({ error: 'bad judgment' });
  if (j === null) delete all[req.params.cellId];
  else all[req.params.cellId] = j;
  await fs.writeFile(file, JSON.stringify(all));
  res.json(all);
});

app.use('/files', express.static(DATA_DIR, { maxAge: '1h' }));

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve('dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/files).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
