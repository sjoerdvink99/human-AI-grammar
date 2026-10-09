import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractConcepts } from './concepts';

const app = express();
app.use(express.json({ limit: '10mb' }));

// [model_1 extract] r3 → r4
app.post('/api/concepts', async (req, res) => {
  try {
    const { phrases, sampleDocs, corpus } = req.body ?? {};
    if (!Array.isArray(phrases) || !Array.isArray(corpus)) return res.status(400).json({ error: 'phrases and corpus required' });
    const concepts = await extractConcepts({ phrases, sampleDocs: sampleDocs ?? [] }, corpus);
    res.json({ concepts });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => console.log(`System X server on http://localhost:${port}`));
