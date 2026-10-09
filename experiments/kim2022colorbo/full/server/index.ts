import express from 'express';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEmbedding, trainColorEmbedding } from './train';
import { matchColors } from './match';
import type { MatchRequest } from '../shared/types';
import { HEX_RE } from '../shared/color';

const app = express();
app.use(express.json({ limit: '1mb' }));
let training: Promise<unknown> | null = null;

// color_embedding_1 (read-only for the interaction processes)
app.get('/api/embedding', (_req, res) => {
  res.json({ embedding: loadEmbedding(), training: !!training });
});

// Process 1 — [model train]
app.post('/api/train', async (_req, res) => {
  try {
    training ??= trainColorEmbedding().finally(() => (training = null));
    const embedding = await training;
    res.json({ embedding });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

// Process 2 — [model match]
app.post('/api/match', async (req, res) => {
  const body = req.body as MatchRequest;
  const emb = loadEmbedding();
  if (!emb) return res.status(409).json({ error: 'The colour embedding has not been trained yet (run process 1).' });
  if (!Array.isArray(body?.usedColors) || !body.usedColors.every((u) => HEX_RE.test(u?.hex)))
    return res.status(400).json({ error: 'usedColors must be an array of {hex, area}' });
  try {
    res.json({ suggestedColors: await matchColors(body, emb) });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`API on http://localhost:${port}`));
