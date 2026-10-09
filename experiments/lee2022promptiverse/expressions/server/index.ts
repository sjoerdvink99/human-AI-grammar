import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractCandidates } from './model1.ts';
import { recommendClasses } from './model2.ts';

const app = express();
app.use(express.json({ limit: '5mb' }));

// Process 1 — [model_1 extract]
app.post('/api/extract', async (req, res) => {
  const transcript = String(req.body?.transcript ?? '').trim();
  if (transcript.length < 20) return res.status(400).json({ error: 'Transcript is too short.' });
  try {
    res.json(await extractCandidates(transcript));
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

// Process 3 — [model_2 assign]
app.post('/api/recommend-classes', async (req, res) => {
  try {
    res.json({ recommended_classes: await recommendClasses(req.body) });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
