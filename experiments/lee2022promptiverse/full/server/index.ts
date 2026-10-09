import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractKnowledge } from './model1Extract';
import { classifyRelation } from './model2Classify';

const app = express();
app.use(express.json({ limit: '2mb' }));

// [model_1 extract]
app.post('/api/extract', async (req, res) => {
  const transcript = String(req.body?.transcript ?? '');
  if (transcript.trim().length < 50) return res.status(400).json({ error: 'Transcript is too short.' });
  try {
    res.json(await extractKnowledge(transcript));
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

// [model_2 assign]
app.post('/api/classify', async (req, res) => {
  const { transcript, head, tail } = req.body ?? {};
  if (typeof head !== 'string' || typeof tail !== 'string') return res.status(400).json({ error: 'head and tail required' });
  try {
    res.json({ classes: await classifyRelation(String(transcript ?? ''), head, tail) });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
