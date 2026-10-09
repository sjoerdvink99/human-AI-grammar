import express from 'express';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsv, toCsv } from '../shared/csv.js';
import { ModelParams } from '../shared/types.js';
import { matchElements, trainModel, MatchInput, validateParams } from './model.js';

const DATA = join(process.cwd(), 'data');
const TRAINING = join(DATA, 'training.csv'); // r1
const MODEL = join(DATA, 'model.json'); // r2
mkdirSync(DATA, { recursive: true });

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.text({ limit: '5mb', type: 'text/csv' }));

// r1 — training table
app.get('/api/training', (_req, res) => {
  res.type('text/csv').send(existsSync(TRAINING) ? readFileSync(TRAINING, 'utf8') : '');
});
app.put('/api/training', (req, res) => {
  try {
    const rows = parseCsv(String(req.body));
    writeFileSync(TRAINING, toCsv(rows) + '\n');
    res.json({ rows: rows.length });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

// r2 — trained parameters
app.get('/api/model', (_req, res) => {
  res.json(existsSync(MODEL) ? JSON.parse(readFileSync(MODEL, 'utf8')) : null);
});

// process 1: [model train] r1 -> r2
app.post('/api/train', async (_req, res) => {
  try {
    const rows = parseCsv(readFileSync(TRAINING, 'utf8'));
    const params = await trainModel(rows);
    writeFileSync(MODEL, JSON.stringify(params, null, 2));
    res.json(params);
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

// process 2: [model match] r2 + r9* + r10* -> r11*
app.post('/api/match', async (req, res) => {
  try {
    if (!existsSync(MODEL)) throw new Error('No trained model yet — train one in the Model tab first.');
    const params = validateParams(JSON.parse(readFileSync(MODEL, 'utf8')) as ModelParams);
    const elements = (req.body?.elements ?? []) as MatchInput[];
    res.json({ scores: await matchElements(params, elements) });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(join(process.cwd(), 'dist')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`server on http://localhost:${port}`));
