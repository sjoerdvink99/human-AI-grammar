import express from 'express';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_WEIGHTS, VaeWeights, validateWeights } from '../src/lib/decoder';
import { generateHeightfield, trainHeightfieldDecoder } from './steps';

const here = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(here, 'data');
const WEIGHTS_FILE = path.join(DATA_DIR, 'vae_weights.json');

async function loadWeights(): Promise<VaeWeights> {
  if (!existsSync(WEIGHTS_FILE)) return DEFAULT_WEIGHTS;
  return JSON.parse(await readFile(WEIGHTS_FILE, 'utf8'));
}

const app = express();
app.use(express.json({ limit: '60mb' }));

const wrap = (fn: (req: express.Request) => Promise<unknown>) => async (req: express.Request, res: express.Response) => {
  try {
    res.json(await fn(req));
  } catch (e: any) {
    console.error(e);
    res.status(500).json({ error: e.message ?? String(e) });
  }
};

// vae_weights: read / persist / reset
app.get('/api/weights', wrap(async () => loadWeights()));
app.post('/api/weights', wrap(async (req) => {
  const w: VaeWeights = { ...validateWeights(req.body), ...req.body, source: 'trained' };
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(WEIGHTS_FILE, JSON.stringify(w, null, 2));
  return w;
}));
app.delete('/api/weights', wrap(async () => {
  if (existsSync(WEIGHTS_FILE)) await writeFile(WEIGHTS_FILE + '.bak', await readFile(WEIGHTS_FILE));
  await import('node:fs/promises').then((fs) => fs.rm(WEIGHTS_FILE, { force: true }));
  return DEFAULT_WEIGHTS;
}));

// Process 1: [model train]
app.post('/api/train', wrap(async (req) => trainHeightfieldDecoder(req.body)));

// Processes 2 and 3: [model generate]~
app.post('/api/heightfield', wrap(async (req) => generateHeightfield(req.body)));

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(here, '..', 'dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = Number(process.env.PORT ?? 8787);
app.listen(PORT, () => console.log(`System X server on http://localhost:${PORT}`));
